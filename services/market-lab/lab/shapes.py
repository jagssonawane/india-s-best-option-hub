"""Chart shapes on daily, weekly and monthly candles: trend line breakouts, cup and handle, head and shoulders, double top and double
bottom; and the candlestick patterns of lab/signs.py. A shape is built from finished swing points only, so it is known `width` candles after its last one and never changes later.

The whole Nifty 500 takes a while, so it is worked out once an evening and kept in data/shapes.json."""
import json
import os
import threading
import time

import numpy as np
import pandas as pd

from sm import market as M
from . import bars as B
from . import signs as G
from . import swing as S

WIDTH = {"1d": 5, "1w": 3, "1M": 2}           # a swing high or low is the extreme of this many candles on each side
LONGEST = {"1d": 250, "1w": 156, "1M": 60}    # candles a shape may span
CUP = {"1d": 35, "1w": 8, "1M": 6}            # shortest cup
NAMES = {("line", 1): "Trend line breakout", ("line", -1): "Trend line breakdown", ("cup", 1): "Cup and handle", ("head", 1): "Inverse head and shoulders",
         ("head", -1): "Head and shoulders", ("double", 1): "Double bottom", ("double", -1): "Double top"}
TALL = 4                                      # a reversal shape is at least this many normal candle ranges high
EVENING, MORNING = 18 * 60, 8 * 60 + 30       # IST; the scan runs between them, or on a day without trading
OUT = M.DATA / "shapes.json"
STATE = {"out": None, "busy": False}


def pivots(x, w):
    """Candles whose value is the highest of w candles on each side; of equal ones the first."""
    if len(x) < 2 * w + 1:
        return np.array([], int)
    v = np.lib.stride_tricks.sliding_window_view(x, 2 * w + 1)
    return np.nonzero(v.argmax(axis=1) == w)[0] + w


def _shape(kind, points, i1, p1, i2, p2, height, known, life, stop_from, floor=None, touches=2):
    """`points` are its corners [(candle, on a high?)]; the line through (i1, p1) and (i2, p2) has to be closed above."""
    slope = (p2 - p1) / (i2 - i1) if i2 != i1 else 0.0
    return {"kind": kind, "points": points, "i1": i1, "p1": p1, "slope": slope, "height": height, "known": known, "until": known + life,
            "stop_from": stop_from, "floor": floor, "touches": touches, "length": known - points[0][0]}


def at(s, j):
    return s["p1"] + s["slope"] * (j - s["i1"])


def _open(s, C, a):
    """No close above the line from candle a until the shape is known."""
    j = np.arange(a, s["known"] + 1)
    return bool((C[j] <= at(s, j)).all())


