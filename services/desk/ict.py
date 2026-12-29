"""Buy setups by ICT / smart-money rules on the last closed candle: forex on 1-hour candles, shares on daily ones.
Each needs an uptrend on the daily chart. Read by Option Hub's engine, which sends the alerts."""
import threading
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import fx
import screen
from lab import features as F
from lab import strategies as L
from lab import swing as S

FX_TF = "60m"
CONCEPTS = {"Order block": L.order_block, "Fair value gap": L.fvg_retest, "Break of structure": L.bos, "50% pullback after a break": L.bos_fib}
_cache, _lock = {}, threading.Lock()


def sweep(f):
    """Price takes out the last swing low, where stops rest, and closes back above it."""
    low = L.shift(f["swl"])
    return (f["l"] < low) & (f["c"] > low) & (f["c"] > f["o"]), f["l"] - 0.1 * f["atr"]


def fired(f, up):
    """Concepts on the last candle of f, with the nearest stop; None when there is none."""
    if not up:
        return None
    i, names, stops = f["n"] - 1, [], []
    for name, fn in {"Liquidity sweep": sweep, **CONCEPTS}.items():
        sig, stop = fn(f)
        if np.asarray(sig, bool)[i] and np.isfinite(stop[i]) and stop[i] < f["c"][i]:
            names.append(name)
            stops.append(float(stop[i]))
    return (names, max(stops)) if names else None


def daily_frame(d):
    """What the concepts read, on daily candles: `day` stays the same, since there a zone lives for weeks, not one session."""
    o, h, l, c = (d[k].values.astype(float) for k in ("open", "high", "low", "close"))
    n = len(c)
    tr = np.maximum(h - l, np.maximum(abs(h - F.shift(c, 1, c[0])), abs(l - F.shift(c, 1, c[0]))))
    swh, swl = F.swings(h, l, 2)
    return {"o": o, "h": h, "l": l, "c": c, "n": n, "atr": F.rma(tr, 14), "day": np.zeros(n, int), "body": abs(c - o), "rng": np.maximum(h - l, 1e-12), "swh": swh, "swl": swl}


def setup(market, sym, tf, t, got, close, dg):
    names, stop = got
    return {"market": market, "sym": sym, "tf": tf, "at": int(t), "concepts": names, "entry": round(close, dg), "stop": round(stop, dg), "target": round(close + 2 * (close - stop), dg), "digits": dg}


def of_pair(sym):
    x = fx.frames(sym, FX_TF)
    if x is None:
        return None
    d, f, _ = x
    got = fired(f, bool(f["dup"][-1]))
    return got and setup("fx", sym, FX_TF, d.index[-1].timestamp(), got, float(f["c"][-1]), fx.digits(sym))


def of_share(args):
    sym, day = args
    d = screen._clean(sym)
    if d is None or str(d.index[-1].date()) != day:
        return None
    f = daily_frame(d.iloc[-400:])
    c = d["close"]
    s50, s200 = c.iloc[-50:].mean(), c.iloc[-200:].mean()
    got = fired(f, c.iloc[-1] > s200 and s50 > s200)
    return got and setup("swing", sym, "1d", d.index[-1].timestamp(), got, float(c.iloc[-1]), 2)


def setups(market):
    if market == "fx":
        key, fn, jobs = (fx.meta() or {}).get("synced"), of_pair, [p["sym"] for p in fx.PAIRS if (fx.ROOT / FX_TF / f"{p['sym']}.csv").exists()]
    else:
        d = screen.data()
        key, fn, jobs = (screen.STATE["key"], d["day"]), of_share, [(r["sym"], d["day"]) for r in d["rows"]]
    with _lock:
        if _cache.get(market, (None,))[0] != key:
            with ProcessPoolExecutor(4) as ex:
                _cache[market] = (key, sorted((s for s in ex.map(fn, jobs, chunksize=4) if s), key=lambda s: -len(s["concepts"])))
    found, only = _cache[market][1], (fx.favourites() or []) if market == "fx" else []
    if only:                                    # the user's pairs, once there are any
        found, jobs = [s for s in found if s["sym"] in only], [s for s in jobs if s in only]
    # The candles' own age travels along: the engine does not alert on old ones.
    return {"market": market, "checked": len(jobs), "favourites": bool(only), "setups": found, "synced": key if market == "fx" else screen.STATE["key"], "busy": fx.SYNC["running"] if market == "fx" else bool(screen.STATE["refreshing"])}
