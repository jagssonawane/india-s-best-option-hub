"""Smart-money read of one chart, in the words and shapes the page shows: what pa.py finds, the levels of the day, week and month
before, the opening range, VWAP, and the day's events in order. Works on any OHLC frame with a UTC index (IST trading days)."""
from dataclasses import replace

import numpy as np
import pandas as pd

from . import pa
from .market import IST


def _day(idx):
    return pd.Index(idx.tz_convert(IST).date)


def _hm(t):
    return pd.Timestamp(t).tz_convert(IST).strftime("%H:%M")


NAMES = {"BOS": "BOS", "CHOCH": "CHoCH", "CHOCH+": "CHoCH+", "INIT": "Break", "GRAB": "Grab", "SWEEP": "Sweep", "CISD": "CISD", "SMT": "SMT"}
GROUPS = {"obs": ("OB", "BB", "PB"), "fvgs": ("FVG", "BPR"), "sds": ("SD",)}
WORDS = {"OB": "Order block", "BB": "Breaker block", "PB": "Propulsion block", "FVG": "FVG", "IFVG": "Inverted FVG", "BPR": "Balanced range", "SD": "Supply or demand zone"}


def _periods(day):
    w = pd.DatetimeIndex(day).isocalendar()
    return {"D": list(day), "W": list(zip(w.year, w.week)), "M": [(x.year, x.month) for x in day]}


def sessions(idx):
    """A number for each run of candles without a break: nights, weekends and holidays split intraday candles. Daily ones are one run."""
    t = idx.as_unit("s").asi8
    step = np.diff(t)
    if not len(step) or np.median(step) >= 86400:
        return None
    return np.r_[0, np.cumsum(step > 1.5 * np.median(step))].tolist()


def alive(zones, now):
    """Zones no candle has closed through and not too old; of two of a kind that mostly overlap, the newer."""
    out = []
    for z in sorted((z for z in zones if z.dead is None and now - z.at <= pa.CFG.life), key=lambda z: -z.at):
        same = lambda o: o.kind == z.kind and o.dir == z.dir and min(o.hi, z.hi) - max(o.lo, z.lo) > 0.5 * min(o.hi - o.lo, z.hi - z.lo)
        if not any(map(same, out)):
            out.append(z)
    return out


def filled(b, z):
    """A gap is used up once a candle closed inside it, or price went all the way through. A wick that only dips in leaves it."""
    near = z.hi if z.dir > 0 else z.lo
    return z.filled is not None or any(z.dir * (c - near) < 0 for c in b.c[z.at + 1:])


def before(daily, d, day):
    """(name, price, time) of the high and low of the last finished week and month before the newest candle."""
    keys, now = _periods(_day(daily.index)), _periods(day[-1:])
    out = []
    for k in "WM":
        old = [i for i, x in enumerate(keys[k]) if x < now[k][0]]
        if not old or keys[k][0] == keys[k][old[-1]]:        # none, or the first one, which may have begun before these candles
            continue
        part = daily.iloc[[i for i in old if keys[k][i] == keys[k][old[-1]]]]
        for name, col, at in (("H", "high", part["high"].idxmax()), ("L", "low", part["low"].idxmin())):
            v = float(part.loc[at, col])
            here = np.nonzero(np.asarray(day == _day(pd.DatetimeIndex([at]))[0]) & np.isclose(d[col].values, v, rtol=1e-4))[0]
            out.append((f"P{k}{name}", v, d.index[here[0]] if len(here) else at))
    return out


def vwap(df):
    """Volume-weighted average price of each IST day (needs volume; the index has none)."""
    if "volume" not in df or df["volume"].fillna(0).sum() == 0:
        return None
    tp = (df["high"] + df["low"] + df["close"]) / 3
    day = _day(df.index)
    v = df["volume"].fillna(0)
    return (tp * v).groupby(day.values).cumsum() / v.groupby(day.values).cumsum().replace(0, np.nan)


