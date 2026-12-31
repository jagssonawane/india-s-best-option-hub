"""Price action read from closed candles: liquidity, structure, dealing range and zones. The rules and where each number comes
from are in docs/SCORING.md. Every result has `at`, the candle whose close makes it known: nothing may use it earlier.
Zones and events are written once for both directions: d is 1 for buyers and -1 for sellers."""
from dataclasses import dataclass, field

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class Cfg:
    swing: int = 3                 # candles each side of a swing
    fvg_body: float = 1.0          # middle body against the larger neighbour's
    fvg_atr: float = 0.10          # least height of a gap
    bpr_bars: int = 30             # between the two gaps
    bpr_atr: float = 0.05
    ob_len: int = 6                # sideways candles before an order block's move
    ob_atr: float = 2.5            # their height
    move_atr: float = 1.5          # displacement
    move_bars: int = 3             # candles it may take
    prop_bars: int = 5             # propulsion: from the retest to the reaction
    prop_atr: float = 1.0
    away_bars: int = 10            # breakaway gap: candles it must stay untouched
    eq_atr: float = 0.10           # equal highs and lows
    eq_min: int = 5
    eq_max: int = 100
    eq_back: float = 1.0           # depth of the move between the two
    sweep_bars: int = 10           # beyond a level for longer is a break
    grab_wick: float = 0.50
    grab_body: float = 0.35
    cisd_bars: int = 10
    base_max: int = 6              # supply and demand: candles of the base
    base_atr: float = 1.5
    base_body: float = 0.5
    leg_bars: int = 4
    smt_bars: int = 3              # slack between the swings of two markets
    smt_atr: float = 0.10
    smt_corr: float = 0.6          # least correlation of the last 50 candles
    life: int = 200                # a zone nobody came back to


CFG = Cfg()


@dataclass
class Zone:
    kind: str
    dir: int
    lo: float
    hi: float
    i: int                         # candle the box starts at
    at: int
    info: dict = field(default_factory=dict)
    touched: int | None = None     # first candle back in it
    mid: int | None = None         # ... at its middle
    filled: int | None = None      # ... at its far edge
    dead: int | None = None        # first close beyond it


@dataclass
class Event:
    kind: str
    dir: int
    level: float
    at: int
    info: dict = field(default_factory=dict)


class Bars:
    """Candles as plain lists, which are quicker to walk than arrays. `day` is given for candles shorter than a session."""

    def __init__(self, df, day=None):
        self.o, self.h, self.l, self.c = (df[k].astype(float).tolist() for k in ("open", "high", "low", "close"))
        self.n = len(self.c)
        self.day = None if day is None else list(day)
        h, l, c = (np.array(x) for x in (self.h, self.l, self.c))
        pc = np.r_[self.o[:1], c[:-1]]
        self.atr = pd.Series(np.maximum(h, pc) - np.minimum(l, pc)).rolling(14, min_periods=1).mean().tolist()
        self.body = [abs(c - o) for o, c in zip(self.o, self.c)]

    def edge(self, d, a, b):
        """Candle from a to b with the lowest low (d 1) or the highest high (d -1); the first of equals."""
        x = self.l[a:b + 1] if d > 0 else self.h[a:b + 1]
        return a + x.index(min(x) if d > 0 else max(x))


def swings(b, k):
    """(side, candle, price, at): 1 is a high, -1 a low. Strict on the left only, so equal neighbours give one swing, not two."""
    out = []
    for i in range(k, b.n - k):
        if b.h[i] > max(b.h[i - k:i]) and b.h[i] >= max(b.h[i + 1:i + k + 1]):
            out.append((1, i, b.h[i], i + k))
        if b.l[i] < min(b.l[i - k:i]) and b.l[i] <= min(b.l[i + 1:i + k + 1]):
            out.append((-1, i, b.l[i], i + k))
    return out


