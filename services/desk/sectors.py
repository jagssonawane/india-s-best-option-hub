"""Sector baskets of about 500 companies over nine periods, weighted equally and by market value, with NIFTY beside them."""
import json
import threading

import numpy as np
import pandas as pd

import screen
from lab import bars as B
from lab import swing as S
from sm import market as M

# key -> label, how far back. From one year on, returns are per year.
PERIODS = {"d1": ("1D", None), "w1": ("1W", {"days": 7}), "m1": ("1M", {"months": 1}), "m3": ("3M", {"months": 3}), "m6": ("6M", {"months": 6}),
           "y1": ("1Y", {"years": 1}), "y2": ("2Y", {"years": 2}), "y3": ("3Y", {"years": 3}), "y5": ("5Y", {"years": 5})}
MIN_MEMBERS = 3
_cache, _lock = {}, threading.Lock()


def _r(v, d=2):
    return round(float(v), d) if v is not None and np.isfinite(v) else None


def growth(c, day):
    """Price now over price then, for every period this history covers."""
    out = {}
    for k, (_, back) in PERIODS.items():
        then = c.iloc[:-1] if back is None else c[c.index <= day - pd.DateOffset(**back)]
        out[k] = float(c.iloc[-1] / then.iloc[-1]) if len(then) else None
    return out


def change(g, k):
    """Growth as percent; a year's worth of it from two years on."""
    years = PERIODS[k][1] and PERIODS[k][1].get("years", 1)
    return None if g is None else (g ** (1 / (years or 1)) - 1) * 100


def basket(rows, weighted):
    """Growth of a basket bought at the start: equal money in each, or by market value then (today's value taken back by the price)."""
    out = {}
    for k in PERIODS:
        have = [r for r in rows if r["growth"][k] is not None and (not weighted or r["mcap"])]
        if len(have) * 2 < len(rows) or not have:
            out[k] = None
        elif weighted:
            out[k] = change(sum(r["mcap"] for r in have) / sum(r["mcap"] / r["growth"][k] for r in have), k)
        else:
            out[k] = change(float(np.mean([r["growth"][k] for r in have])), k)
    # The year's path of the same basket, for the distance from its high.
    have = [r for r in rows if len(r["year"]) and (not weighted or r["mcap"])]
    path = pd.concat([r["year"] / r["year"].iloc[0 if not weighted else -1] * (r["mcap"] if weighted else 1) for r in have], axis=1).ffill().bfill().sum(axis=1) if have else None
    return {**{k: _r(v) for k, v in out.items()}, "high": _r((path.iloc[-1] / path.max() - 1) * 100) if path is not None else None}


def closes(sym):
    d = B.load(sym, "1d")
    if d is None:
        return None
    c = d["close"].dropna()
    c.index = pd.DatetimeIndex(c.index.date)
    return c[~c.index.duplicated(keep="last")]


def build():
    cls = json.loads((M.DATA / "classification.json").read_text())
    nifty = closes("NIFTY")
    got = {p.stem: closes(p.stem) for p in sorted((B.ROOT / "1d").glob("*.pkl")) if p.stem not in S.SKIP and p.stem in cls}
    got = {s: c for s, c in got.items() if c is not None and len(c) > 1}
    day = pd.Series([c.index[-1] for c in got.values()]).median()
    nifty = nifty[nifty.index <= day]
    rows = []
    for s, c in got.items():
        c = c[c.index <= day]
        if len(c) < 2 or c.index[-1] < day:          # halted, or its last candle is not there yet
            continue
        m = cls[s]
        rows.append({"sym": s, "name": m.get("name") or s, "sector": m.get("sector") or "Other", "industry": m.get("industry") or "Other", "mcap": m.get("mcap") or 0, "growth": growth(c, day), "year": c[c.index > day - pd.DateOffset(years=1)]})
    single = lambda c, g: {**{k: _r(change(g[k], k)) for k in PERIODS}, "high": _r((c.iloc[-1] / c.max() - 1) * 100)}
    groups = []
    for level in ("sector", "industry"):
        by = {}
        for r in rows:
            by.setdefault(r[level], []).append(r)
        groups += [{"level": level, "name": k, "parent": v[0]["sector"], "n": len(v), "equal": basket(v, False), "cap": basket(v, True), "members": [r["sym"] for r in v]} for k, v in by.items() if len(v) >= MIN_MEMBERS]
    ng = growth(nifty, day)
    return {"day": str(day.date()), "periods": [{"key": k, "label": a, "yearly": bool(b and "years" in b)} for k, (a, b) in PERIODS.items()], "groups": groups,
            "nifty": single(nifty[nifty.index > day - pd.DateOffset(years=1)], ng), "all": {"n": len(rows), "equal": basket(rows, False), "cap": basket(rows, True)},
            "stocks": {r["sym"]: {"name": r["name"], "mcap_cr": _r(r["mcap"] / 1e7, 0), **single(r["year"], r["growth"])} for r in rows}, "absent": len(got) - len(rows)}


def table():
    key = screen._files_key()
    with _lock:
        if key not in _cache:
            data = build()
            _cache.clear()
            _cache[key] = data
        return {**_cache[key], "meta": {"source": "Yahoo daily candles", "asOf": key[0], "state": "eod", "stale": False, "reason": None}}
