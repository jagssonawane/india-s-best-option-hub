"""NSE's two public MCP servers (plain JSON-RPC, no sign-in): live cash-market prices, refreshed every minute, and the daily
files. They answer where NSE's website refuses scripts. They have no index members, holidays, filings or market values."""
import json
import threading
import time
from datetime import date, datetime

import sources
from sm import market as M

URL = {"live": "https://mcp.nseindia.in/cmmkt/mcp", "daily": "https://mcp.nseindia.in/bhavcopy/cm/mcp"}
MAX_ROWS = 500          # the most one call returns, without saying that it cut the list
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
# the live server shortens these names; the map uses NSE's full ones
FULL_NAME = {"NIFTY INFRA": "NIFTY INFRASTRUCTURE", "NIFTY FIN SERVICE": "NIFTY FINANCIAL SERVICES", "NIFTY HEALTHCARE": "NIFTY HEALTHCARE INDEX",
             "NIFTY CONSR DURBL": "NIFTY CONSUMER DURABLES", "NIFTY IND TOURISM": "NIFTY INDIA TOURISM", "NIFTY IND DEFENCE": "NIFTY INDIA DEFENCE",
             "NIFTY CAPITAL MKT": "NIFTY CAPITAL MARKETS", "NIFTY RAILWAYSPSU": "NIFTY INDIA RAILWAYS PSU"}
_C, _LOCK = {}, threading.RLock()


def call(server, tool, **args):
    b = sources.get(URL[server], 20, json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": args}}).encode()).decode()
    if not b.startswith("{"):              # sent as an event stream
        b = "".join(x[5:] for x in b.splitlines() if x.startswith("data:"))
    m = json.loads(b)
    if "error" in m or m["result"].get("isError"):
        raise RuntimeError(f"NSE {tool}: {m.get('error') or m['result']['content']}")
    d = json.loads(m["result"]["content"][0]["text"])
    if d.get("error"):
        raise RuntimeError(f"NSE {tool}: {d['error']}")
    return d


def _kept(key, ttl, load):
    with _LOCK:
        hit = _C.get(key)
        if not hit or time.time() - hit[0] >= ttl:
            hit = _C[key] = (time.time(), load())
        return hit[1]


def _row(name, day, last, chg, pct, opn, pe=None):
    return {"name": name, "date": day, "last": last, "pct": pct, "chg": chg, "prev": round(last - chg, 2) if last is not None and chg is not None else None,
            "w1": None, "m1": None, "y1": None, "pe": pe, "adv": None, "dec": None, "high52": None, "low52": None, "open": opn}


def closing_indices():
    """Every index's last official close, with its PE."""
    d = _kept("closing", 900, lambda: call("daily", "get_index_snapshot", date="", filter=""))
    return {r["indexName"].upper(): _row(r["indexName"].upper(), date.fromisoformat(r["date"]), r.get("close"), r.get("pointsChange"), r.get("pctChange"), r.get("open"), r.get("pe"))
            for r in d["indices"]}


def indices():
    """Every index now, dated, with the PE of the last close."""
    try:
        out = closing_indices()
    except Exception:            # only the PE is lost
        out = {}
    for r in (r for g in call("live", "cm_get_live_indices", group="", nameFilter="")["indices"].values() for r in g):
        name = FULL_NAME.get(r["indexName"], r["indexName"])
        out[name] = _row(name, datetime.strptime(r["timeVal"][:11], "%d-%b-%Y").date(), r["last"], r["change"], r["percChange"], r.get("open"), (out.get(name) or {}).get("pe"))
    return out


def _starting(prefix):
    rows = call("live", "cm_get_equity_stocks", limit=MAX_ROWS, symbolFilter=prefix)["stocks"]
    return rows if len(rows) < MAX_ROWS else rows + [r for c in LETTERS + "&-" for r in _starting(prefix + c)]


def _all():
    out = {}
    for c in LETTERS:
        for r in _starting(c):
            if r["lastTradedPrice"] and (r["series"] == "EQ" or r["symbol"] not in out):
                out[r["symbol"]] = r
    return out


def _closes(syms, day):
    """Official closes of `day`; empty until NSE has published that day's file."""
    kept = _C.setdefault("closes", {})
    if kept.get("day") != day:
        kept.clear()
        kept["day"] = day
    todo = [s for s in syms if s not in kept]
    for i in range(0, len(todo), 50):
        got = [q for q in call("daily", "get_bulk_quote", symbols=todo[i:i + 50])["quotes"] if q.get("date") == day]
        if not got:
            break
        kept.update({q["symbol"]: q["close"] for q in got})
    return kept


def stocks(syms):
    """{symbol: quote} of these shares. "day" is the session the numbers belong to, "live" whether that is the one running now."""
    rows = _kept("stocks", 50, _all)
    rows = {s: rows[s] for s in syms if s in rows}
    if not rows:
        raise RuntimeError("NSE returned none of these shares")
    at, official = max(r["latestTimestamp"] for r in rows.values()), {}
    if at[11:16] >= "15:40":               # the live server still has the last trade; the official close comes with the daily file
        try:
            official = _closes(list(rows), at[:10])
        except Exception as e:
            print(f"nse: official closes not read ({e})", flush=True)
    out = {}
    for s, r in rows.items():
        prev = r["lastTradedPrice"] - r["change"]          # preClosePrice is not adjusted on a split's ex-date, the change is
        day = date.fromisoformat(r["latestTimestamp"][:10])
        ltp = official.get(s, r["lastTradedPrice"]) if r["latestTimestamp"][:10] == at[:10] else r["lastTradedPrice"]
        out[s] = {"sym": s, "ltp": ltp, "pct": round((ltp / prev - 1) * 100, 2) if prev > 0 else None, "prev": round(prev, 2), "open": r["openPrice"],
                  "high": r["highPrice"], "low": r["lowPrice"], "volume": r["volume"] or 0, "value_cr": round(r["value"] or 0, 2), "ffmc": 0,
                  "high52": r["fiftyTwoWeekHigh"], "low52": r["fiftyTwoWeekLow"], "day": day, "live": day == M.now_ist().date() and M.is_open()}
    return out
