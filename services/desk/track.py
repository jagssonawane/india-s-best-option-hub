"""What became of the trade alerts Option Hub sent, read from the stored candles."""
import time
from itertools import groupby

import numpy as np

import fx
import play
from lab import bars as B
from lab import playbook as P

OPENS = (9 * 60 + 15) * 60 - 19_800         # 09:15 IST, seconds after midnight UTC


def candles(kind, sym):
    """(start, open, high, low, close, spread in price) of the candles an ICT alert is followed on, or None."""
    d = fx.load(sym, "15m") if kind == "ict_fx" else B.load(sym, "1d")
    if d is None or not len(d):
        return None
    t = np.array([int(i.timestamp()) for i in d.index]) if kind == "ict_fx" else np.array([int(np.datetime64(i.date(), "s").astype(int)) + OPENS for i in d.index])
    sp = d["spread"].values * fx.point_of(sym) if kind == "ict_fx" else np.zeros(len(d))
    return t, *(d[k].values.astype(float) for k in ("open", "high", "low", "close")), sp


def follow_buy(x, since, stop, target):
    """Bought at the first open after the message, spread included: that price to the stop is 1R."""
    t, o, h, l, c, sp = x
    k = int(np.searchsorted(t, since))
    if k == len(t):
        return {"status": "waiting"}
    fill = o[k] + sp[k]
    risk = fill - stop
    if not stop < o[k] <= fill < target:
        return {"status": "missed"}
    end = lambda j, px, how: {"status": how, "fill": fill, "r": (px - fill) / risk, "exit": px, "endedAt": int(t[j])}
    for j in range(k, len(t)):
        if l[j] <= stop:                    # stop first when one candle holds both; a gap fills at the open
            return end(j, min(stop, o[j]), "stop")
        if h[j] >= target:
            return end(j, max(target, o[j]), "target")
    return {"status": "active", "fill": fill, "r": (c[-1] - fill) / risk}


HOW = {"target": "target", "stop": "stop", "time": "closed"}


def follow_idea(x, s):
    """The playbook's own rules for the idea that was sent: its entry order, half out at the first exit, its time limit."""
    ideas = [o for o in P.SETUPS[s["strat"]][0](x) if o and int(x["t"][o["at"]]) + 300 == s["at"]]
    if not ideas:
        return {"status": "unknown"}
    side = s["side"]
    f = P.follow(x, min(ideas, key=lambda o: abs(side * o["entry"] - s["entry"])))
    if f is None:
        return {"status": "cancelled"}
    if f["status"] == "PENDING":
        return {"status": "waiting"}
    if f["status"] == "OPEN":
        return {"status": "active", "fill": side * f["fill"], "r": f["R"]}
    return {"status": HOW[f["how"]], "fill": side * f["fill"], "r": f["R"], "exit": side * f["px"], "endedAt": int(x["t"][f["out"]])}


def results(signals):
    """id -> {status, fill, r, exit, endedAt}. Without candles the status is "unknown"."""
    out = {}
    by = lambda s: (s["kind"], s["sym"], s["side"])
    for (kind, sym, side), rows in groupby(sorted(signals, key=by), key=by):
        if kind == "playbook":
            x = P.build(play.candles(sym, recent=True), side) if sym in play.have() else None
            look = lambda s: follow_idea(x, s) if s["strat"] in P.SETUPS else {"status": "unknown"}
        else:
            x = candles(kind, sym)
            look = lambda s: follow_buy(x, s["ts"], s["stop"], s["target"])
        for s in rows:
            out[s["id"]] = {"fill": None, "r": None, "exit": None, "endedAt": None, **(look(s) if x is not None else {"status": "unknown"})}
    return {"at": int(time.time()), "results": out}
