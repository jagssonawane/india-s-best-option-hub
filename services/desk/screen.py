"""Every stock at its latest daily close: which of Market Lab's 28 swing strategies fired, at what entry, stop and
2R level, and how that strategy did on this stock before (5 years, after costs)."""
import json
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

LAB = Path(__file__).resolve().parent.parent / "market-lab"
sys.path.insert(0, str(LAB))
from lab import bars as B          # noqa: E402
from lab import swing as S         # noqa: E402
from sm import market as M         # noqa: E402

LOOKBACK = 5            # sessions: an older signal is not a setup any more
MIN_TRADES = 5          # fewer past trades on one stock say nothing about it
STATE = {"key": None, "data": None, "refreshing": None}
LOCK = threading.Lock()

# What a filter may ask for: key -> (label, unit). The page, the AI and apply_filters() share this one list.
FIELDS = {
    "close": ("Price", "₹"), "chg": ("Today", "%"), "m1": ("1 month", "%"), "m3": ("3 months", "%"), "y1": ("1 year", "%"),
    "rs63": ("3 months against NIFTY", "%"), "from_high": ("From 52-week high", "%"), "above200": ("Above 200-day average", "%"),
    "rsi": ("RSI 14", ""), "adx": ("ADX 14", ""), "atr_pct": ("Normal day's range", "%"), "vol_ratio": ("Volume against 50-day average", "×"),
    "turnover_cr": ("Turnover a day", "₹ cr"), "mcap_cr": ("Market cap", "₹ cr"), "pe": ("P/E", ""),
}


def _clean(sym):
    d = B.load(sym, "1d")
    if d is None:
        return None
    d = d[d.volume > 0]
    d = d[~d.index.duplicated(keep="last")]
    return d if len(d) >= 20 else None


def past_stats(trades, best_exit):
    """(strategy, stock) -> how its trades ended, under the exit the strategy is judged by."""
    t = trades[trades.exit == trades.strat.map(best_exit)]
    g = t.groupby(["strat", "sym"]).net
    win, loss = t.net.clip(lower=0).groupby([t.strat, t.sym]).sum(), -t.net.clip(upper=0).groupby([t.strat, t.sym]).sum()
    s = pd.DataFrame({"n": g.size(), "win": g.apply(lambda x: (x > 0).mean() * 100), "avg": g.mean(), "worst": g.min()})
    s["pf"] = (win / loss).where(loss > 0)
    return {k: {"n": int(r.n), "win": _r(r.win, 1), "avg": _r(r.avg), "worst": _r(r.worst), "pf": _r(r.pf)} for k, r in s.iterrows() if r.n >= MIN_TRADES}


def _r(v, d=2):
    return round(float(v), d) if v is not None and np.isfinite(v) else None


def signals(f, stats, sym, own=None):
    """Strategies that fired in the last LOOKBACK sessions and whose stop has not been hit since."""
    n, out = f["n"], []
    for name, (fn, kind) in {**S.STRATS, **(own or {})}.items():
        if n < 260 and name != S.IPO:           # a new listing has no long averages yet
            continue
        sig, stop = fn(f)
        hits = np.nonzero(np.asarray(sig, bool)[n - LOOKBACK:])[0]
        if not len(hits):
            continue
        i = n - LOOKBACK + int(hits[-1])
        entry = f["o"][i + 1] if i + 1 < n else f["c"][i]       # bought at the next open; on the last close it is still to come
        risk = entry - stop[i]
        if not np.isfinite(stop[i]) or risk <= 0 or risk / entry > 0.25 or (f["l"][i + 1:] <= stop[i]).any():
            continue
        out.append({"strat": name, "kind": kind, "ago": n - 1 - i, "entry": _r(entry), "stop": _r(stop[i]), "target": _r(entry + 2 * risk),
                    "risk_pct": _r(risk / entry * 100), "past": stats.get((name, sym))})
    return sorted(out, key=lambda x: (x["ago"], -((x["past"] or {}).get("avg") or -99)))


def row(sym, d, nifty, cls, stats, own=None):
    f = S.features(d, nifty)
    i = f["n"] - 1
    c = f["c"]
    back = lambda k: _r((c[i] / c[i - k] - 1) * 100) if i >= k else None
    return {"sym": sym, "name": cls.get("name") or sym, "sector": cls.get("sector") or "Other", "day": str(f["date"][i]), "close": _r(c[i]), "chg": _r(f["chg"][i]),
            "m1": back(21), "m3": back(63), "y1": back(252), "rs63": _r(f["rs63"][i]), "from_high": _r((c[i] / max(f["hh252"][i], f["h"][i]) - 1) * 100),
            "above200": _r((c[i] / f["sma200"][i] - 1) * 100), "rsi": _r(f["rsi14"][i], 1), "adx": _r(f["adx"][i], 1), "atr_pct": _r(f["atr"][i] / c[i] * 100),
            "vol_ratio": _r(f["v"][i] / f["vavg"][i]), "turnover_cr": _r(c[i] * f["vavg"][i] / 1e7, 1),
            "mcap_cr": _r((cls.get("mcap") or np.nan) / 1e7, 0), "pe": _r(cls.get("pe") if cls.get("pe") else np.nan, 1),
            "spark": [_r(x) for x in c[-60:]], "signals": signals(f, stats, sym, own)}


