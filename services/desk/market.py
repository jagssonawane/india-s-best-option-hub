"""The forex market at a glance: top movers with how unusual the move is, and the strength of the eight main currencies."""
import threading

import numpy as np
import pandas as pd

import fx

# key -> label, candle length, candles back. A day starts at the New York close.
PERIODS = {"m15": ("15 min", "15m", 1), "h1": ("1 hour", "15m", 4), "h4": ("4 hours", "15m", 16), "d1": ("Day", "1d", 1), "w1": ("Week", "1d", 5), "m1": ("Month", "1d", 21)}
MAIN = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD"]
DAY = 96                # 15-minute candles in 24 hours
LOOK = {"15m": 2000, "1d": 500}
_cache, _lock = {}, threading.Lock()


def _r(v, d=2):
    return round(float(v), d) if v is not None and np.isfinite(v) else None


def moves(c, back, look):
    """Change over `back` candles in percent, and that change in standard deviations of all such changes before."""
    if len(c) <= back + 30:
        return None, None
    x = (c[back:] / c[:-back] - 1) * 100
    past = x[-look - 1:-1]
    sd = past.std()
    return float(x[-1]), float(x[-1] / sd) if sd > 0 else None


def rsi(c, n=14):
    d = np.diff(c, prepend=c[0])
    up, dn = (pd.Series(np.maximum(s * d, 0)).ewm(alpha=1 / n, adjust=False).mean().values[-1] for s in (1, -1))
    return 100 - 100 / (1 + up / max(dn, 1e-12))


def pair(p):
    s = p["sym"]
    got = {tf: fx.load(s, tf) for tf in LOOK}
    if any(d is None or len(d) < 60 for d in got.values()):
        return None
    close = {tf: d["close"].values.astype(float) for tf, d in got.items()}
    day, dg = got["1d"], fx.digits(s)
    pip = fx.pip(s)
    now, out = close["15m"][-1], {}
    for k, (_, tf, back) in PERIODS.items():
        c = close[tf]
        chg, z = moves(c, back, LOOK[tf])
        out[k] = {"chg": _r(chg, 3), "z": _r(z), "pips": _r((c[-1] - c[-1 - back]) / pip, 1)} if chg is not None else None
    r20 = np.diff(np.log(close["1d"][-21:]))
    lo, hi = day["low"].values[-20:].min(), day["high"].values[-20:].max()
    c15 = close["15m"]
    then = lambda i: moves(c15[: len(c15) - i], DAY, LOOK["15m"])[1]
    return {**{k: p[k] for k in ("sym", "base", "quote", "group")}, "digits": dg, "price": _r(now, dg), "moves": out, "rsi": _r(rsi(close["1d"]), 1), "vol": _r(r20.std() * np.sqrt(252) * 100, 1),
            "pos20": _r((now - lo) / (hi - lo) * 100, 0) if hi > lo else None, "spread_pips": _r(got["15m"]["spread"].iloc[-1] * 10.0 ** -dg / pip, 1), "z24": then(0), "z24_before": then(4)}


def average(rows, value):
    """Each main currency's average against the other seven."""
    got = {k: [] for k in MAIN}
    for r in rows:
        v = value(r)
        if r["base"] in got and r["quote"] in got and v is not None:
            got[r["base"]].append(v)
            got[r["quote"]].append(-v)
    return {k: float(np.mean(v)) for k, v in got.items() if v}


def overview():
    m = fx.meta()
    key = m and m["synced"]
    with _lock:
        if key not in _cache:
            rows = [r for r in map(pair, fx.PAIRS) if r]
            now, before = average(rows, lambda r: r["z24"]), average(rows, lambda r: r["z24_before"])
            _cache.clear()
            _cache[key] = {
                "periods": [{"key": k, "label": a} for k, (a, *_ ) in PERIODS.items()],
                "strength": {k: {c: _r(v, 3) for c, v in average(rows, lambda r: (r["moves"][k] or {}).get("chg")).items()} for k in PERIODS},
                # 5 is neutral; 0 and 10 are an average move of two standard deviations against the others.
                "meter": [{"ccy": c, "score": _r(min(10, max(0, 5 + 2.5 * now[c])), 1), "turn": int(np.sign(round(now[c] - before.get(c, now[c]), 2)))} for c in MAIN if c in now],
                "rows": [{k: v for k, v in r.items() if not k.startswith("z24")} for r in rows]}
        return {**_cache[key], "meta": fx.info(m)}