def follow(b, z):
    """Fills in when price came back to the zone, and when a close ended it."""
    d, half = z.dir, (z.lo + z.hi) / 2
    near, far = (z.hi, z.lo) if d > 0 else (z.lo, z.hi)
    x = b.l if d > 0 else b.h
    for i in range(z.at + 1, b.n):
        if d * (x[i] - near) <= 0:
            if z.touched is None:
                z.touched = i
            if z.mid is None and d * (x[i] - half) <= 0:
                z.mid = i
            if z.filled is None and d * (x[i] - far) <= 0:
                z.filled = i
            if d * (b.c[i] - far) < 0:
                z.dead = i
                break
    return z


# ------------------------------------------------------------------ gaps
def fvgs(b, cfg=CFG):
    """Wicks of candles 1 and 3 do not meet, and candle 2 is a large one in that direction. The jump between two sessions is not a gap."""
    out = []
    for i in range(2, b.n):
        d = 1 if b.l[i] > b.h[i - 2] else -1 if b.h[i] < b.l[i - 2] else 0
        if not d or d * (b.c[i - 1] - b.o[i - 1]) <= 0 or b.body[i - 1] < cfg.fvg_body * max(b.body[i - 2], b.body[i]):
            continue
        if b.day and b.day[i] != b.day[i - 2]:
            continue
        lo, hi = (b.h[i - 2], b.l[i]) if d > 0 else (b.h[i], b.l[i - 2])
        if hi - lo >= cfg.fvg_atr * b.atr[i]:
            out.append(follow(b, Zone("FVG", d, lo, hi, i - 2, i)))
    return out


def flipped(b, zones, kind):
    """A zone that price closed through works from the other side. It does not turn a second time."""
    return [follow(b, Zone(kind, -z.dir, z.lo, z.hi, z.i, z.dead, {"was": z.at})) for z in zones if z.dead is not None]


def balanced(b, gaps, cfg=CFG):
    """Two opposite gaps that overlap; the later one gives the direction."""
    out = []
    for n, new in enumerate(gaps):
        for old in reversed(gaps[:n]):
            if new.at - old.at > cfg.bpr_bars:
                break
            if old.dir == new.dir or (old.dead is not None and old.dead < new.i):
                continue
            lo, hi = max(old.lo, new.lo), min(old.hi, new.hi)
            if hi - lo >= cfg.bpr_atr * b.atr[new.at]:
                out.append(follow(b, Zone("BPR", new.dir, lo, hi, old.i, new.at, {"gap": new.at})))
                break
    return out


def breakaway(b, gaps, helpers, cfg=CFG):
    """Gaps price has not come back to for `away_bars`, with a breaker, inversion or balanced range beside them. Not for entries."""
    out = []
    for g in gaps:
        due = g.at + cfg.away_bars
        if due < b.n and (g.touched is None or g.touched > due) and any(s.dir == g.dir and g.i <= s.at <= due and s.info.get("gap") != g.at for s in helpers):
            out.append(Zone("BAG", g.dir, g.lo, g.hi, g.i, due, {"gap": g.at}, touched=g.touched, dead=g.touched))
    return out


# ------------------------------------------------------------------ blocks
def order_blocks(b, cfg=CFG):
    """The last opposite candle of a sideways stretch that price left with force."""
    found, k = {}, cfg.ob_len
    for i in range(k, b.n):
        ref = b.atr[i - 1]
        hi, lo = max(b.h[i - k:i]), min(b.l[i - k:i])
        if hi - lo > cfg.ob_atr * ref:
            continue
        d = 1 if b.c[i] > hi else -1 if b.c[i] < lo else 0
        if not d:
            continue
        at = next((j for j in range(i, min(i + cfg.move_bars, b.n)) if d * (b.c[j] - b.c[i - 1]) >= cfg.move_atr * ref), None)
        src = next((j for j in range(i - 1, i - k - 1, -1) if d * (b.c[j] - b.o[j]) < 0), None)
        if at is not None and src is not None and ((d, src) not in found or at < found[d, src]):
            found[d, src] = at
    return [follow(b, Zone("OB", d, b.l[s], b.h[s], s, at)) for (d, s), at in sorted(found.items(), key=lambda x: x[1])]


