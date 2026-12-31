"""The eight setups of the "ICT and SMC strategy playbook" for forex, two setups of our own and four from published "Entry models" cards, on closed 5-minute candles. The 15-minute, 1-hour,
4-hour and daily candles are built from them. One rule set serves the backtest and the live scan. Rules are written for
buying; for selling the chart is turned upside down. Where the playbook leaves a number open, it is a constant below."""
import numpy as np
import pandas as pd

BODY_ATR, GAP_ATR, STOP_ATR = 1.0, 0.1, 0.1     # displacement candle, smallest fair value gap, stop buffer (the spread comes on top)
MIN_R = 2.0             # the last exit must be this many times the risk away
WAIT = 120              # minutes to wait for the confirmation after a sweep or a touch, and then for the entry
HOLD = 5 * 1440         # minutes after which an open trade is closed
RANGE_BARS = 48         # 1-hour candles without a break of structure that make a range
MIDDLE = 0.05           # this close to the middle of the 1-hour swing range is no trade
EQUAL_ATR = 0.1         # two 15-minute lows this close together are equal lows
FRESH = 5 * 1440        # minutes a 15-minute zone stays of use
MAX_COST = 0.5          # spread as a share of the risk
SCALP = (50, 100)       # pips: the first exit and the furthest last exit of the intraday setup
SCALP_HOLD = 240        # minutes, its longest trade
SCALP_R = 1.5           # its last exit must be this many times the risk away
SCALP_COST = 0.2        # its spread as a share of the risk
FIB = (0.618, 0.79)     # the pullback of the 1-hour swing in which a key level gives an entry
PULLBACK = (0.62, 0.79)  # the part of the move after a sweep that price gives back before the entry
KEY_COST = 0.1          # spread as a share of the risk of that entry: with more, tests lost clearly
KEY_LIFE = {"h1": 5 * 1440, "h4": 20 * 1440, "d1": 365 * 1440}     # minutes a level of that candle length stays of use
WINDOWS = {"London": (120, 300), "New York AM": (420, 600), "Silver Bullet AM": (600, 660), "Silver Bullet PM": (840, 900)}     # New York minutes
BULLETS = {"Silver Bullet London": (180, 240), "Silver Bullet AM": (600, 660), "Silver Bullet PM": (840, 900)}


def _shift(a, k=1, fill=np.nan):
    return np.r_[np.full(k, fill), a[:-k]]


def _candles(x, size):
    """Candles of `size` minutes on the broker's clock, and for each 5-minute candle how many of them have closed with it."""
    key = x["wall"] // size
    first = np.nonzero(np.r_[True, key[1:] != key[:-1]])[0]
    last = np.r_[first[1:], len(key)] - 1
    g = np.cumsum(np.r_[True, key[1:] != key[:-1]]) - 1
    return {"o": x["o"][first], "h": np.maximum.reduceat(x["h"], first), "l": np.minimum.reduceat(x["l"], first), "c": x["c"][last],
            "first": first, "last": last, "done": g + ((x["wall"] + 5) % size == 0)}


def _structure(k):
    """After each candle: trend, whether the last break went with it (BOS) or against it (CHoCH), the low and high of the swing
    range, candles since the break and the candle whose high or low it broke. A swing needs one lower high or higher low on each
    side; only closes break it, so a wick through a swing neither breaks it nor takes its place until price turns again."""
    h, l, c = k["h"], k["l"], k["c"]
    n = len(c)
    out = {a: np.full(n, v) for a, v in (("trend", 0), ("bos", False), ("lo", np.nan), ("hi", np.nan), ("ago", 0), ("of", -1))}
    t, bos, brk, of = 0, False, 0, -1
    hi = lo = 0                                  # candles that hold the range's high and low
    top = floor = None                           # the high and low from which price has turned: a close past them is a BOS
    breaks = []                                  # (candle, broken high's candle, low's candle) of each break upwards with the trend
    for j in range(1, n):
        if j - 1 > hi and l[j - 1] < l[j - 2] and l[j - 1] <= l[j]:
            top = hi
        if j - 1 > lo and h[j - 1] > h[j - 2] and h[j - 1] >= h[j]:
            floor = lo
        was = brk
        if t >= 0 and top is not None and c[j] > h[top]:
            low = top + int(np.argmin(l[top:j + 1]))
            breaks.append((j, top, low))
            t, bos, brk, of, lo, hi = 1, True, j, top, low, top + int(np.argmax(h[top:j + 1]))
        elif t <= 0 and floor is not None and c[j] < l[floor]:
            t, bos, brk, of, hi, lo = -1, True, j, floor, floor + int(np.argmax(h[floor:j + 1])), floor + int(np.argmin(l[floor:j + 1]))
        elif t == 1 and c[j] < l[lo]:
            t, bos, brk, of, lo = -1, False, j, lo, j
        elif t == -1 and c[j] > h[hi]:
            t, bos, brk, of, hi = 1, False, j, hi, j
        if brk != was:
            top = floor = None
        if h[j] > h[hi] and t >= 0:
            hi = j
        if l[j] < l[lo] and t <= 0:
            lo = j
        for a, v in (("trend", t), ("bos", bos), ("lo", l[lo]), ("hi", h[hi]), ("ago", j - brk), ("of", of)):
            out[a][j] = v
    out["breaks"] = breaks
    return out


def _swing_highs(h):
    """Candles that top both neighbours; each is known one candle later."""
    return np.nonzero((h[1:-1] > h[:-2]) & (h[1:-1] >= h[2:]))[0] + 1


