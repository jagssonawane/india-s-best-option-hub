"""The ICT and SMC playbook (Market Lab's lab/playbook.py) on forex: its backtest, and the setups on the last closed 5-minute candle."""
import json
import re
import threading
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import pandas as pd

import fx
from lab import playbook as P

DIR = "play"
SYMS = [p["sym"] for p in fx.PAIRS if p["group"] != "Exotic"]         # the spread of exotic pairs is wider than most of these stops
RECENT = 20_000         # 5-minute candles the live scan reads: three months, enough for the daily structure
RISK = 100              # dollars, for the lot size of a suggestion
NAMES = list(P.SETUPS)
STATE = {"running": False, "problem": None, "done": 0, "at": None}
_lock, _scan_lock, _live = threading.Lock(), threading.Lock(), {}


def path(sym):
    return fx.ROOT / DIR / f"{sym}.csv"


def have():
    return [s for s in SYMS if path(s).exists()]


def stamp(syms):
    return tuple(path(s).stat().st_mtime for s in syms)


def candles(sym, spread=None, recent=False):
    """Closed 5-minute candles with the spread in price: recorded, or `spread` pips."""
    d = pd.read_csv(path(sym))
    if recent:
        d = d.iloc[-RECENT:]
    d.index = pd.to_datetime(d.pop("time"), unit="s").dt.tz_localize(fx.SERVER_TZ, ambiguous="NaT", nonexistent="NaT")
    d = d[d.index.notna() & ~d.index.duplicated(keep="last")]
    d["spread"] = d["spread"] * fx.point_of(sym) if spread is None else spread * fx.pip(sym)
    return d


def need(sym=None):
    """The pairs to test, or a RuntimeError that says why there are none."""
    if sym and sym not in SYMS:
        raise RuntimeError("The playbook covers the 30 major, cross and metal pairs only")
    syms = [s for s in have() if sym in (None, s)]
    if not syms:
        raise RuntimeError("The 5-minute candles are being copied from MetaTrader. Try again in a minute." if update() else "No 5-minute candles yet. Open MetaTrader 5 and log in first.")
    return syms


def trades(sym, name, full=True, only=0, spread=None):
    """Trades of one setup in the shape the backtester and the chart read; an order that waits is a SIGNAL. Prices are turned back for selling."""
    d, out = candles(sym, spread), []
    for side in (1, -1):
        if only == -side:
            continue
        x = P.build(d, side, full)
        for o, f in P.run(x, name):
            if f["status"] == "PENDING":
                if o["ends"] > time.time():
                    out.append({"sym": sym, "side": side, "status": "SIGNAL", "t_in": int(x["t"][o["at"]]), "p_in": side * o["entry"], "stop": side * o["stop"], "target": side * o["tp2"]})
                continue
            t = {"sym": sym, "side": side, "status": f["status"], "t_in": int(x["t"][f["in"]]), "p_in": side * f["fill"], "stop": side * (f["fill"] - f["r"]), "target": side * o["tp2"], "R": f["R"]}
            if f["status"] == "CLOSED":
                t.update(t_out=int(x["t"][f["out"]]), p_out=side * f["px"], days=int(f["out"] - f["in"]))
            out.append(t)
    return sorted(out, key=lambda t: t["t_in"])


def lots_for(sym, risk_price):
    """Lots at which `risk_price` between entry and stop loses RISK dollars, rounded down to 0.01."""
    each = risk_price * fx.contract(sym) * fx.usd_rate(sym)(time.time())
    return float(np.floor(RISK / each * 100) / 100) if each > 0 else 0.0


FLIP = {"low": "high", "lows": "highs", "above": "below", "fall": "rise"}


def words(text, side):
    """The rules are written for buying; a sale is the same upside down."""
    return text if side > 0 else re.sub(r"\b(%s)\b" % "|".join(FLIP), lambda m: FLIP[m[0]], text)