def propulsion(b, blocks, cfg=CFG):
    """A quick, strong reaction from an order block that held its middle: the last candle of the way back becomes a block itself."""
    out = []
    for ob in blocks:
        d, j0 = ob.dir, ob.touched
        if j0 is None:
            continue
        for j in range(j0, min(j0 + cfg.prop_bars + 1, b.n)):
            if ob.mid is not None and j >= ob.mid and d * ((b.l if d > 0 else b.h)[j] - (ob.lo + ob.hi) / 2) < 0:
                break
            k = j - 1
            while k >= j0 and d * (b.c[k] - b.o[k]) >= 0:
                k -= 1
            last = k
            while k > ob.at and d * (b.c[k] - b.o[k]) < 0:
                k -= 1
            if k == last or d * (b.c[j] - b.o[j]) <= 0:
                continue
            top = max(b.h[k + 1:last + 1]) if d > 0 else min(b.l[k + 1:last + 1])
            low = min(b.l[j0:j + 1]) if d > 0 else max(b.h[j0:j + 1])
            if d * (b.c[j] - top) > 0 and d * (b.c[j] - low) >= cfg.prop_atr * b.atr[j - 1]:
                z = follow(b, Zone("PB", d, b.l[last], b.h[last], last, j, {"parent": ob.at}))
                if ob.dead is not None and (z.dead is None or ob.dead < z.dead):
                    z.dead = ob.dead                 # it does not outlive the block it came from
                out.append(z)
                break
    return out


def supply_demand(b, cfg=CFG):
    """A strong move in, a short stall, a strong move back out: the stall is the zone."""
    found, m = [], cfg.leg_bars
    for e in range(m, b.n - 1):                      # last candle of the stall
        for n in range(cfg.base_max, 0, -1):         # the longest that fits
            s = e - n + 1
            if s < m:
                continue
            ref = b.atr[s - 1]
            hi, lo, leg = max(b.h[s:e + 1]), min(b.l[s:e + 1]), b.c[s - 1] - b.o[s - m]
            if hi - lo > cfg.base_atr * ref or abs(leg) < cfg.move_atr * ref or max(b.body[s:e + 1]) > cfg.base_body * ref:
                continue
            d = 1 if leg < 0 else -1
            edge = hi if d > 0 else lo
            at = next((j for j in range(e + 1, min(e + 1 + cfg.move_bars, b.n)) if d * (b.c[j] - edge) >= cfg.move_atr * ref), None)
            if at is not None and d * (b.c[e + 1] - edge) > 0:
                found.append((at, s, e, d, lo, hi))
            break
    out, used = [], set()
    for at, s, e, d, lo, hi in sorted(found):
        if not used & set(range(s, e + 1)):
            used |= set(range(s, e + 1))
            out.append(follow(b, Zone("SD", d, lo, hi, s, at)))
    return out


# ------------------------------------------------------------------ structure
def structure(b, sw):
    """Closes beyond the last swing. With the trend: BOS. Against it: CHOCH, or CHOCH+ when the old trend had already failed to
    make a new extreme. The first break only sets the trend (INIT). `leg` is the candle where the breaking move began."""
    out, trend, j = [], 0, 0
    seen, broken = {1: [], -1: []}, {1: -1, -1: -1}
    sw = sorted(sw, key=lambda s: s[3])
    for i in range(b.n):
        while j < len(sw) and sw[j][3] <= i:
            seen[sw[j][0]].append(sw[j])
            j += 1
        for d in (1, -1):
            ref = seen[d][-1] if seen[d] else None
            if ref is None or ref[1] == broken[d] or d * (b.c[i] - ref[2]) <= 0:
                continue
            broken[d] = ref[1]
            leg = b.edge(d, ref[1] + 1, i)
            start = b.l[leg] if d > 0 else b.h[leg]
            prior = next((s for s in reversed(seen[-d]) if s[1] < ref[1]), None)
            held = prior is not None and d * (start - prior[2]) > 0
            kind = "INIT" if trend == 0 else "BOS" if trend == d else "CHOCH+" if held else "CHOCH"
            out.append(Event(kind, d, ref[2], i, {"from": ref[1], "leg": leg, "start": start, "held": held}))
            trend = d
    return out


