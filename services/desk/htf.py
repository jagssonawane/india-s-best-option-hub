"""ICT and SMC levels of a larger timeframe (1 hour, 4 hours or a day) and the signals they give, for the Forex ICT tracker.
Everything is read from closed 5-minute candles, so the levels do not depend on the candles a chart shows.
Rules are written for buying; for selling the chart is turned upside down, as in the playbook, whose building blocks these are."""
import threading
import time

import numpy as np
import pandas as pd

import fx
import play
from lab import playbook as P

TFS = {"60m": ("h1", 60, 5), "4h": ("h4", 240, 15), "1d": ("d1", 1440, 60)}     # its candles, their minutes, minutes of the candle that confirms
NAMES = {"ob": "Order block", "fvg": "Fair value gap", "sweep": "Liquidity sweep"}
LIFE = 120              # larger candles a level stays of use, and after which an open trade is closed
WAIT = 2                # larger candles to wait for the confirmation after a touch
SHOWN = 40              # signals of the page's list
_scan, _lock = {}, threading.Lock()


def _holds(q, i):
    """The smaller candle that 5-minute candle i belongs to."""
    b = q["done"][i]
    return b - 1 if b and q["last"][b - 1] == i else b


def _confirm(x, q, start, floor, minutes):
    """From 5-minute candle `start`: the smaller candle that closes above the last lower high while none closes under `floor`.
    (its last 5-minute candle, lowest price on the way), "wait" when the candles end first, or None."""
    a = _holds(q, start)
    known = q["sh"][q["sh"] < a - 1]             # a swing high needs one more closed candle
    if not len(known):
        return None
    goal, end, low = q["h"][known[-1]], P._until(x, start, minutes), np.inf
    for b in range(a, q["closed"]):
        i = q["last"][b]
        if i > end:
            return None
        low = min(low, q["l"][b])
        if q["c"][b] < floor:
            return None
        if b > a and q["c"][b] > goal:
            return i, low
    return "wait" if x["t"][-1] < x["t"][start] + minutes * 60 else None


def _side(x, tf):
    """Levels, trades and waiting patterns of one direction."""
    name, size, small = TFS[tf]
    k, q = x[name], P._candles(x, small)
    for c in (k, q):
        c["closed"] = int(c["done"][-1])
    q["sh"] = P._swing_highs(q["h"])
    at = lambda a: np.where(k["done"] > 0, k["s"][a][np.maximum(k["done"] - 1, 0)], 0)
    trend = at("trend")
    x = {**x, "lo1": at("lo"), "hi1": at("hi")}  # the playbook's order then judges by this timeframe's swing range
    l, ideas, zones, waiting = x["l"], {}, [], []

    def idea(kind, touch, floor, bottom):
        if trend[touch] != 1:
            return
        got = _confirm(x, q, touch, floor, WAIT * size)
        if got == "wait":
            waiting.append({"kind": kind, "at": int(x["t"][touch]) + 300, "ends": int(x["t"][touch]) + 300 + WAIT * size * 60})
        elif got and trend[got[0]] == 1:
            i, low = got
            old = ideas.get(i, (set(), np.inf))
            ideas[i] = (old[0] | {kind}, min(old[1], bottom, low))

    for kind, lo, hi, first, j in P.zones(x, k):
        i = k["last"][j]
        end = P._until(x, i, LIFE * size)
        hit = np.nonzero(l[i + 1:end + 1] <= hi)[0]
        touch = i + 1 + int(hit[0]) if len(hit) else None
        closes = k["c"][j + 1:k["closed"]]
        dead = (closes < (hi if kind == "fvg" else lo)).any() or kind == "fvg" and (l[i + 1:] <= lo).any() or x["t"][-1] > x["t"][i] + LIFE * size * 60
        if not dead:
            zones.append({"kind": kind, "lo": lo, "hi": hi, "time": int(x["t"][k["first"][first]]), "tested": touch is not None})
        if touch is not None:
            idea(kind, touch, lo, lo)

    lows, rest = P._swing_highs(-k["l"][:k["closed"]]), []
    for j in lows:                               # resting lows: stops wait under them until price goes there
        price, i = k["l"][j], k["last"][j + 1]
        end = P._until(x, i, LIFE * size)
        under = np.nonzero(l[i + 1:end + 1] < price)[0]
        if not len(under):
            if x["t"][-1] <= x["t"][i] + LIFE * size * 60:
                rest.append({"price": price, "time": int(x["t"][k["first"][j]])})
            continue
        touch = i + 1 + int(under[0])
        b = _holds(q, touch)
        if b < q["closed"] and q["c"][b] > price:            # taken and closed back above in one smaller candle
            idea("sweep", touch, q["l"][b], q["l"][b])

    trades, busy = [], -1
    for i, (kinds, bottom) in sorted(ideas.items()):
        if i <= busy:
            continue
        window = P._window(x, i, P.WINDOWS)
        o = P._order(x, i, x["c"][i], bottom, None, x["hi1"][i], "", window, limit=False, close_at=int(x["t"][i]) + 300 + LIFE * size * 60)
        f = o and P.follow(x, o)
        if f:
            busy = f.get("out", x["n"])
            trades.append((sorted(kinds, key=list(NAMES).index), window, o, f))
    return {"zones": zones, "rest": rest, "trades": trades, "waiting": waiting, "trend": int(trend[-1]), "lo": x["lo1"][-1], "hi": x["hi1"][-1]}