def _lines(H, L, C, atr, w, longest, tops):
    """A falling or flat line over at least three swing highs."""
    for c in tops:
        best = None
        for a in tops[(tops < c) & (tops >= c - longest)]:
            if c - a < 4 * w or H[a] < H[c] or c + w >= len(C):
                continue
            mid = tops[(tops > a) & (tops < c)]
            line = H[a] + (H[c] - H[a]) / (c - a) * (mid - a)
            room = 0.5 * atr[c]
            hit = mid[abs(H[mid] - line) <= room]
            if not len(hit) or (H[mid] > line + room).any():
                continue
            span = np.arange(a, c + 1)
            s = _shape("line", [(int(i), True) for i in (a, *hit, c)], a, H[a], c, H[c], float((H[a] + (H[c] - H[a]) / (c - a) * (span - a) - L[span]).max()),
                       c + w, max(4 * w, (c - a) // 2), c, touches=2 + len(hit))
            if _open(s, C, a + 1) and (best is None or (s["touches"], s["length"]) > (best["touches"], best["length"])):
                best = s
        if best:
            yield best


def _doubles(H, L, C, atr, w, longest, lows):
    """Two lows at about the same price after a fall; the line is the high between them."""
    for b in lows[lows + w < len(C)]:
        best = None
        for a in lows[(lows <= b - 2 * w) & (lows >= b - longest // 2)]:
            top = a + int(H[a:b + 1].argmax())
            floor, height = min(L[a], L[b]), H[top] - min(L[a], L[b])
            if height < TALL * atr[b] or abs(L[a] - L[b]) > 0.15 * height or L[a:b + w + 1].min() < floor or not a < top < b:
                continue
            if H[max(0, a - (b - a)):a + 1].max() < H[top] + 0.5 * height:
                continue
            s = _shape("double", [(int(a), False), (top, True), (int(b), False)], top, H[top], top, H[top], float(height), b + w, max(4 * w, b - a), b, floor)
            if _open(s, C, top + 1) and (best is None or height > best["height"]):
                best = s
        if best:
            yield best


def _heads(H, L, C, atr, w, longest, lows):
    """Three lows after a fall, the middle one the lowest and the outer two alike; the line joins the two highs between them."""
    for r in lows[lows + w < len(C)]:
        best = None
        for a in lows[(lows <= r - 4 * w) & (lows >= r - longest)]:
            m = a + int(L[a:r + 1].argmin())
            if not (w <= m - a and w <= r - m and 0.4 <= (m - a) / (r - m) <= 2.5):
                continue
            n1, n2 = a + int(H[a:m + 1].argmax()), m + int(H[m:r + 1].argmax())
            if not (a < n1 < m < n2 < r) or L[a:n1 + 1].min() < L[a] or L[n2:r + w + 1].min() < L[r]:
                continue
            line = lambda j: H[n1] + (H[n2] - H[n1]) / (n2 - n1) * (j - n1)
            height = line(m) - L[m]
            if height < TALL * atr[r] or abs(H[n1] - H[n2]) > 0.35 * height or abs(L[a] - L[r]) > 0.25 * height:
                continue
            if any(not 0.25 * height <= L[k] - L[m] or line(k) - L[k] < 0.25 * height for k in (a, r)):
                continue
            if H[max(0, a - (r - a) // 2):a + 1].max() < line(a) + 0.3 * height:
                continue
            s = _shape("head", [(int(a), False), (n1, True), (m, False), (n2, True), (int(r), False)], n1, H[n1], n2, H[n2], float(height), r + w, max(4 * w, (r - a) // 2), r, L[r])
            if _open(s, C, n2 + 1) and (best is None or height > best["height"]):
                best = s
        if best:
            yield best


def _cups(H, L, C, atr, w, longest, tops, shortest):
    """A round bottom 12 to 50% deep between two highs at about the same price, then a shallow handle; the line is the right high."""
    for b in tops[tops + w < len(C)]:
        best = None
        for a in tops[(tops <= b - shortest) & (tops >= b - longest)]:
            m = a + int(L[a:b + 1].argmin())
            depth = min(H[a], H[b]) - L[m]
            if not 0.12 <= depth / H[a] <= 0.5 or abs(H[a] - H[b]) > 0.15 * depth or not 0.25 <= (m - a) / (b - a) <= 0.75:
                continue
            low = C[a:b + 1].min()
            if H[a + 1:b].max() > max(H[a], H[b]) or (C[a:b + 1] <= low + (min(C[a], C[b]) - low) / 3).mean() < 0.4:       # a V has a third of its closes there
                continue
            if L[max(0, a - (b - a)):a + 1].min() * 1.2 > H[a]:                                            # it follows a rise
                continue
            floor = H[b] - 0.5 * depth
            s = _shape("cup", [(int(a), True), (m, False), (int(b), True)], b, H[b], b, H[b], float(depth), b + w, max(4 * w, (b - a) // 2), b, floor)
            if _open(s, C, b + 1) and L[b:b + w + 1].min() >= floor and (best is None or s["length"] > best["length"]):
                best = s
        if best:
            yield best


def find(h, l, c, atr, tf, side):
    """Every shape in finished candles that points up (side 1), or down (-1: the same upside down)."""
    w, longest = WIDTH[tf], LONGEST[tf]
    H, L, C = (h, l, c) if side > 0 else (-l, -h, -c)
    tops, lows = pivots(H, w), pivots(-L, w)
    out = [*_lines(H, L, C, atr, w, longest, tops), *_doubles(H, L, C, atr, w, longest, lows), *_heads(H, L, C, atr, w, longest, lows)]
    if side > 0:
        out += _cups(H, L, C, atr, w, longest, tops, CUP[tf])
    return H, L, C, out


def follow(s, L, C):
    """What became of a shape: ("broke", candle), ("over", candle) when it failed or grew old, or ("open", newest candle)."""
    end = min(len(C) - 1, s["until"])
    j = np.arange(s["known"] + 1, end + 1)
    up = C[j] > at(s, j)
    dead = C[j] < s["floor"] if s["floor"] is not None else np.zeros(len(j), bool)
    first = np.nonzero(up | dead)[0]
    if len(first):
        return ("broke" if up[first[0]] else "over"), int(j[first[0]])
    return ("over" if s["until"] < len(C) - 1 else "open"), end


def _period(d, k):
    return (d.index.tz_localize(None) if d.index.tz is not None else d.index).to_period(k.index.freq)


def _day(d, k, i, high, tf):
    """The day of candle i on which its high or low was made."""
    if tf == "1d":
        return d.index[i]
    part = d[_period(d, k) == k.index[i]]
    return part.high.idxmax() if high else part.low.idxmin()


def _signal(d, k, j, tf):
    """Close of the candle that broke the line, its last day and the trading days since."""
    day = k.index[j] if tf == "1d" else d.index[_period(d, k) == k.index[j]][-1]
    return {"signal": round(float(k.close.iloc[j]), 2), "signal_day": str(day.date()), "signal_days": int((d.index > day).sum())}


NO_SIGNAL = {"signal": None, "signal_day": None, "signal_days": None}


def read(d, tf):
    """The shapes a stock shows now, at most one of a kind and direction."""
    k, done = G.frame(d, tf)
    h, l, c, v = (k[x].values.astype(float) for x in ("high", "low", "close", "volume"))
    n = len(c) if done else len(c) - 1                    # finished candles
    if n < 6 * WIDTH[tf] + 14:
        return []
    atr, out = G.ranges(h, l, c), {}
    usual = G.shift(pd.Series(v).rolling(20).mean().values)
    for side in (1, -1):
        H, L, C, shapes = find(h[:n], l[:n], c[:n], atr[:n], tf, side)
        price, last = side * c[-1], len(c) - 1
        for s in shapes:
            state, j = follow(s, L, C)
            if state == "over" or (state == "broke" and (last - j >= G.FRESH or price <= at(s, last))):
                continue
            if s["floor"] is not None and price < s["floor"]:           # failed in the candle that is not finished
                continue
            gap = at(s, last) - price
            if state == "open":
                if s["until"] < last:
                    continue
                state = "above" if gap < 0 else "near" if gap <= G.NEAR * atr[last] else "forming"
                j = last
                if state == "forming" and s["kind"] == "line":      # every stock has lines somewhere
                    continue
            line = at(s, j)
            low = min((l if side > 0 else -h)[s["stop_from"]:j + 1].min(), s["floor"] if s["kind"] in ("double", "head") else np.inf)
            if price <= low:                                             # broke, and has fallen through its stop since
                continue
            new = {"kind": s["kind"], "name": NAMES[s["kind"], side], "side": side, "state": state, "ago": last - j if state == "broke" else None,
                   "line": round(float(side * line), 2), "dist_pct": round(float(gap / c[-1] * 100), 2), "atr": round(float(gap / atr[last]), 2),
                   "stop": round(float(side * low), 2), "target": round(float(side * (line + s["height"])), 2), "touches": s["touches"], "candles": int(last - s["points"][0][0]),
                   "vol": round(float(v[j] / usual[j]), 2) if state == "broke" and usual[j] > 0 else None, "raw": s,
                   **(_signal(d, k, j, tf) if state == "broke" else NO_SIGNAL)}
            if new["target"] <= 0:
                continue
            rank = lambda r: ({"broke": 0, "above": 0, "near": 1, "forming": 2}[r["state"]], -r["touches"], -r["candles"])
            if (s["kind"], side) not in out or rank(new) < rank(out[s["kind"], side]):
                out[s["kind"], side] = new
    for r in out.values():
        s, up = r.pop("raw"), r["side"] > 0
        price = lambda i, high: float(h[i] if high else l[i])
        r["points"] = [[int(_day(d, k, i, high == up, tf).timestamp()), round(price(i, high == up), 2)] for i, high in s["points"]]
        first = _day(d, k, s["i1"], up, tf)
        r["edge"] = [[int(first.timestamp()), round(float(r["side"] * s["p1"]), 2)], [int(d.index[-1].timestamp()), round(float(r["side"] * at(s, len(c) - 1)), 2)]]
    return list(out.values())


def candles(d, tf):
    """The newest bullish and bearish candlestick pattern of the last finished candles. It is confirmed by a close beyond its high (bearish: low) and gone after one beyond the other end."""
    k, done = G.frame(d, tf)
    k = k.iloc[-60:]
    h, l, c, v = (k[x].values.astype(float) for x in ("high", "low", "close", "volume"))
    n, last, out = len(c) - (not done), len(c) - 1, {}
    if n < 25:
        return []
    usual = G.shift(pd.Series(v).rolling(20).mean().values)
    for i, kind, side in G.kinds(k.iloc[:n]):
        if i < n - G.FRESH:
            continue
        a = i + 1 - G.CANDLES.get(kind, 1)
        top, low = h[a:i + 1].max(), l[a:i + 1].min()
        line, stop = (top, low) if side > 0 else (low, top)
        after = side * c[i + 1:]
        if (after < side * stop).any():
            continue
        past = np.nonzero(after > side * line)[0]
        first = None if not len(past) else i + 1 + int(past[0])
        state = "forming" if first is None else "broke" if first < n else "above"
        if tf == "1d":
            start, end = k.index[a], k.index[i]
        else:
            month = _period(d, k)
            start, end = d.index[month == k.index[a]][0], d.index[month == k.index[i]][-1]
        out[side] = {**(_signal(d, k, first, tf) if state == "broke" else NO_SIGNAL), "kind": "candle", "name": G.PAIRS[kind][0 if side > 0 else 1], "side": side, "state": state, "ago": n - 1 - i, "line": round(float(line), 2),
                     "dist_pct": round(float(side * (line / c[last] - 1) * 100), 2), "atr": 0.0, "stop": round(float(stop), 2), "target": None, "touches": 0, "candles": i + 1 - a,
                     "vol": round(float(v[i] / usual[i]), 2) if usual[i] > 0 else None, "points": [[int(start.timestamp()), round(float(top), 2)], [int(end.timestamp()), round(float(low), 2)]], "edge": [[int(start.timestamp()), round(float(line), 2)], [int(d.index[-1].timestamp()), round(float(line), 2)]]}
    return list(out.values())


def scan(load=None, log=print):
    """Every stock on all three candle lengths. `load` gives a stock's finished daily candles."""
    from . import swing_live as SW
    began = time.time()
    try:
        cls = json.loads((M.DATA / "classification.json").read_text())
    except Exception:
        cls = {}
    rows, marks, days = {tf: [] for tf in WIDTH}, {tf: [] for tf in WIDTH}, {}
    for sym in [p.stem for p in sorted((B.ROOT / "1d").glob("*.pkl")) if p.stem not in S.SKIP]:
        try:
            d = (load or SW._load)(sym)
            if d is None:
                continue
            jump = np.nonzero(d.close.pct_change().abs().values > 0.35)[0]        # a split or demerger the older candles do not know of
            d = d.iloc[jump[-1] if len(jump) else 0:]
            if len(d) < 120:
                continue
            days[sym] = d.index[-1].date()
            info = {"sym": sym, "sector": (cls.get(sym) or {}).get("sector") or "Other", "close": round(float(d.close.iloc[-1]), 2)}
            for tf in WIDTH:
                rows[tf] += [{**info, **r} for r in read(d, tf)]
                marks[tf] += [{**info, **r} for r in candles(d, tf)]
        except Exception as e:
            log(f"chart shapes: {sym} skipped ({e})")
    if not days:
        return None
    day = sorted(days.values())[len(days) // 2]                       # one that stopped trading keeps an older day
    order = {"broke": 0, "above": 1, "near": 2, "forming": 3}
    return {"time": int(time.time()), "day": str(day), "checked": sum(x == day for x in days.values()), "seconds": round(time.time() - began),
            "tf": {tf: sorted((r for r in v if days[r["sym"]] == day), key=lambda r: (order[r["state"]], r["ago"] or 0, r["atr"])) for tf, v in rows.items()},
            "candles": {tf: sorted((r for r in v if days[r["sym"]] == day), key=lambda r: (r["ago"], -(r["vol"] or 0))) for tf, v in marks.items()}}


def result():
    if STATE["out"] is None:
        try:
            STATE["out"] = json.loads(OUT.read_text())
        except Exception:
            pass
    return STATE["out"]


def due(now, have, close):
    """True when the last session is not scanned yet and it is evening, night or a day without trading."""
    if have and have["day"] >= str(close.date()):
        return False
    minute = now.hour * 60 + now.minute
    return not M.is_trading_day(now.date()) or minute >= EVENING or minute < MORNING


def save(out):
    part = OUT.with_suffix(".part")
    part.write_text(json.dumps(out))
    os.replace(part, OUT)
    STATE["out"] = out


def run(log=print):
    tried = 0
    while True:
        try:
            if time.time() - tried > 1800 and due(M.now_ist(), result(), M.last_close()):
                tried = time.time()
                out = scan(log=log)
                if out:
                    save(out)
                    log(f"chart shapes: {sum(map(len, out['tf'].values()))} on {out['checked']} stocks in {out['seconds']} s")
        except Exception as e:
            log(f"chart shapes: {e}")
        time.sleep(60)