def dealing_range(b, events, i=None):
    """(low, high, first candle, direction) of the running move, or None once a close has passed its start."""
    i = b.n - 1 if i is None else i
    ev = next((e for e in reversed(events) if e.at <= i), None)
    if ev is None:
        return None
    s = ev.info["leg"]
    if any(ev.dir * (c - ev.info["start"]) < 0 for c in b.c[ev.at:i + 1]):
        return None
    lo, hi = min(b.l[s:i + 1]), max(b.h[s:i + 1])
    lo, hi = (ev.info["start"], hi) if ev.dir > 0 else (lo, ev.info["start"])
    return (lo, hi, s, ev.dir) if hi > lo else None


# ------------------------------------------------------------------ liquidity
def equal_levels(b, sw, cfg=CFG):
    """Two swings at one price with a real move between them: stops rest just beyond."""
    out = []
    for d in (1, -1):
        px, back = (b.h, b.l) if d > 0 else (b.l, b.h)
        pts = [s for s in sw if s[0] == d]
        for n, (_, i2, p2, at) in enumerate(pts):
            for _, i1, p1, _ in reversed(pts[:n]):
                if i2 - i1 > cfg.eq_max:
                    break
                if i2 - i1 < cfg.eq_min or not 0 <= d * (p1 - p2) <= cfg.eq_atr * b.atr[i2]:
                    continue
                if any(d * (x - p1) > 0 for x in px[i1 + 1:i2]) or max(d * (p2 - x) for x in back[i1 + 1:i2]) < cfg.eq_back * b.atr[i2]:
                    continue
                out.append({"side": d, "price": p1, "i": i1, "at": at, "src": "EQH" if d > 0 else "EQL", "second": i2})
                break
    return out


def period_levels(b, key, name):
    """High and low of each finished day, week or month; `key` names the period of every candle."""
    out, start = [], 0
    for i in range(1, b.n):
        if key[i] != key[start]:
            hi, lo = b.edge(-1, start, i - 1), b.edge(1, start, i - 1)
            out += [{"side": 1, "price": b.h[hi], "i": hi, "at": i - 1, "src": f"P{name}H"}, {"side": -1, "price": b.l[lo], "i": lo, "at": i - 1, "src": f"P{name}L"}]
            start = i
    return out[2:]                                   # the first period may have begun before these candles


RANK = {"PM": 0, "PW": 1, "PD": 2, "EQ": 3, "sw": 4}


def merged(b, levels, cfg=CFG):
    """Levels of one side that stand together while neither is taken are one, with the name that counts most."""
    out = []
    for v in sorted(levels, key=lambda v: (v["at"], RANK[v["src"][:2]])):
        near = next((o for o in reversed(out[-40:]) if o["side"] == v["side"] and abs(o["price"] - v["price"]) <= cfg.eq_atr * b.atr[v["at"]] and v["at"] - o["at"] <= cfg.eq_max
                     and (o["taken"] is None or o["taken"] > v["at"])), None)
        if near:
            if RANK[v["src"][:2]] < RANK[near["src"][:2]]:
                near["src"] = v["src"]
            continue
        x, d = b.h if v["side"] > 0 else b.l, v["side"]
        out.append({**v, "taken": next((k for k in range(v["at"] + 1, b.n) if d * (x[k] - v["price"]) > 0), None)})
    return out


def raids(b, levels, cfg=CFG):
    """What became of the first run through each level: GRAB (one candle, long wick), SWEEP (closed back within `sweep_bars`) or BREAK.
    `dir` is where price should go afterwards. A level still beyond without an answer is left out: it is pending."""
    out = []
    for v in levels:
        d, p, i = v["side"], v["price"], v["taken"]
        if i is None:
            continue
        last = i + cfg.sweep_bars
        j = next((k for k in range(i, min(last + 1, b.n)) if d * (b.c[k] - p) < 0), None)
        info = {"src": v["src"], "from": v["i"], "first": i}
        if j is None:
            if last < b.n:
                out.append(Event("BREAK", d, p, last, info))
            continue
        ext = max(b.h[i:j + 1]) if d > 0 else min(b.l[i:j + 1])
        rng = b.h[i] - b.l[i]
        wick = b.h[i] - max(b.o[i], b.c[i]) if d > 0 else min(b.o[i], b.c[i]) - b.l[i]
        grab = i == j and d * (b.o[i] - p) <= 0 and wick >= cfg.grab_wick * rng and b.body[i] <= cfg.grab_body * rng
        out.append(Event("GRAB" if grab else "SWEEP", -d, p, j, {**info, "extreme": ext}))
    return sorted(out, key=lambda e: e.at)