def _breaks(x, k):
    """Every break of the structure, each way, with the swing it broke."""
    s, out = k["s"], []
    for j in range(1, k["closed"]):
        if s["ago"][j] or not s["trend"][j]:
            continue
        up = s["trend"][j] > 0
        i = s["of"][j]
        out.append({"type": "BOS" if s["bos"][j] else "CHoCH", "dir": "bull" if up else "bear", "level": k["h" if up else "l"][i], "from": int(x["t"][k["first"][i]]), "time": int(x["t"][k["first"][j]])})
    return out


def _read(sym, x, tf, up, down):
    """What the chart draws, in the shape of the smart-money reader. The same for every candle length."""
    dg, price, k = fx.digits(sym), x["c"][-1], x[TFS[tf][0]]
    r = lambda v: round(float(v), dg)
    zones = {"ob": [], "fvg": []}
    for side, s in ((1, up), (-1, down)):
        for z in s["zones"]:
            lo, hi = sorted((side * z["lo"], side * z["hi"]))
            near = hi if price > hi else lo if price < lo else price
            zones[z["kind"]].append({"dir": side, "lo": r(lo), "hi": r(hi), "time": z["time"], "tested": z["tested"], "dist_pct": round(float(near / price - 1) * 100, 3)})
    d, label = x["d1"], {"60m": "1H", "4h": "4H", "1d": "D"}[tf]
    n = int(d["done"][-1])
    week = pd.Index(pd.to_datetime(x["wall"][d["first"]] * 60, unit="s")).to_period("W-SAT")
    old = week[:n] == week[-1] - 1
    def ends(names, a, b):
        """The high and low of 5-minute candles a to b, each with the time of its candle."""
        i, j = a + int(np.argmax(x["h"][a:b + 1])), a + int(np.argmin(x["l"][a:b + 1]))
        return [(names[0], x["h"][i], int(x["t"][i])), (names[1], x["l"][j], int(x["t"][j]))]
    levels = ends(("PDH", "PDL"), d["first"][n - 1], d["last"][n - 1]) if n else []
    if old.any():
        days = np.nonzero(old)[0]
        levels += ends(("PWH", "PWL"), d["first"][days[0]], d["last"][days[-1]])
    near = lambda s, side: sorted(((side * z["price"], z["time"]) for z in s["rest"]), key=lambda v: abs(v[0] - price))[:2]
    levels += [(f"{label} high", *v) for v in near(down, -1)] + [(f"{label} low", *v) for v in near(up, 1)]
    named = {}
    for a, v, at in levels:                      # one price with two names is one line
        l = named.setdefault(r(v), {"names": [], "time": at})
        l["time"] = min(l["time"], at)
        if a not in l["names"]:
            l["names"].append(a)
    lo, hi = up["lo"], up["hi"]
    since = lambda a, v: int(x["t"][k["first"][np.nonzero(k[a] == v)[0][-1]]])
    ev = _breaks(x, k)
    return {"bias": up["trend"], "price": r(price),
            "liquidity": {"levels": [{"label": ", ".join(a["names"]), "price": v, "time": a["time"]} for v, a in named.items()]},
            "range": {"lo": r(lo), "hi": r(hi), "time": min(since("l", lo), since("h", hi))} if hi > lo else None,
            "chart": {"obs": zones["ob"], "fvgs": zones["fvg"], "events": [{**e, "level": r(e["level"])} for e in ev[-12:]], "vwap": []}}


