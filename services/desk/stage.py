"""The Smart money stage for currency pairs: the newest forex day in the same shape as Market Lab's sm/live, plus tick volume."""
import threading
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import fx
import market
from sm import smc                                # noqa: E402  (fx puts Market Lab on the path)

TF, STEP = "15m", 15
KEEP = 400              # candles the structure is read from
NORMAL = 20             # days that make a normal range and a normal volume
CARDS = ("EURUSD", "USDJPY", "XAUUSD")
_cache, _lock = {}, threading.Lock()


def flow(d, days, today):
    """Price changes ("ticks") per candle, the direction of each candle, and the day so far against the same hours of the days before."""
    t = d[days == today]
    m = lambda x: x.index.hour * 60 + x.index.minute
    v, up = t["volume"].values.astype(float), np.where(t["close"].values >= t["open"].values, 1, -1)
    past = [x for x in sorted(set(days)) if x < today][-NORMAL:]
    same = d[np.isin(days, past) & (m(d) <= m(t)[-1])]
    usual = same["volume"].sum() / len(past) if len(past) >= NORMAL / 2 else 0
    return {"bars": [[int(a) + STEP, float(b), int(c)] for a, b, c in zip(m(t), v, up)], "total": float(v.sum()), "net": float((v * up).sum()), "rel": round(float(v.sum() / usual), 2) if usual else None}


def pair(sym):
    d, daily = fx.load(sym, TF), fx.load(sym, "1d")
    if d is None or daily is None or len(d) < 100 or len(daily) < NORMAL + 2:
        return None
    days = np.asarray(d.index.date)                # the broker's midnight is the New York close
    today = days[-1]
    t, past = d[days == today], daily[np.asarray(daily.index.date) < today]
    o, last, prev = float(t["open"].iloc[0]), float(t["close"].iloc[-1]), past.iloc[-1]
    dg, p = fx.digits(sym), fx.BY_SYM[sym]
    rng = float(((past["high"] - past["low"]) / past["close"]).iloc[-NORMAL:].mean() * 100)
    minute = (t.index.hour * 60 + t.index.minute).values + STEP
    k = 10.0 ** max(0, dg - 2)                     # smc.read rounds to two decimals
    big = lambda x: x[["open", "high", "low", "close"]] * k
    n = d.iloc[-KEEP:]
    rd = smc.read(big(n).assign(volume=n["volume"]), daily=big(daily), forming=True)
    rd = rd and fx.unscale(rd, k, dg)
    st = rd and rd["structure"]["last"]
    begin = int(t.index[0].timestamp()) - int(minute[0] - STEP) * 60
    fo = (last / o - 1) * 100
    path = [[0, 0.0]] + [[int(a), round(float(b), 4)] for a, b in zip(minute, (t["close"].values / o - 1) * 100)]
    return {"sym": sym, "name": f"{p['base']} against {p['quote']}", "sector": f"{p['base']}/{p['quote']}", "base": p["base"], "quote": p["quote"], "groups": [p["base"], p["quote"]], "digits": dg, "begin": begin, "minute": int(minute[-1]),
            "ltp": round(last, dg), "pct": round((last / float(prev["close"]) - 1) * 100, 3), "from_open": round(fo, 3), "disp": round(fo / rng, 2) if rng else 0.0, "path": path,
            "bars": [[round(float(v), dg) for v in r] for r in t[["open", "high", "low", "close"]].values],
            "liq": [a for a, hit in (("above PDH", last > prev["high"]), ("PDH swept", t["high"].max() > prev["high"] >= last), ("below PDL", last < prev["low"]), ("PDL swept", t["low"].min() < prev["low"] <= last)) if hit],
            "read": rd and {"struct": st and {x: st[x] for x in ("type", "dir", "time")}, "ob": (rd["order_blocks"] or [None])[0], "fvg": (rd["fvgs"] or [None])[0], "liq": {k: rd["liquidity"][k] for k in ("swept", "beyond")},
                            "ev": [[(e["time"] - begin) // 60, 1 if e["dir"] == "bull" else -1] for e in rd["chart"]["events"] if e["time"] >= begin]},
            "trail": next((v for m, v in reversed(path) if m <= minute[-1] - 60), None), "flow": flow(d, days, today)}


def board():
    """All pairs, the strongest first. A pair whose newest candle is from an earlier day than the others' is left out."""
    m = fx.meta()
    key = m and m["synced"]
    with _lock:
        if key not in _cache:
            with ProcessPoolExecutor(4) as ex:
                rows = [r for r in ex.map(pair, [p["sym"] for p in fx.PAIRS]) if r]
            _cache.clear()
            _cache[key] = shape(rows, {r["sym"]: r for r in market.overview()["rows"]})
        return {**_cache[key], "meta": fx.info(m)}


def shape(rows, extra):
    begin = max((r["begin"] for r in rows), default=0)
    late = sorted(r["sym"] for r in rows if r["begin"] < begin)
    rows = [r for r in rows if r["begin"] == begin]
    bull = sorted((r for r in rows if r["from_open"] > 0), key=lambda r: -r["disp"])
    bear = sorted((r for r in rows if r["from_open"] <= 0), key=lambda r: r["disp"])
    for side, some in (("bull", bull), ("bear", bear)):
        for i, r in enumerate(some):
            r.update(rank=i + 1, side=side)
    for r in rows:
        r["more"] = {k: extra.get(r["sym"], {}).get(k) for k in ("rsi", "vol", "pos20", "spread_pips")}
    strong = market.average(rows, lambda r: r["pct"])
    sectors = []
    for c, v in sorted(strong.items(), key=lambda x: -x[1]):
        # A pair that falls is a gain for its second currency.
        own = [r["pct"] * (1 if r["groups"][0] == c else -1) for r in rows if c in r["groups"]]
        sectors.append({"name": c, "pct": round(v, 2), "up": sum(x > 0 for x in own), "down": sum(x < 0 for x in own), "n": len(own)})
    by = {r["sym"]: r for r in rows}
    cards = {s: {**{k: by[s][k] for k in ("ltp", "pct", "from_open", "path", "bars", "read", "digits")}, "delay": 0} for s in CARDS if s in by}
    return {"begin": begin, "minute": max((r["minute"] for r in rows), default=1), "late": late, "indices": cards, "stocks": rows, "sectors": sectors, "bull": [r["sym"] for r in bull], "bear": [r["sym"] for r in bear]}