def cisd(b, runs, cfg=CFG):
    """After stops were run, a close back through the open of the candles that ran them."""
    out = []
    for r in runs:
        if r.kind == "BREAK":
            continue
        d, end = r.dir, r.info["extreme"]
        against = lambda k: d * (b.c[k] - b.o[k]) < 0
        k = b.edge(d, r.info["first"], r.at)
        k -= not against(k)
        if k < 0 or not against(k):
            continue
        while k > 0 and against(k - 1):
            k -= 1
        for j in range(r.at, min(r.at + cfg.cisd_bars + 1, b.n)):
            if d * (b.c[j] - end) < 0:
                break
            if d * (b.c[j] - b.o[k]) > 0:
                out.append(Event("CISD", d, b.o[k], j, {"from": k, "raid": r.at, "extreme": end, "src": r.info["src"]}))
                break
    return out


def smt(a, b, cfg=CFG):
    """Two markets that move together disagree at a swing: only one makes a new high or low. Both need the same candles."""
    if a.n != b.n:
        raise ValueError("The candles of the two markets do not match")
    ra, rb = np.diff(np.log(np.abs(a.c))), np.diff(np.log(np.abs(b.c)))
    out, sa, sb = [], swings(a, cfg.swing), swings(b, cfg.swing)
    for d in (1, -1):                                # 1: lows
        pa, pb = [s for s in sa if s[0] == -d], [s for s in sb if s[0] == -d]
        near = lambda s: min((q for q in pb if abs(q[1] - s[1]) <= cfg.smt_bars), key=lambda q: abs(q[1] - s[1]), default=None)
        for s1, s2 in zip(pa, pa[1:]):
            q1, q2 = near(s1), near(s2)
            if q1 is None or q2 is None or q1[1] == q2[1]:
                continue
            ma, mb, at = d * (s2[2] - s1[2]), d * (q2[2] - q1[2]), max(s2[3], q2[3])
            ea, eb = cfg.smt_atr * a.atr[s2[1]], cfg.smt_atr * b.atr[q2[1]]
            if not (ma <= -ea and mb >= eb or ma >= ea and mb <= -eb) or at < 50:
                continue
            x, y = ra[at - 50:at], rb[at - 50:at]
            if x.std() and y.std() and np.corrcoef(x, y)[0, 1] >= cfg.smt_corr:
                out.append(Event("SMT", d, s2[2], at, {"from": s1[1], "start": s1[2], "to": s2[1], "own": ma < 0}))
    return sorted(out, key=lambda e: e.at)


# ------------------------------------------------------------------ all of it
def scan(df, day=None, periods=None, cfg=CFG):
    """`day`: the session of each candle when a session has several. `periods`: {"D": keys, "W": keys} for the highs and lows before."""
    b = Bars(df, day)
    sw = swings(b, cfg.swing)
    gaps, blocks = fvgs(b, cfg), order_blocks(b, cfg)
    inv, brk, bpr = flipped(b, gaps, "IFVG"), flipped(b, blocks, "BB"), balanced(b, gaps, cfg)
    levels = [{"side": s, "price": p, "i": i, "at": at, "src": "swing"} for s, i, p, at in sw] + equal_levels(b, sw, cfg)
    for name, key in (periods or {}).items():
        levels += period_levels(b, key, name)
    levels = merged(b, levels, cfg)
    runs, events = raids(b, levels, cfg), structure(b, sw)
    return {"bars": b, "swings": sw, "events": events, "levels": levels, "raids": runs, "cisd": cisd(b, runs, cfg), "range": dealing_range(b, events),
            "zones": gaps + inv + bpr + breakaway(b, gaps, inv + brk + bpr, cfg) + blocks + brk + propulsion(b, blocks, cfg) + supply_demand(b, cfg)}