def build(d, side=1, full=True, levels=True):
    """`d`: closed 5-minute candles (open, high, low, close, spread in price), indexed by time with the broker's time zone.
    `full` asks for the whole checklist; without it only the 1-hour trend must agree, and the half of its swing is not looked at.
    `levels`: also find the sweeps of resting lows, which only the playbook's setups need."""
    o, h, l, c = (d[k].values.astype(float) for k in ("open", "high", "low", "close"))
    if side < 0:
        o, h, l, c = -o, -l, -h, -c
    ny = d.index.tz_convert("America/New_York")
    x = {"side": side, "full": full, "o": o, "h": h, "l": l, "c": c, "n": len(c), "sp": d["spread"].values.astype(float), "t": d.index.as_unit("s").asi8,
         "wall": d.index.tz_localize(None).as_unit("s").asi8 // 60, "ny": (ny.hour * 60 + ny.minute).values, "date": ny.tz_localize(None).normalize().as_unit("s").asi8 // 86400}
    tr = np.maximum(h - l, np.maximum(abs(h - _shift(c, 1, c[0])), abs(l - _shift(c, 1, c[0]))))
    x["atr"] = pd.Series(tr).ewm(alpha=1 / 14, adjust=False).mean().values
    x["up_gap"] = (l - _shift(h, 2) >= GAP_ATR * x["atr"]) & (_shift(c - o) >= BODY_ATR * _shift(x["atr"]))
    x["sh"] = _swing_highs(h)
    for name, size in (("m15", 15), ("h1", 60), ("h4", 240), ("d1", 1440)):
        k = _candles(x, size)
        k["s"] = _structure(k)
        x[name] = k
    at = lambda k, a: np.where(x[k]["done"] > 0, x[k]["s"][a][np.maximum(x[k]["done"] - 1, 0)], 0)
    x["lo1"], x["hi1"] = at("h1", "lo"), at("h1", "hi")
    d1, h4, h1 = at("d1", "trend"), at("h4", "trend"), at("h1", "trend")
    with np.errstate(invalid="ignore"):
        x["range"] = at("h1", "ago") >= RANGE_BARS
        x["up"] = (h1 == 1) & at("h1", "bos").astype(bool) & ~x["range"]
        if full:
            x["up"] &= (d1 == 1) & (h4 == 1) & at("h4", "bos").astype(bool)
        # Candle range theory: in a range, or with the daily trend unless the 1-hour chart has just turned against the 4-hour one.
        x["crt"] = x["range"] | (((d1 == 1) & (h1 == h4)) if full else h1 == 1)
    x["pip"], x["scalp"] = d.attrs.get("pip"), (h1 == 1) & (h4 == 1) if full else h1 == 1
    x["forming"] = []
    if levels:
        _levels(x)
    return x


def _levels(x):
    """Sweeps: a candle whose low goes under a resting low for the first time and closes back above it."""
    h, l, c, t = x["h"], x["l"], x["c"], x["t"]
    marks = []                                   # name, price, first candle from which it counts, minutes it lasts
    k = x["d1"]
    marks += [("previous day's low", k["l"][j], k["first"][j + 1], 1440) for j in range(len(k["l"]) - 1)]
    x["asia"] = {}
    for name, a, b, lasts in (("Asian low", 1200, 1440, 1020), ("London low", 120, 300, 720)):
        for i, j in _runs((x["ny"] >= a) & (x["ny"] < b)):
            if name == "Asian low":
                x["asia"][x["date"][i]] = (i, j, l[i:j + 1].min(), h[i:j + 1].max())
            if j + 1 < x["n"]:
                marks.append((name, l[i:j + 1].min(), j + 1, lasts))
    k = x["m15"]
    atr15 = pd.Series(k["h"] - k["l"]).ewm(alpha=1 / 14, adjust=False).mean().values
    lows = _swing_highs(-k["l"])
    later = lambda cand: k["last"][cand] + 1     # the candle after which a swing is known
    for a, b in zip(lows[:-1], lows[1:]):
        if abs(k["l"][a] - k["l"][b]) <= EQUAL_ATR * atr15[b]:
            marks.append(("equal lows", min(k["l"][a], k["l"][b]), later(b + 1), 1440))
    wide = [("15M low", k["l"][a], later(a + 1), 1440) for a in lows]
    q = x["h1"]
    wide += [("1H low", q["l"][a], q["last"][a + 1] + 1, 2880) for a in _swing_highs(-q["l"])]

    def swept(rows):
        found = {}
        for name, price, i, lasts in rows:
            if i >= x["n"]:
                continue
            end = _until(x, i, lasts)
            under = np.nonzero(l[i:end + 1] < price)[0]
            if len(under) and c[i + under[0]] > price:
                j = i + int(under[0])
                if j not in found or price < found[j][1]:
                    found[j] = (name, price)
        return sorted((j, *v) for j, v in found.items())
    x["sweeps"] = swept(marks)
    x["sweeps_wide"] = swept(marks + wide)


def _runs(mask):
    e = np.diff(np.r_[0, mask.astype(int), 0])
    return list(zip(np.nonzero(e == 1)[0], np.nonzero(e == -1)[0] - 1))


def _until(x, i, minutes):
    """The last candle that opens within `minutes` of candle i's close."""
    return min(int(np.searchsorted(x["t"], x["t"][i] + 300 + minutes * 60, "left")) - 1, x["n"] - 1)


def _window(x, i, table):
    return next((name for name, (a, b) in table.items() if a <= x["ny"][i] < b), None)


def _last_high(x, i):
    """The last 5-minute swing high known when candle i closes."""
    j = int(np.searchsorted(x["sh"], i, "left")) - 1
    return x["h"][x["sh"][j]] if j >= 0 else np.inf


def _wait(x, i, minutes, what, stop):
    """Note an unfinished pattern when the candles end before its time is up."""
    if x["t"][-1] < x["t"][i] + minutes * 60:
        x["forming"].append({"i": int(i), "ends": int(x["t"][i] + 300 + minutes * 60), "what": what, "stop": float(stop)})


def _shifted(x, i, wick, minutes, what, note=True):
    """After a low at candle i: a strong push that leaves a gap, and a close above the last lower high. (candle, gap low, gap high, wick) or None."""
    goal, broke, gap = _last_high(x, i), False, None
    h, l, c = x["h"], x["l"], x["c"]
    for k in range(i + 1, _until(x, i, minutes) + 1):
        if c[k] < wick:
            return None
        wick = min(wick, l[k])
        broke = broke or c[k] > goal
        if gap and l[k] <= sum(gap) / 2:
            gap = None                           # price is back in it already
        if x["up_gap"][k] and k - 2 >= i:
            gap = (h[k - 2], l[k])
        if broke and gap:
            return k, *gap, wick
    if note:
        _wait(x, i, minutes, what, wick)
    return None


def _order(x, i, entry, wick, tp1, tp2, why, session, limit=True, dead=None, lost=None, wait=WAIT, close_at=None, even=False, half=False, gap=None, min_r=MIN_R, level=None):
    """One trade idea at the close of candle i, or None when the lists forbid it. `dead`: a close under it cancels the waiting
    order; `lost`: a trade under it does. tp1 None is 1R. `gap`: the fair value gap it enters on, `level`: or the support, for the picture."""
    stop = wick - x["sp"][i] - STOP_ATR * x["atr"][i]
    r = entry - stop
    tp1 = entry + r if tp1 is None else tp1
    lo, hi = x["lo1"][i], x["hi1"][i]
    if not (r > 0 and entry < tp1 and np.isfinite(tp2) and tp2 - entry >= min_r * r and x["sp"][i] <= MAX_COST * r):
        return None
    if x["full"] and not half and not (hi > lo and (entry - lo) / (hi - lo) < 0.5 - MIDDLE):         # buy in the lower half of the 1-hour swing
        return None
    return {"at": int(i), "entry": float(entry), "stop": float(stop), "tp1": float(tp1), "tp2": float(max(tp1, tp2)), "limit": limit, "dead": dead, "lost": lost,
            "ends": int(x["t"][i]) + 300 + wait * 60, "close_at": close_at, "even": even, "why": why, "session": (int(x["date"][i]), session), "gap": gap, "level": level}


def ict_2022(x):
    out = []
    for i, name, _ in x["sweeps"]:
        w = _window(x, i, WINDOWS)
        if not (w and x["up"][i]):
            continue
        got = _shifted(x, i, x["l"][i], WAIT, f"{name} swept, waiting for the push and the structure shift")
        if got:
            k, a, b, wick = got
            out.append(_order(x, k, (a + b) / 2, wick, None, x["hi1"][k], f"{name} swept, structure shift, gap", w, dead=wick, gap=(a, b)))
    return out


def silver_bullet(x):
    out = []
    for i, name, _ in x["sweeps"]:
        w = _window(x, i, BULLETS)
        if not (w and x["up"][i]):
            continue
        left = BULLETS[w][1] - x["ny"][i] - 5    # minutes of the hour after this candle
        got = _shifted(x, i, x["l"][i], left, f"{name} swept inside the hour, waiting for a gap")
        if got:
            k, a, b, wick = got
            left = BULLETS[w][1] - x["ny"][k] - 5
            out.append(left > 0 and _order(x, k, (a + b) / 2, wick, None, x["hi1"][k], f"{name} swept and a gap left inside {w}", w, dead=wick, gap=(a, b), wait=left, close_at=int(x["t"][k]) + 300 + (left + 60) * 60))
    return out


def _legs(x):
    """15-minute breaks of structure upwards: (candle that ends it, start candle of the leg, end candle of the leg)."""
    k = x["m15"]
    return [(k["last"][j], low, j) for j, _, low in k["s"]["breaks"]]


def order_block(x):
    k, h, l, c, out = x["m15"], x["h"], x["l"], x["c"], []
    under = np.nonzero((x["wall"] + 5) % 15 == 0)[0]
    for i, low, _ in _legs(x):
        ob = next((b for b in range(low, max(low - 4, -1), -1) if k["c"][b] < k["o"][b]), None)
        if ob is None:
            continue
        top, bottom = k["h"][ob], k["l"][ob:low + 1].min()
        end = _until(x, i, FRESH)
        touch = np.nonzero(l[i + 1:end + 1] <= top)[0]
        if not len(touch):
            continue
        j = i + 1 + int(touch[0])
        if not x["up"][j]:
            continue
        goal, stop_at = _last_high(x, j), _until(x, j, WAIT)
        for q in range(j, stop_at + 1):
            if c[q] < bottom and (x["wall"][q] + 5) % 15 == 0:
                break
            if q > j and c[q] > goal:
                w = _window(x, q, WINDOWS)
                out.append(w and x["up"][q] and _order(x, q, c[q], bottom, None, x["hi1"][q], "15M order block touched, 5M change of character", w, limit=False))
                break
        else:
            _wait(x, j, WAIT, "15M order block touched, waiting for a 5M change of character", bottom)
    return out


def ote(x):
    k, h, l, c, out = x["m15"], x["h"], x["l"], x["c"], []
    for i, low, _ in _legs(x):
        start, floor = k["first"][low], k["l"][low]
        end = _until(x, i, FRESH)
        if i + 1 > end or not x["up_gap"][start:i + 1].any():
            continue
        top = np.maximum.accumulate(h[start:end + 1])[i + 1 - start:]
        band = np.nonzero(l[i + 1:end + 1] <= top - 0.62 * (top - floor))[0]
        if not len(band):
            continue
        j = i + 1 + int(band[0])
        high = h[start:j + 1].max()
        if not x["up"][j]:
            continue
        goal = _last_high(x, j)
        for q in range(j, _until(x, j, WAIT) + 1):
            if l[q] < floor:
                break
            if q > j and (c[q] > goal or x["up_gap"][q] and q - 2 >= j):
                w = _window(x, q, WINDOWS)
                leg = high - floor
                out.append(w and x["up"][q] and _order(x, q, high - 0.705 * leg, floor, high, high + 0.27 * leg, "62 to 79% pullback of a 15M break, price turning", w, lost=floor))
                break
        else:
            _wait(x, j, WAIT, "In the 62 to 79% pullback, waiting for a 5M turn", floor)
    return out


def judas(x):
    h, l, c, out, sizes = x["h"], x["l"], x["c"], [], []
    for day, (i0, i1, low, high) in sorted(x["asia"].items()):
        size, usual = high - low, np.mean(sizes[-20:]) if len(sizes) >= 5 else np.inf
        sizes.append(size)
        if size > usual:                         # not a tight Asian range
            continue
        lon = np.nonzero((x["ny"][i1 + 1:i1 + 100] >= 120) & (x["ny"][i1 + 1:i1 + 100] < 300))[0] + i1 + 1
        if not len(lon):
            continue
        broke, closes, wick = None, 0, np.inf
        for q in range(lon[0], lon[-1] + 1):
            wick = min(wick, l[q])
            if broke is None and l[q] < low:
                broke = q
            if broke is None:
                continue
            if c[q] > low:
                left = 300 - x["ny"][q] - 5
                got = x["up"][q] and left > 0 and _shifted(x, q, wick, left, "False break under the Asian range, waiting for the structure shift and a gap")
                if got:
                    k, a, b, w = got
                    mid = (low + high) / 2
                    out.append((a + b) / 2 < mid and _order(x, k, (a + b) / 2, w, mid, high, "False break under the Asian range, structure shift, gap", "London", dead=w, gap=(a, b)))
                break
            closes += (x["wall"][q] + 5) % 15 == 0
            if closes >= 2:                      # 15-minute candles keep closing under it: a real break
                break
    return out


def crt(x):
    k, l, c, out = x["h4"], x["l"], x["c"], []
    lows = _swing_highs(-k["l"])
    for j in range(1, len(k["c"])):
        a, i = k["first"][j - 1], k["last"][j]
        if x["ny"][a] not in (60, 300) or x["wall"][i] % 240 != 235 or x["wall"][i] - x["wall"][a] > 480:
            continue
        L1, H1, L2 = k["l"][j - 1], k["h"][j - 1], k["l"][j]
        if not (L2 < L1 < k["c"][j] and k["h"][j] <= H1 and x["crt"][i]):
            continue
        if x["range"][i]:
            fits = L2 < (x["lo1"][i] + x["hi1"][i]) / 2
        else:
            day = x["d1"]["done"][a] - 1
            old = [k["l"][b] for b in lows[(lows < j - 2) & (lows > j - 32)]] + ([x["d1"]["l"][day]] if day >= 0 else [])
            gaps = [(k["h"][b - 2], k["l"][b]) for b in range(max(2, j - 30), j - 1) if k["l"][b] > k["h"][b - 2]]
            fits = any(L2 <= v <= L1 for v in old) or any(g0 <= L2 <= g1 for g0, g1 in gaps)
        if not fits:
            continue
        f = k["first"][j]
        s = f + int(np.argmin(l[f:i + 1]))
        got = _shifted(x, s, L2, (x["wall"][i] - x["wall"][s]) + 240, "4H candle swept the one before it, waiting for a gap")
        if not got:
            continue
        q, g0, g1, wick = got
        entry = (g0 + g1) / 2
        q2 = max(q, i)
        if q2 > q and l[q + 1:q2 + 1].min() <= entry:
            continue
        out.append(_order(x, q2, entry, wick, (L1 + H1) / 2, H1, "4H candle swept the low of the one before it and closed back inside", "4H candle", lost=wick, half=True, gap=(g0, g1)))
    return out


def _breaker(x, i, name, ok, half=False, at=""):
    """After a sweep at candle i: a breaker with a gap in it, price dips into both and closes above. `ok(q)`: may be entered at candle q."""
    k, h, l, c = x["m15"], x["h"], x["l"], x["c"]
    s = k["done"][i] - 1                         # last closed 15-minute candle
    if "highs" not in k:
        k["highs"] = _swing_highs(k["h"])
    e = k["highs"][k["highs"] < s]
    ob = next((b for b in range(e[-1], max(e[-1] - 4, -1), -1) if k["c"][b] > k["o"][b]), None) if len(e) else None
    if ob is None:
        return None
    lo, hi, wick, zone, broke = k["l"][ob], k["h"][ob], l[i], None, None
    for q in range(i + 1, _until(x, i, 2 * WAIT) + 1):
        if c[q] < wick:
            return None
        wick = min(wick, l[q])
        if zone and broke is not None and q > broke:
            if c[q] < lo:
                return None
            if l[q] <= zone[1] and c[q] > zone[1]:
                w = _window(x, q, WINDOWS)
                return w and ok(q) and _order(x, q, c[q], min(lo, zone[2]), None, x["hi1"][q], f"{name} swept{at}, breaker and gap overlap", w, limit=False, half=half, gap=zone[:2])
        if x["up_gap"][q] and q - 2 >= i and min(l[q], hi) > max(h[q - 2], lo):
            zone = (max(h[q - 2], lo), min(l[q], hi), h[q - 2])
        if broke is None and (x["wall"][q] + 5) % 15 == 0 and c[q] > hi:
            broke = q
    _wait(x, i, 2 * WAIT, f"{name} swept{at}, waiting for a breaker with a gap in it", wick)
    return None


def unicorn(x):
    return [_breaker(x, i, name, lambda q: x["up"][q]) for i, name, _ in x["sweeps_wide"] if x["up"][i]]


def _inverted(x, i, name, ok, half=False, at=""):
    """After a sweep at candle i: a close through the one gap the fall had left, then a purchase when price comes back to it."""
    h, l, c = x["h"], x["l"], x["c"]
    if i < 24:
        return None
    if "down_gap" not in x:
        x["down_gap"] = _shift(l, 2) - h >= GAP_ATR * x["atr"]
    top = i - 24 + int(np.argmax(h[i - 24:i + 1]))
    gaps = [b for b in range(top + 2, i + 1) if x["down_gap"][b] and not (c[b:i + 1] > l[b - 2]).any()]
    if len(gaps) != 1:                           # one clean gap; several weaken it
        return None
    g0, g1, wick = h[gaps[0]], l[gaps[0] - 2], l[i]
    for q in range(i + 1, _until(x, i, WAIT) + 1):
        if c[q] < wick:
            return None
        wick = min(wick, l[q])
        if c[q] > g1:
            w = _window(x, q, WINDOWS)
            near = [h[b] for b in x["sh"][(x["sh"] < q) & (x["sh"] >= q - 48)] if h[b] > max(g1, h[q])]
            return w and ok(q) and _order(x, q, g1, wick, min(near) if near else None, x["hi1"][q], f"{name} swept{at}, close through the gap of the fall", w, dead=g0, even=True, half=half, gap=(g0, g1))
    _wait(x, i, WAIT, f"{name} swept{at}, waiting for a close through the gap above", wick)
    return None


def inversion(x):
    return [_inverted(x, i, name, lambda q: x["up"][q]) for i, name, _ in x["sweeps_wide"] if x["up"][i]]


def fvg_intraday(x):
    """Ours, not the playbook's. Only for pairs that move enough: over the trade's four hours the 5-minute range must leave room for 50 pips."""
    pip, l, c, o, out = x["pip"], x["l"], x["c"], x["o"], []
    if not pip:
        return out
    near, far = SCALP[0] * pip, SCALP[1] * pip
    room = x["atr"] * np.sqrt(SCALP_HOLD / 5) >= near
    for i in np.nonzero(x["up_gap"] & x["scalp"])[0]:
        a, b, wick = x["h"][i - 2], l[i], l[i - 2:i + 1].min()
        for q in range(i + 1, _until(x, i, WAIT) + 1):
            wick = min(wick, l[q])
            if c[q] < a:
                break
            if l[q] <= b and c[q] > b and c[q] > o[q]:
                w, goal = _window(x, q, WINDOWS), min(c[q] + far, x["hi1"][q])
                got = w and room[q] and x["scalp"][q] and goal - c[q] >= near and _order(
                    x, q, c[q], wick, c[q] + near, goal, "Gap of a strong 5M push touched and held, 1H and 4H trend agree" if x["full"] else "Gap of a strong 5M push touched and held, 1H trend agrees",
                    w, limit=False, close_at=int(x["t"][q]) + 300 + SCALP_HOLD * 60, even=True, half=True, gap=(a, b), min_r=SCALP_R)
                if got and x["sp"][q] <= SCALP_COST * (got["entry"] - got["stop"]):
                    out.append(got)
                break
        else:
            if room[i]:
                _wait(x, i, WAIT, "Gap of a strong 5M push, waiting for price to touch it and turn", wick)
    return out


def zones(x, k):
    """Order blocks and fair value gaps for buying: (kind, bottom, top, their first candle, the candle whose close completes them)."""
    h, l, c, o = k["h"], k["l"], k["c"], k["o"]
    atr = pd.Series(h - l).ewm(alpha=1 / 14, adjust=False).mean().values
    out = []
    for j, _, low in k["s"]["breaks"]:
        ob = next((b for b in range(low, max(low - 4, -1), -1) if c[b] < o[b]), None)
        if ob is not None:
            out.append(("ob", l[ob:low + 1].min(), h[ob], ob, j))
    for j in range(2, k["closed"]):
        if l[j] - h[j - 2] >= GAP_ATR * atr[j] and c[j - 1] - o[j - 1] >= BODY_ATR * atr[j - 2]:
            out.append(("fvg", h[j - 2], l[j], j - 1, j))
    return [z for z in out if z[4] < k["closed"]]


def levels(x, frames=(("h1", "1H"), ("h4", "4H"))):
    """Supports as they were known at each time: (first candle, last candle, bottom, top, name). One ends when a candle of its own length
    closes under it. Resistance is the same upside down."""
    if frames in x:
        return x[frames]
    out = []
    for tf, name in frames:
        k = x[tf]
        n = k["closed"] = int(k["done"][-1])

        def add(kind, lo, hi, j):
            i, dead = k["last"][j], np.nonzero(k["c"][j + 1:n] < lo)[0]
            end = k["last"][j + 1 + dead[0]] if len(dead) else x["n"]
            out.append((int(i), int(min(end, _until(x, i, KEY_LIFE[tf]))), float(lo), float(hi), f"{name} {kind}"))
        for kind, lo, hi, _, j in zones(x, k):
            add({"ob": "order block", "fvg": "fair value gap"}[kind], lo, hi, j)
        for j in _swing_highs(-k["l"][:n]):
            if j + 1 < n:
                add("low", k["l"][j], k["l"][j], j + 1)
        for j, top, _ in k["s"]["breaks"]:
            if j < n:
                add("broken high", k["h"][top], k["h"][top], j)
    d = x["d1"]
    out += [(int(d["last"][j]), int(d["last"][j + 1]), float(d["l"][j]), float(d["l"][j]), "previous day's low") for j in range(len(d["l"]) - 1)]
    x[frames] = out
    return out


def turns(k):
    """Candles that show buyers taking over: (name or None, lowest price of the pattern) of each candle."""
    o, h, l, c = (k[a] for a in "ohlc")
    atr = _shift(pd.Series(h - l).ewm(alpha=1 / 14, adjust=False).mean().values)
    body, o1, c1, o2, c2 = abs(c - o), _shift(o), _shift(c), _shift(o, 2), _shift(c, 2)
    b1, b2, low1 = _shift(body), _shift(body, 2), np.fmin(l, _shift(l))
    engulfing = (c1 < o1) & (c > o) & (c >= o1) & (body > b1) & (body >= 0.5 * atr)
    star = ~engulfing & (c2 < o2) & (b2 >= 0.5 * atr) & (b1 <= 0.4 * b2) & (c > o) & (c >= (o2 + c2) / 2)
    hammer = ~engulfing & ~star & (np.minimum(o, c) - l >= 2 * body) & (h - np.maximum(o, c) <= 0.25 * (h - l)) & (h - l >= 0.8 * atr)
    names = np.where(engulfing, "Bullish engulfing", np.where(star, "Morning star", np.where(hammer, "Hammer", None)))
    return names, np.where(star, np.fmin(low1, _shift(l, 2)), np.where(engulfing, low1, l))


def key_level(x):
    """Ours, not the playbook's: a support inside the deep pullback of the 1-hour swing, and a 15-minute candle that turns on it."""
    k, c, out = x["m15"], x["c"], []
    n = int(k["done"][-1])
    if not n or not levels(x):
        return out
    start, end, lo, hi = (np.array([v[a] for v in levels(x)]) for a in range(4))
    trend = np.where(x["h1"]["done"] > 0, x["h1"]["s"]["trend"][np.maximum(x["h1"]["done"] - 1, 0)], 0)
    atr = pd.Series(k["h"] - k["l"]).ewm(alpha=1 / 14, adjust=False).mean().values

    def at(q, j, low):
        """The supports that `low` tests at candle q, when it lies in the pullback band."""
        size = x["hi1"][q] - x["lo1"][q]
        if trend[q] != 1 or not size > 0 or not FIB[0] <= (x["hi1"][q] - low) / size <= FIB[1] + MIDDLE:
            return []
        near = 0.25 * atr[max(0, j - 1)]
        return np.nonzero((start < q - 2) & (end >= q) & (low <= hi + near) & (low >= lo - 2 * near) & (c[q] > lo))[0]
    names, lows = turns(k)
    for j in np.nonzero(names[:n] != None)[0]:   # noqa: E711, element by element
        q = int(k["last"][j])
        w = _window(x, q, WINDOWS)
        hit = at(q, j + 1, lows[j]) if w else []
        if not len(hit):
            continue
        kinds = list(dict.fromkeys(levels(x)[i][4] for i in hit))
        deep = (x["hi1"][q] - lows[j]) / (x["hi1"][q] - x["lo1"][q]) * 100
        got = _order(x, q, c[q], lows[j], None, x["hi1"][q], f"{names[j]} at {', '.join(kinds[:3])}, {deep:.0f}% Fib pullback of the 1H swing", w, limit=False, half=True, level=(lo[hit].min(), hi[hit].max()))
        if got and x["sp"][q] <= KEY_COST * (got["entry"] - got["stop"]):
            out.append(got)
    q = x["n"] - 1
    if names[n - 1] is None and len(at(q, n, x["l"][q])):
        _wait(x, q, 60, "At a key level in the Fib pullback, waiting for a 15M candle that turns", x["l"][q])
    return out


def _shift_gap(x, i, name, ok, half=True, at=""):
    got = _shifted(x, i, x["l"][i], WAIT, f"{name} swept{at}, waiting for the structure shift and a gap")
    if not got:
        return None
    k, a, b, wick = got
    w = _window(x, k, WINDOWS)
    return w and ok(k) and _order(x, k, (a + b) / 2, wick, None, x["hi1"][k], f"{name} swept{at}, structure shift, gap", w, dead=wick, half=half, gap=(a, b))


def _pullback(x, i, name, ok, half=True, at=""):
    """After a sweep and a structure shift: a rising candle once price has given back 62% of the move, still above 79%."""
    o, h, l, c = x["o"], x["h"], x["l"], x["c"]
    goal, broke, wick, top, touched = _last_high(x, i), False, x["l"][i], x["h"][i], False
    for q in range(i + 1, _until(x, i, 2 * WAIT) + 1):
        if l[q] < wick:
            if broke or c[q] < wick:
                return None
            wick = l[q]
        touched = touched or broke and l[q] <= top - PULLBACK[0] * (top - wick)
        if touched:
            if c[q] < top - PULLBACK[1] * (top - wick):
                return None
            if c[q] > o[q]:
                w = _window(x, q, WINDOWS)
                return w and ok(q) and _order(x, q, c[q], wick, None, x["hi1"][q], f"{name} swept{at}, structure shift, 62 to 79% pullback", w, limit=False, half=half)
        else:
            top = max(top, h[q])
        broke = broke or c[q] > goal
    _wait(x, i, 2 * WAIT, f"{name} swept{at}, waiting for the structure shift and a 62% pullback", wick)
    return None


def _at_key_level(entry, trend=False):
    """A setup of the "Entry models" cards: a resting low is swept inside a 4-hour or daily support, then `entry`. `trend`: only in a 1-hour uptrend."""
    def setup(x):
        l, out, marks = x["l"], [], levels(x, (("h4", "4H"), ("d1", "Daily")))
        if not marks:
            return out
        start, end, lo, hi = (np.array([v[a] for v in marks]) for a in range(4))
        h1 = np.where(x["h1"]["done"] > 0, x["h1"]["s"]["trend"][np.maximum(x["h1"]["done"] - 1, 0)], 0)

        def ok(q):
            return not trend or h1[q] == 1
        for i, name, _ in x["sweeps_wide"]:
            near = 0.5 * x["atr"][i]
            hit = np.nonzero((start < i) & (end >= i) & (l[i] <= hi + near) & (l[i] >= lo - 2 * near))[0] if ok(i) else []
            if not len(hit):
                continue
            at = " at " + ", ".join(list(dict.fromkeys(marks[j][4] for j in hit))[:2])
            got = entry(x, i, name, ok, half=True, at=at)
            if got and x["sp"][got["at"]] <= KEY_COST * (got["entry"] - got["stop"]):
                out.append(got)
        return out
    setup.entry = entry                          # the strategy book shows its code too
    return setup


unicorn.entry, inversion.entry = _breaker, _inverted
INTRADAY, KEY = "FVG Intraday", "Key Level Reversal"
SETUPS = {
    "ICT 2022 Model": (ict_2022, "In an uptrend, a resting low (previous day, Asian, London or equal lows) is swept, a strong 5-minute push leaves a fair value gap and closes above the last lower high. Buy at the middle of the gap, stop under the sweep. Half out at 1R, the rest at the 1-hour high."),
    "Silver Bullet": (silver_bullet, "The same sweep, gap and entry, all inside one hour: 03:00, 10:00 or 14:00 New York time. Closed 60 minutes after the hour ends."),
    "Order Block Continuation": (order_block, "In an uptrend, price comes back for the first time to the last falling 15-minute candle before a break of structure, then a 5-minute candle closes above the last lower high. Buy at that close, stop under the block. Half out at 1R, the rest at the 1-hour high."),
    "Optimal Trade Entry": (ote, "Price gives back 62 to 79% of a 15-minute leg that broke structure and left a gap, and turns. Buy at 70.5%, stop under the start of the leg. Half out at the leg's high, the rest 27% beyond it."),
    "Judas Swing": (judas, "London breaks a tight Asian range on the wrong side, closes back inside and leaves a gap. Buy at the middle of the gap, stop under the false break. Half out at the middle of the range, the rest at its far side."),
    "CRT Turtle Soup": (crt, "A 4-hour candle takes the low of the one before it, in a range or at an old low, and closes back inside. Buy in the 5-minute gap that follows, stop under the swept low. Half out at the middle of the first candle, the rest at its high."),
    "Unicorn": (unicorn, "After a sweep, price closes above the last rising 15-minute candle before the fall (now a breaker) and leaves a gap that overlaps it. Buy when price dips into the overlap and closes above it, stop under both. Half out at 1R, the rest at the 1-hour high."),
    "Inversion FVG": (inversion, "After a sweep, a 5-minute candle closes above the one gap the fall had left. Buy when price comes back to it, stop under the sweep. Half out at the nearest 5-minute high, then the stop moves to the entry; the rest at the 1-hour high."),
    INTRADAY: (fvg_intraday, "For 50 to 100 pips within 4 hours. With the 1-hour and 4-hour trend, a strong 5-minute push leaves a fair value gap; price touches it and a rising candle closes above it. Buy at that close, stop under the push. Half out at 50 pips, then the stop moves to the entry; the rest at the 1-hour high, at most 100 pips. Only in the London and New York windows, and only while the pair moves enough for 50 pips. For gold a pip is $0.10 here, so $5 to $10."),
    KEY: (key_level, "In a 1-hour uptrend, price pulls back 61.8 to 79% of the 1-hour swing (Fibonacci) to a support: a 1-hour or 4-hour order block, fair value gap, swing low or broken high, or the previous day's low. A 15-minute hammer, bullish engulfing or morning star there is the entry. Stop under the pattern, half out at 1R, the rest at the 1-hour high, at least 2R. London and New York windows, spread at most 10% of the risk."),
    "Sweep MSS FVG": (_at_key_level(_shift_gap), "A resting low is swept inside a support of the 4-hour or daily chart (order block, fair value gap, low, broken high, previous day's low). A strong 5-minute push then closes above the last lower high (market structure shift) and leaves a fair value gap. Buy at the middle of the gap, stop under the sweep. Half out at 1R, the rest at the 1-hour high, at least 2R. London and New York windows, spread at most 10% of the risk."),
    "Sweep OTE": (_at_key_level(_pullback, trend=True), "A resting low is swept inside a support of the 4-hour or daily chart (order block, fair value gap, low, broken high, previous day's low). Price closes above the last lower high and then gives back 62 to 79% of the move (optimal trade entry). Buy when a rising candle closes there, stop under the sweep. Only in a 1-hour uptrend. Half out at 1R, the rest at the 1-hour high, at least 2R. London and New York windows, spread at most 10% of the risk."),
    "Sweep IFVG": (_at_key_level(_inverted), "A resting low is swept inside a support of the 4-hour or daily chart (order block, fair value gap, low, broken high, previous day's low). A 5-minute candle then closes above the one gap the fall had left (inverted fair value gap). Buy when price comes back to it, stop under the sweep. Half out at the nearest 5-minute high, then the stop moves to the entry; the rest at the 1-hour high, at least 2R. London and New York windows, spread at most 10% of the risk."),
    "Sweep Breaker Block": (_at_key_level(_breaker), "A resting low is swept inside a support of the 4-hour or daily chart (order block, fair value gap, low, broken high, previous day's low). Price closes above the last rising 15-minute candle before the fall (now a breaker) and leaves a gap that overlaps it. Buy when price dips into the overlap and closes above it, stop under both. Half out at 1R, the rest at the 1-hour high, at least 2R. London and New York windows, spread at most 10% of the risk."),
}


def follow(x, o, sl=None, trail=None):
    """What became of an idea. Prices are the seller's (bid): a purchase pays the spread on top, a sale's exits pay it.
    PENDING and OPEN mean the candles ended first; None is an order that was cancelled.
    For the backtester: `sl` is, for each candle, a stop distance in place of the setup's own; `trail` is "entry" (the stop moves there once the
    trade was 1R ahead) or, for each candle, the distance the stop keeps under the best price so far."""
    h, l, c, op, sp, t, n, i = x["h"], x["l"], x["c"], x["o"], x["sp"], x["t"], x["n"], o["at"]
    long = x["side"] > 0
    e = o["entry"]
    if o["limit"]:
        near = min(o["tp1"], e + (e - o["stop"]))
        for k in range(i + 1, n + 1):
            if k == n:
                return {"status": "PENDING"} if t[-1] + 300 < o["ends"] else None
            if t[k] >= o["ends"]:
                return None
            pay = sp[k] if long else 0
            if l[k] + pay <= e:
                fill = min(e, op[k] + pay)
                break
            if h[k] >= near or o["dead"] is not None and c[k] < o["dead"] or o["lost"] is not None and l[k] < o["lost"]:
                return None                      # the move left without us, or the pattern failed
    else:
        if i + 1 == n:
            return {"status": "PENDING"}
        k = i + 1
        fill = op[k] + (sp[k] if long else 0)
    stop = o["stop"] if sl is None else (e if o["limit"] else fill) - sl[i]
    r = e - stop if o["limit"] else fill - stop
    if r <= 0 or fill <= stop:
        return None
    left, got, first, best = 1.0, 0.0, k, fill
    last = o["close_at"] or t[k] + HOLD * 60
    done = lambda j, px, how: {"status": "CLOSED", "in": first, "fill": fill, "out": j, "R": (got + left * (px - fill)) / r, "px": fill + got + left * (px - fill), "r": r, "how": how}
    for j in range(k, n):
        pay = 0 if long else sp[j]
        if t[j] >= last:
            return done(j, op[j] - pay, "time")
        if l[j] - pay <= stop:                   # stop first when one candle holds both; a gap fills at the open
            return done(j, min(stop, op[j] - pay) if j > k else stop, "stop")
        if j == k:
            continue                             # whether the target came before the entry is unknown
        if trail is not None:
            best = max(best, h[j] - pay)
            ahead = best - trail[j] if not isinstance(trail, str) else fill if best - fill >= r else stop
        if left == 1 and h[j] - pay >= o["tp1"]:
            got, left = 0.5 * (o["tp1"] - fill), 0.5
            if o["even"]:
                stop = max(stop, fill)
        if left < 1 and h[j] - pay >= o["tp2"]:
            return done(j, o["tp2"], "target")
        if trail is not None:
            stop = max(stop, ahead)              # from the next candle on
    return {"status": "OPEN", "in": first, "fill": fill, "R": (got + left * (c[-1] - fill)) / r, "r": r, "half": left < 1}


def run(x, name, **exits):
    """Trades of one setup on one side in time order: one at a time, one per session. PENDING ideas come last. `exits` as in follow()."""
    ideas = {}
    for o in SETUPS[name][0](x):
        if o:
            ideas.setdefault((o["at"], o["entry"]), o)
    res = [(o, f) for o in ideas.values() if (f := follow(x, o, **exits))]
    taken, busy, used = [], -1, set()
    for o, f in sorted((p for p in res if p[1]["status"] != "PENDING"), key=lambda p: p[1]["in"]):
        if f["in"] <= busy or o["session"] in used:
            continue
        used.add(o["session"])
        busy = f.get("out", x["n"])
        taken.append((o, f))
    if busy < x["n"]:
        taken += [(o, f) for o, f in res if f["status"] == "PENDING" and o["session"] not in used]
    return taken