def _signal(sym, x, side, tf, t):
    """A trade in the shape the chart and the page read, in the pair's own prices."""
    kinds, window, o, f = t
    p = lambda v: round(float(side * v), fx.digits(sym))
    e = f.get("fill", o["entry"])
    stop = e - f["r"] if "r" in f else o["stop"]
    out = {"sym": sym, "digits": fx.digits(sym), "side": side, "status": {"PENDING": "SIGNAL"}.get(f["status"], f["status"]), "concepts": [NAMES[a] for a in kinds], "session": window,
           "at": int(x["t"][o["at"]]) + 300, "t_in": int(x["t"][f["in"]] if "in" in f else x["t"][o["at"]]), "p_in": p(e), "stop": p(stop), "tp1": p(e + (e - stop)), "target": p(o["tp2"]),
           "rr": round(float((o["tp2"] - e) / (e - stop)), 1), "pips": round(float((e - stop) / fx.pip(sym)), 1), **play.direction(x, o["at"]), "half": bool(f.get("half")), "R": round(float(f["R"]), 2) if "R" in f else None}
    if f["status"] == "CLOSED":
        out.update(t_out=int(x["t"][f["out"]]), p_out=p(f["px"]), how=f["how"])
    return out


def key_levels(sym, xs):
    """Supports and resistances that hold now (the daily ones are only shown, the entry rule does not use them), those close together as one, with the Fibonacci lines of the 1-hour swing on them, and
    the running trade of the setup that enters there."""
    x, dg = xs[1], fx.digits(sym)
    price, k = x["c"][-1], x["h4"]
    near = 0.5 * float((k["h"] - k["l"])[-20:].mean())
    way = play.direction(x, x["n"] - 1)["h1"]
    lo1, hi1 = float(x["lo1"][-1]), float(x["hi1"][-1])
    swing = hi1 - lo1 if way and hi1 > lo1 else 0
    fib = lambda f: hi1 - f * swing if way > 0 else lo1 + f * swing
    found = sorted((*sorted((s * lo, s * hi)), play.words(name, s), s) for s in xs for _, end, lo, hi, name in {*P.levels(xs[s]), *P.levels(xs[s], (("d1", "Daily"),))} if end == x["n"] - 1 and (lo == hi or not name.startswith("Daily")))        # daily zones are too wide to act on
    zones = []
    for lo, hi, name, _ in found:
        z = next((z for z in reversed(zones) if max(z["hi"], hi) - z["lo"] <= near), None)      # a wide zone stays its own
        if z:
            z["hi"] = max(z["hi"], hi)
            z["from"] += [name] * (name not in z["from"])
        else:
            zones.append({"lo": lo, "hi": hi, "from": [name]})
    band = sorted(fib(f) for f in P.FIB) if swing else None
    for z in zones:
        away = z["lo"] - price if z["lo"] > price else price - z["hi"] if z["hi"] < price else 0
        z.update(side=1 if z["lo"] + z["hi"] < 2 * price else -1, pips=round(float(away / fx.pip(sym)), 1), fib=[f for f in (38.2, 50, 61.8, 70.5, 78.6) if swing and z["lo"] - near / 4 <= fib(f / 100) <= z["hi"] + near / 4])
        z["entry"] = bool(band and z["side"] == way and z["lo"] <= band[1] and z["hi"] >= band[0])
        z["lo"], z["hi"] = round(z["lo"], dg), round(z["hi"], dg)
    pick = lambda s: sorted((z for z in zones if z["side"] == s), key=lambda z: z["pips"])[:5]
    trade = None
    for s, y in xs.items():
        for o, f in P.run(y, P.KEY):
            if f["status"] != "CLOSED":
                e, p = f.get("fill", o["entry"]), lambda v: round(float(s * v), dg)
                trade = {"side": s, "status": f["status"], "at": int(y["t"][o["at"]]) + 300, "t_in": int(y["t"][o["at"]]), "p_in": p(e), "stop": p(o["stop"]), "tp1": p(o["tp1"]), "target": p(o["tp2"]), "why": play.words(o["why"], s)}
    return {"trend": way, "band": band and [round(v, dg) for v in band], "zones": pick(-1)[::-1] + pick(1), "trade": trade}