def _own():
    """The user's swing strategies. They have no five-year record here: the backtest gives it."""
    import rules                                # it imports this module
    return {s["name"]: (rules.compile_(s), "own") for s in rules.own() if s["market"] == "swing"}


def build():
    own = _own()
    nifty = S.nifty_table()
    cls = json.loads((M.DATA / "classification.json").read_text())
    summary = json.loads((M.DATA / "swing_summary.json").read_text())
    trades = pd.read_pickle(M.DATA / "swing_trades.pkl")
    works = summary["strategies"]
    best_exit = {k: works[k]["exit"] if k in works else "mr5" if kind == "mr" else S.OWN_EXIT.get(k, "trail3") for k, (_, kind) in S.STRATS.items()}
    stats = past_stats(trades, best_exit)
    rows = []
    for p in sorted((B.ROOT / "1d").glob("*.pkl")):
        d = None if p.stem in S.SKIP else _clean(p.stem)
        if d is not None:
            rows.append(row(p.stem, d, nifty, cls.get(p.stem) or {}, stats, own))
    day = str(np.sort([r["day"] for r in rows])[len(rows) // 2])      # not the newest: while candles download, a few stocks are a day ahead
    late = [r["sym"] for r in rows if r["day"] < day]
    rows = [r for r in rows if r["day"] >= day]         # a halted or renamed stock's old candle is not a setup of today
    chosen = trades[trades.exit == trades.strat.map(best_exit)].groupby("strat").net
    strategies = [{"name": k, "kind": kind, "exit": S_EXIT[best_exit[k]], "n": int(chosen.size()[k]), "win": _r(chosen.apply(lambda x: (x > 0).mean() * 100)[k], 1),
                   "net": _r(chosen.mean()[k]), "edge": works[k]["excess"] if k in works else None, "unseen": works[k]["OOS_exc"] if k in works else None,
                   "now": sum(any(s["strat"] == k for s in r["signals"]) for r in rows)} for k, (_, kind) in S.STRATS.items()]
    strategies += [{"name": k, "kind": "own", "exit": None, "n": 0, "win": None, "net": None, "edge": None, "unseen": None,
                    "now": sum(any(s["strat"] == k for s in r["signals"]) for r in rows)} for k in own]
    n = nifty.dropna()
    return {"day": day, "rows": rows, "strategies": strategies, "late": late, "lookback": LOOKBACK,
            "fields": {k: {"label": a, "unit": b} for k, (a, b) in FIELDS.items()},
            "nifty": {"close": _r(n.c.iloc[-1]), "sma200": _r(n.sma200.iloc[-1]), "up": bool(n.c.iloc[-1] > n.sma200.iloc[-1])}, "cost_pct": _r(S.COST * 100, 3)}


S_EXIT = {"trail3": "3-ATR trailing stop", "ema20": "close under 20 EMA", "rr2_20": "2R or 20 days", "rr3_40": "3R or 40 days",
          "time5": "5 days", "time10": "10 days", "mr5": "close above 5 SMA", "ema10": "close under 10 EMA"}


def _files_key():
    import rules
    return max((p.stat().st_mtime for p in (B.ROOT / "1d").glob("*.pkl")), default=0), json.dumps([s for s in rules.own() if s["market"] == "swing"])


def data():
    with LOCK:
        if STATE["data"] is None or (STATE["refreshing"] is None and STATE["key"] != _files_key()):
            STATE["key"] = _files_key()
            STATE["data"] = build()
        r = STATE["refreshing"]
        return {**STATE["data"], "refreshing": r, "meta": {"source": "Yahoo daily candles", "asOf": STATE["key"][0], "state": "eod", "stale": False, "reason": None}}


def refresh(log=print):
    """Download the daily candles that are older than the last close; sources.py spaces the requests out."""
    due = M.last_close().timestamp()
    session, hour_ago = pd.Timestamp(due, unit="s", tz="Asia/Kolkata").date(), time.time() - 3600

    def old(p):
        t = p.stat().st_mtime                   # Yahoo can publish the day's candle hours late: ask again every hour until it is there
        return t < due or (t < hour_ago and pd.read_pickle(p).index[-1].date() < session)
    todo = [p.stem for p in (B.ROOT / "1d").glob("*.pkl") if p.stem not in S.SKIP - {"NIFTY"} and old(p)]
    if not todo:
        return
    STATE["refreshing"] = {"done": 0, "of": len(todo)}

    def one(sym):
        try:
            B.save(sym, "1d", B.download(sym, "1d"))
        except Exception as e:
            log(f"daily candles of {sym}: {str(e)[:80]}")
        STATE["refreshing"]["done"] += 1
    try:
        with ThreadPoolExecutor(4) as ex:
            list(ex.map(one, todo))
    finally:
        STATE["refreshing"] = None


def run(log=print):
    while True:
        try:
            refresh(log)
        except Exception as e:
            log(f"screen refresh: {e}")
        time.sleep(900)