def scan_pair(sym):
    """Trade ideas waiting for their entry or running, patterns still forming, and the 1-hour state of one pair."""
    d, dg = candles(sym, recent=True), fx.digits(sym)
    ready, forming, state = [], [], "No trade"
    last = int(d.index[-1].timestamp())
    for side in (1, -1):
        x = P.build(d, side)
        state = ("Uptrend" if side > 0 else "Downtrend") if x["up"][-1] else "Range" if x["range"][-1] else state
        for name in NAMES:
            x["forming"] = []
            got = P.run(x, name)
            for o, f in got:
                if f["status"] == "CLOSED":
                    continue
                e = f.get("fill", o["entry"])
                p = lambda v: round(side * v, dg)
                ready.append({"sym": sym, "strat": name, "side": side, "status": f["status"], "at": int(x["t"][o["at"]]) + 300, "order": "limit" if o["limit"] else "market", "entry": p(e), "stop": p(o["stop"]),
                              "tp1": p(o["tp1"]), "tp2": p(o["tp2"]), "rr": round((o["tp2"] - e) / (e - o["stop"]), 1), "pips": round((e - o["stop"]) / fx.pip(sym), 1), "lots": lots_for(sym, e - o["stop"]),
                              "ends": o["ends"] if o["limit"] and f["status"] == "PENDING" else None, "why": words(o["why"], side), "half": bool(f.get("half")), "R": round(f["R"], 2) if "R" in f else None, "digits": dg})
            if x["forming"] and not any(f["status"] != "CLOSED" for _, f in got):
                w = max(x["forming"], key=lambda w: w["i"])
                forming.append({"sym": sym, "strat": name, "side": side, "at": int(x["t"][w["i"]]) + 300, "ends": w["ends"], "what": words(w["what"], side), "digits": dg})
    return {"sym": sym, "last": last, "state": state, "ready": ready, "forming": forming}


def _update():
    """New candles of every pair, from a MetaTrader that is already open."""
    try:
        problem = None
        for i, s in enumerate(SYMS):
            why = fx.ask(s, "5m", "history")[1]
            STATE["done"] = i + 1
            if why in ("mt5-closed", "mt5-not-set-up", fx.NO_BRIDGE):
                problem = why
                break
            problem = problem or why
        STATE["problem"] = problem
    finally:
        STATE["running"] = False


def update():
    """Starts a copy unless one runs or one was started since the newest candle closed."""
    with _lock:
        if not STATE["running"] and (STATE["at"] or 0) // 300 < (time.time() - 5) // 300:
            STATE.update(running=True, done=0, at=time.time())     # a pair that failed is asked again after the next candle
            threading.Thread(target=_update, daemon=True).start()
    return STATE["running"]


def setups():
    """The newest answer at once; new candles are fetched behind it, so asking again a little later gives them."""
    busy = update()
    syms = have()
    key = stamp(syms)
    with _scan_lock:
        if not busy and syms and _live.get("key") != key:
            with ProcessPoolExecutor(4) as ex:
                rows = list(ex.map(scan_pair, syms, chunksize=2))
            _live.update(key=key, rows=rows)
    rows, now = _live.get("rows", []), time.time()
    waits = lambda s: not s["ends"] or s["ends"] > now
    past = {r["strat"]: {**r["summary"], "err": r["err"]} for r in table()["rows"]} if any(r["ready"] for r in rows) else {}
    return {"busy": busy, "done": STATE["done"], "of": len(SYMS), "problem": STATE["problem"], "checked": len(rows), "last": max((r["last"] for r in rows), default=None), "risk": RISK,
            "ready": sorted(({**s, "past": past.get(s["strat"])} for r in rows for s in r["ready"] if waits(s)), key=lambda s: -s["at"]),
            "forming": sorted((s for r in rows for s in r["forming"] if waits(s)), key=lambda s: -s["at"]),
            "states": {r["sym"]: r["state"] for r in rows}}


_table, _table_lock = {}, threading.Lock()


def _all(args):
    sym, full = args
    d, out = candles(sym), {n: [] for n in NAMES}
    for side in (1, -1):
        x = P.build(d, side, full)
        for n in NAMES:
            out[n] += [{"status": "CLOSED", "R": f["R"], "t_out": int(x["t"][f["out"]]), "sym": sym} for _, f in P.run(x, n) if f["status"] == "CLOSED"]
    return out


def table(full=True):
    """All eight setups over every pair, side by side. Counted again once a day."""
    syms = need()
    key = (full, len(syms), time.strftime("%Y-%m-%d"))
    with _table_lock:
        if key not in _table:
            with ProcessPoolExecutor(4) as ex:
                got = list(ex.map(_all, [(s, full) for s in syms], chunksize=2))
            for k in [k for k in _table if k[0] == full]:
                del _table[k]
            rows = []
            for n in NAMES:
                ts = sorted((t for g in got for t in g[n]), key=lambda t: t["t_out"])
                rs = np.array([t["R"] for t in ts])
                m = len(rs) // 2
                err = float(rs.std(ddof=1) / np.sqrt(len(rs))) if len(rs) > 1 else None
                rows.append({"strat": n, "logic": P.SETUPS[n][1], "summary": fx.summary(ts), "first": round(float(rs[:m].sum()), 1), "second": round(float(rs[m:].sum()), 1), "err": None if err is None else round(err, 2)})
            _table[key] = {"rows": rows, "pairs": len(syms), "full": full, "from": min(int(pd.read_csv(path(s), nrows=1)["time"][0]) for s in syms)}
        return _table[key]