def read(df, swing=3, daily=None, forming=False, other=None):
    """Everything the levels panel shows for one frame. Daily candles have dates for times, and no opening range, VWAP or buyers' share.
    `forming`: the last candle is not finished, so nothing is concluded from it. `other`: candles of a market that moves with this one."""
    if len(df) < 12:
        return None
    d, day = df, _day(df.index)
    done = df.iloc[:-1] if forming else df
    intraday = len(set(day)) < len(d)
    when = _hm if intraday else lambda t: pd.Timestamp(t).tz_convert(IST).strftime("%d %b")
    keys = _periods(day[:len(done)])
    r = pa.scan(done, sessions(done.index), keys if intraday else {k: keys[k] for k in "WM"}, replace(pa.CFG, swing=swing))
    b, ev, t, n = r["bars"], r["events"], done.index, len(done)
    first = int(np.argmax(np.asarray(day == day[-1])))           # today's first candle
    today = d.iloc[first:]
    prev = d[np.asarray(day == sorted(set(day))[-2])] if len(set(day)) > 1 else None
    last = float(d["close"].iloc[-1])
    side = lambda x: "bull" if x.dir > 0 else "bear"
    out = {"price": last, "bias": "neutral" if not ev else "bullish" if ev[-1].dir > 0 else "bearish", "atr": round(b.atr[-1], 2)}
    le = ev[-1] if ev else None
    out["structure"] = {"last": le and {"type": NAMES[le.kind], "dir": side(le), "level": round(le.level, 2), "time": when(t[le.at]), "today": le.at >= first},
                        "breaks_today": sum(e.at >= first for e in ev)}

    away = {z.info["gap"] for z in r["zones"] if z.kind == "BAG" and z.dead is None}
    stamp = lambda i: int(t[i].timestamp())

    def fmt(z):
        x = {"dir": z.dir, "lo": round(z.lo, 2), "hi": round(z.hi, 2), "kind": "BAG" if z.kind == "FVG" and z.at in away else z.kind,
             "time": stamp(z.at if "was" in z.info else z.i), "tested": z.touched is not None,
             "dist_pct": round(((z.hi if last > z.hi else z.lo if last < z.lo else last) / last - 1) * 100, 2)}
        if z.touched is not None:                                # how deep price has been in it
            x["left"] = round(max(z.lo, min(b.l[z.touched:])) if z.dir > 0 else min(z.hi, max(b.h[z.touched:])), 2)
        return x
    live = alive([z for z in r["zones"] if z.kind not in ("BAG", "IFVG") and not (z.kind in GROUPS["fvgs"] and filled(b, z))], n - 1)
    both = [z for z in live if z.kind == "BPR"]                 # it stands for the gap it fills most of
    live = [z for z in live if z.kind != "FVG" or not any(min(z.hi, x.hi) - max(z.lo, x.lo) > 0.5 * (z.hi - z.lo) for x in both)]
    zones = {g: sorted((fmt(z) for z in live if z.kind in kinds), key=lambda z: abs(z["dist_pct"])) for g, kinds in GROUPS.items()}
    out["order_blocks"], out["fvgs"], out["supply_demand"] = (zones[g][:3] for g in GROUPS)
    rg = r["range"]
    out["range"] = rg and {"lo": round(rg[0], 2), "hi": round(rg[1], 2), "time": stamp(rg[2]), "dir": rg[3], "pct": round((last - rg[0]) / (rg[1] - rg[0]) * 100)}

    liq = {}
    if daily is not None and len(daily) >= 2:
        old = daily[np.asarray(_day(daily.index) < day[-1])]
        if len(old):
            liq["pdh"], liq["pdl"], liq["pdc"] = (float(old[k].iloc[-1]) for k in ("high", "low", "close"))
    elif prev is not None and len(prev):
        liq["pdh"], liq["pdl"], liq["pdc"] = float(prev["high"].max()), float(prev["low"].min()), float(prev["close"].iloc[-1])
    m = (today.index.tz_convert(IST).hour * 60 + today.index.tz_convert(IST).minute) - 555
    orng = today[np.asarray(m < 15)]
    if intraday and len(orng):
        liq["or_hi"], liq["or_lo"] = float(orng["high"].max()), float(orng["low"].min())
    # Yesterday's high and low today: run and closed back is a sweep, still beyond is not.
    swept, beyond = [], []
    for k, s in (("pdh", 1), ("pdl", -1)):
        x = b.h if s > 0 else b.l
        i = next((i for i in range(first, n) if k in liq and s * (x[i] - liq[k]) > 0), None)
        if i is None:
            continue
        got = pa.raids(b, [{"side": s, "price": liq[k], "i": first, "at": first - 1, "src": k.upper(), "taken": i}])
        if s * (b.c[-1] - liq[k]) > 0:
            beyond.append((k.upper(), t[i]))
        elif got and got[0].kind != "BREAK":
            swept.append((k.upper(), t[got[0].at]))
    for name, x in (("swept", swept), ("beyond", beyond)):
        liq[name] = [f"{k} {_hm(at)}" if intraday else k for k, at in x]
    levels = before(daily if daily is not None else d, d, day) if daily is not None or not intraday else []
    levels = [{"label": k, "price": round(v, 2), "time": int(at.timestamp())} for k, v, at in levels]
    for s in (1, -1):                                            # stops still waiting: equal highs and lows, and the nearest swings
        rest = sorted((v for v in r["levels"] if v["side"] == s and v["taken"] is None and v["src"][0] in "Es" and s * (v["price"] - last) > 0), key=lambda v: (v["src"] == "swing", abs(v["price"] - last)))
        known = [x["price"] for x in levels] + [liq[k] for k in ("pdh", "pdl") if k in liq]
        for v in rest[:2]:
            if all(abs(v["price"] - k) > pa.CFG.eq_atr * b.atr[-1] for k in known):
                levels.append({"label": {"swing": "BSL" if s > 0 else "SSL"}.get(v["src"], v["src"]), "price": round(v["price"], 2), "time": stamp(v["i"])})
    liq["levels"] = levels
    out["liquidity"] = {k: (round(v, 2) if isinstance(v, float) else v) for k, v in liq.items()}

    vw = vwap(d) if intraday else None
    if vw is not None:
        out["vwap"] = round(float(vw.iloc[-1]), 2)
        up = today[today["close"] >= today["open"]]["volume"].sum()
        tot = today["volume"].sum()
        out["buyers_pct"] = round(float(up / tot * 100)) if tot else None

    runs = [e for e in r["raids"] if e.kind != "BREAK"] + r["cisd"]
    if other is not None:
        both = done.index.intersection(other.index)
        at = done.index.get_indexer(both)
        if len(both) > 60:
            for e in pa.smt(pa.Bars(done.loc[both]), pa.Bars(other.loc[both])):
                e.at, e.info["from"] = int(at[e.at]), int(at[e.info["from"]])
                e.info["src"], e.level = "SMT", e.info["start"]
                runs.append(e)
    runs.sort(key=lambda e: e.at)
    # the day's events in order
    evs = []
    if "pdc" in liq and len(today):
        o = float(today["open"].iloc[0])
        gap = (o / liq["pdc"] - 1) * 100
        if abs(gap) >= 0.2:
            fill = today[today["low"] <= liq["pdc"]] if gap > 0 else today[today["high"] >= liq["pdc"]]
            evs.append((today.index[0], f"Gap {'up' if gap > 0 else 'down'} {gap:+.1f}%"))
            if len(fill):
                evs.append((fill.index[0], "Gap filled"))
    evs += [(t[e.at], f"{NAMES[e.kind]} {'up' if e.dir > 0 else 'down'}") for e in ev if e.at >= first]
    evs += [(t[z.at], f"{WORDS[z.kind]} formed ({'bull' if z.dir > 0 else 'bear'})") for z in r["zones"] if z.at >= first and z.kind in WORDS]
    evs += [(at, f"{k} swept") for k, at in swept] + [(at, f"Beyond {k}") for k, at in beyond]
    evs += [(t[e.at], f"{NAMES[e.kind]} {'up' if e.dir > 0 else 'down'}") for e in runs if e.at >= first and e.kind in ("CISD", "SMT") and e.info["src"] != "swing"]
    evs.sort(key=lambda x: x[0])
    gaps = [(at, x) for at, x in evs if x.startswith("Gap")]
    rest = [(at, x) for at, x in evs if not x.startswith("Gap")]
    out["events"] = [{"time": when(at), "text": x} for at, x in gaps + rest[-(16 - len(gaps)):]]
    line = lambda e: {"time": stamp(e.at), "type": NAMES[e.kind], "dir": side(e), "level": round(e.level, 5), "from": stamp(e.info["from"])}
    out["chart"] = {"events": [line(e) for e in ev[-40:]], **{g: z[:12] for g, z in zones.items()},
                    "runs": [{**line(e), "minor": e.info["src"] == "swing"} for e in runs[-60:]],
                    "vwap": [{"time": int(at.timestamp()), "value": round(float(v), 2)} for at, v in vw.items() if at >= today.index[0] and not np.isnan(v)] if vw is not None else []}
    return out
