"""Company figures from Option Hub's ClickHouse (server/company fills it), else from the stock-research platform's stockdb API, a day at a time on disk."""
import json
import os
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

URL = os.environ.get("STOCKDB_URL", "http://127.0.0.1:8080").rstrip("/")
CACHE = Path(__file__).resolve().parent / "data" / "company"
SYM = re.compile(r"[A-Z0-9&-]{1,20}")

# key -> (label, unit, section in stockdb's answer, field, multiplier)
FIELDS = {
    "roe": ("Return on equity", "%", "profitability", "returnOnEquity", 100), "margin": ("Net margin", "%", "profitability", "profitMargins", 100),
    "de": ("Debt to equity", "×", "financial_strength", "debtToEquity", 0.01), "sales_growth": ("Sales growth", "%", "growth", "revenueGrowth", 100),
    "profit_growth": ("Profit growth", "%", "growth", "earningsGrowth", 100), "fpe": ("P/E on expected profit", "", "valuation", "forwardPE", 1),
    "pb": ("Price to book", "", "valuation", "priceToBook", 1), "div_yield": ("Dividend yield", "%", "dividends", "dividendYield", 1),
}
# The same figures in company_facts, in the order of FIELDS, then the analysts'.
# They are saved once a month, so the three that depend on the price are moved to the newest close (m).
COLUMNS = "roe, net_margin, debt_to_equity, sales_growth_quarter, profit_growth_quarter, pe_this_year * m, pb * m, dividend_yield / m, analysts, target_mean, target_low, target_high"


def saved(syms):
    """The newest saved figures of these companies; {} without the database, so stockdb is asked."""
    url, syms = os.environ.get("CLICKHOUSE_URL"), [s for s in syms if SYM.fullmatch(s)]
    if not url or not syms:
        return {}
    names = ",".join(f"'{s}'" for s in syms)  # SYM lets no quote through
    sql = f"""WITH f AS (SELECT * FROM company_facts FINAL WHERE symbol IN ({names}) AND day > today() - 45 ORDER BY day DESC LIMIT 1 BY symbol),
        p AS (SELECT symbol, day, close FROM candles_1d FINAL WHERE symbol IN ({names}) AND day > today() - 60),
        moved AS (SELECT p.symbol AS symbol, argMax(p.close, p.day) / argMaxIf(p.close, p.day, p.day <= f.day) AS x FROM p JOIN f ON p.symbol = f.symbol GROUP BY p.symbol)
        SELECT f.symbol, {COLUMNS} FROM (SELECT f.*, if(isFinite(moved.x) AND moved.x > 0, moved.x, 1) AS m FROM f LEFT JOIN moved ON f.symbol = moved.symbol) AS f FORMAT JSONCompactEachRow"""
    req = urllib.request.Request(f"{url.rstrip('/')}/?database=optionhub", sql.encode(), {"X-ClickHouse-User": os.environ.get("CLICKHOUSE_USER", "default"), "X-ClickHouse-Key": os.environ.get("CLICKHOUSE_PASSWORD", "")})
    try:
        with urllib.request.urlopen(req, timeout=5) as r:
            rows = [json.loads(x) for x in r.read().decode().splitlines()]
    except Exception as e:
        print(f"company: ClickHouse: {type(e).__name__}", flush=True)
        return {}
    out = {}
    for sym, *v in rows:
        n, mean, low, high = v[len(FIELDS):]
        out[sym] = {**{k: None if x is None else round(x, 2) for k, x in zip(FIELDS, v)}, "analysts": {"n": n and int(n), "mean": mean, "low": low, "high": high}}
    return out


def pick(d):
    out = {}
    for k, (_, _, section, field, mult) in FIELDS.items():
        v = (d.get(section) or {}).get(field)
        out[k] = round(v * mult, 2) if isinstance(v, (int, float)) else None
    a = d.get("analyst_outlook") or {}
    out["analysts"] = {"n": a.get("numberOfAnalystOpinions"), "mean": a.get("targetMeanPrice"), "low": a.get("targetLowPrice"), "high": a.get("targetHighPrice")}
    return out


def one(sym):
    return many([sym])[sym]


def from_stockdb(sym):
    if not SYM.fullmatch(sym):
        return None
    p = CACHE / f"{sym}.json"
    if p.exists() and time.time() - p.stat().st_mtime < 86400:
        return json.loads(p.read_text())
    try:
        with urllib.request.urlopen(f"{URL}/api/per-security/nse/{urllib.parse.quote(sym)}/info", timeout=20) as r:
            out = pick(json.load(r))
    except Exception:
        return json.loads(p.read_text()) if p.exists() else None
    CACHE.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(out))
    return out


def many(syms):
    got = saved(syms)
    rest = [s for s in syms if s not in got]
    with ThreadPoolExecutor(6) as ex:
        return {**dict(zip(rest, ex.map(from_stockdb, rest))), **got}