def of_pair(sym, d=None):
    """All three timeframes of one pair. Every scan reads all stored candles, so a level or signal never depends on when it was asked for."""
    d = play.candles(sym) if d is None else d
    xs, out = {s: P.build(d, s, levels=False) for s in (1, -1)}, {"sym": sym, "last": int(d.index[-1].timestamp())}
    out["key"] = key_levels(sym, xs)
    for tf in TFS:
        up, down = _side(xs[1], tf), _side(xs[-1], tf)
        read = _read(sym, xs[1], tf, up, down)
        trades = sorted((_signal(sym, xs[s], s, tf, t) for s, g in ((1, up), (-1, down)) for t in g["trades"]), key=lambda t: t["at"])
        own = {1: up, -1: down}.get(read["bias"])
        zones = [{**z, "kind": NAMES[a], "pips": round(abs(z["dist_pct"]) / 100 * read["price"] / fx.pip(sym), 1)} for a, b in (("ob", "obs"), ("fvg", "fvgs")) for z in read["chart"][b] if z["dir"] == read["bias"]]
        wait = max(own["waiting"], key=lambda w: w["at"], default=None) if own else None
        out[tf] = {"read": read, "trades": trades, "zone": min(zones, key=lambda z: z["pips"], default=None), "wait": wait and {**wait, "kind": NAMES[wait["kind"]]}, "event": (read["chart"]["events"] or [None])[-1]}
    return out


def record(trades):
    """What the rules earned, with the standard error, so that luck can be told from an edge."""
    ts = sorted((t for t in trades if t["status"] == "CLOSED"), key=lambda t: t["t_out"])
    rs = np.array([t["R"] for t in ts])
    m = len(rs) // 2
    return {"summary": fx.summary(ts), "first": round(float(rs[:m].sum()), 1), "second": round(float(rs[m:].sum()), 1), "err": round(float(rs.std(ddof=1) / np.sqrt(len(rs))), 2) if len(rs) > 1 else None}


def _rows():
    """The newest scan at once; new candles are fetched behind it, so asking again a little later gives them."""
    busy, rows = play.rescan(_scan, _lock, of_pair)
    return busy, {r["sym"]: r for r in rows}


def _sized(rows, tf):
    """Gives a signal that can still be traded its strength, with the record of the finished ones of the same strength."""
    ts = [t for r in rows.values() for t in r[tf]["trades"]]
    past = {w: record([t for t in ts if play.word(t) == w]) for w in play.WORDS}
    return lambda t: t if t["status"] == "CLOSED" else {**t, "strength": play.strength(t, past[play.word(t)]), "pip_usd": fx.pip_usd(t["sym"])}


def board(tf):
    busy, rows = _rows()
    sized, first = _sized(rows, tf), fx.favourites() or []
    trades = [sized(t) for r in rows.values() for t in r[tf]["trades"]]
    rank = {"SIGNAL": 0, "OPEN": 1, "CLOSED": 2}
    return {"tf": tf, "confirm": TFS[tf][2], "busy": busy, "done": play.STATE["done"], "of": len(play.SYMS), "problem": play.STATE["problem"], "last": max((r["last"] for r in rows.values()), default=None),
            "from": min((int(t["at"]) for t in trades), default=None),
            "rows": [{"sym": s, "group": fx.BY_SYM[s]["group"], "digits": fx.digits(s), "price": r[tf]["read"]["price"], "bias": r[tf]["read"]["bias"], "event": r[tf]["event"], "zone": r[tf]["zone"],
                      "wait": r[tf]["wait"] if r[tf]["wait"] and r[tf]["wait"]["ends"] > time.time() else None,
                      "signal": next((sized(t) for t in reversed(r[tf]["trades"]) if t["status"] != "CLOSED"), None)} for s, r in rows.items()],
            "signals": sorted(trades, key=lambda t: (rank[t["status"]], t["sym"] not in first, -t["at"]))[:SHOWN],
            "record": [{"name": n, **record([t for t in trades if n == "All signals" or n in t["concepts"]])} for n in ("All signals", *NAMES.values())]}


def plot(sym, tf):
    _, rows = _rows()
    if sym not in rows:
        raise RuntimeError("The ICT tracker covers the 30 major, cross and metal pairs only" if sym not in play.SYMS else "No 5-minute candles of this pair yet")
    return {"sym": sym, "tf": tf, "last": rows[sym]["last"], "h1": rows[sym]["60m"]["read"]["bias"], "h4": rows[sym]["4h"]["read"]["bias"], "key": rows[sym]["key"], "read": rows[sym][tf]["read"], "trades": [*map(_sized(rows, tf), rows[sym][tf]["trades"])]}
