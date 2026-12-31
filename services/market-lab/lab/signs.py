"""What a stock's candles show: resistance it is about to break on daily, weekly or monthly candles, candlestick patterns after a
rise or fall, and support and resistance. Each reading of a candle uses that candle and earlier ones only."""
import numpy as np
import pandas as pd

from .features import rma, shift

LOOK = {"1d": 50, "1w": 52, "1M": 24}       # candles whose highest price is the resistance
BASE = 5                                    # it stands at least this many candles, or price is still in the same rise
NEAR = 1.0                                  # "about to": at most this many normal candle ranges under it
FRESH = 3                                   # a breakout is news for this many candles
PIVOT = 5                                   # a swing high or low is the extreme of this many candles on each side
YEAR = 250


def frame(d, tf):
    """Daily candles as weeks or months, and whether the last one is finished."""
    if tf == "1d":
        return d, True
    day = d.index.tz_localize(None) if d.index.tz is not None else d.index
    key = day.to_period("W-FRI" if tf == "1w" else "M")
    g = d.groupby(key)
    k = pd.DataFrame({"open": g.open.first(), "high": g.high.max(), "low": g.low.min(), "close": g.close.last(), "volume": g.volume.sum()})
    following = day[-1] + pd.offsets.BDay(1)
    return k, following.to_period(key.freq) != key[-1]


def ranges(h, l, c):
    p = shift(c, 1, c[0])
    return rma(np.maximum(h - l, np.maximum(abs(h - p), abs(l - p))), 14)


def breakout(k, look):
    """Per candle: the resistance over the candles before it, their age, and whether price is about to break it or just did."""
    h, l, c, v = (k[x].values.astype(float) for x in ("high", "low", "close", "volume"))
    n = len(c)
    none = np.zeros(n, bool)
    if n < look + 2:
        return {"top": np.full(n, np.nan), "age": np.zeros(n), "near": none, "broke": none, "atr": np.full(n, np.nan), "vol": np.full(n, np.nan)}
    atr = ranges(h, l, c)
    win = np.lib.stride_tricks.sliding_window_view(h, look)[:-1]         # window j holds candles j..j+look-1 and serves candle j+look
    top, age = np.full(n, np.nan), np.zeros(n)
    top[look:] = win.max(axis=1)
    age[look:] = win[:, ::-1].argmax(axis=1) + 1
    avg = pd.Series(c).rolling(20).mean().values
    up = (c > avg) & (avg > shift(avg, 5))
    near = up & (age >= BASE) & (c <= top) & (top - c <= NEAR * shift(atr))
    broke = (age >= BASE) & (c > top) & (shift(c) <= top)
    vol = v / shift(pd.Series(v).rolling(20).mean().values)
    return {"top": top, "age": age, "near": near, "broke": broke, "atr": atr, "vol": vol}


PAIRS = {"Engulfing": ("Bullish engulfing", "Bearish engulfing"), "Pin": ("Hammer", "Shooting star"), "Star": ("Morning star", "Evening star"),
         "Pierce": ("Piercing line", "Dark cloud cover"), "Three": ("Three white soldiers", "Three black crows"),
         "Methods": ("Rising three methods", "Falling three methods"), "Inside": ("Three inside up", "Three inside down"), "Outside": ("Three outside up", "Three outside down"),
         "Kicker": ("Bullish kicker", "Bearish kicker"), "Tweezer": ("Tweezer bottom", "Tweezer top"), "Harami": ("Bullish harami", "Bearish harami"),
         "Dragonfly": ("Dragonfly doji", "Gravestone doji"), "Inverted": ("Inverted hammer", "Hanging man"), "Doji": ("Doji after a fall", "Doji after a rise"),
         "Marubozu": ("Bullish marubozu", "Bearish marubozu")}
ORDER = ("Methods", "Three", "Star", "Outside", "Inside", "Kicker", "Engulfing", "Pierce", "Tweezer", "Harami", "Dragonfly", "Pin", "Inverted", "Doji", "Marubozu")     # the first that fits names the candle
CANDLES = {"Methods": 5, "Three": 3, "Star": 3, "Outside": 3, "Inside": 3, "Kicker": 2, "Engulfing": 2, "Pierce": 2, "Tweezer": 2, "Harami": 2}     # of the others: 1


def _turns(o, h, l, c):
    """Bullish patterns after a fall; the bearish ones are these upside down."""
    atr = shift(ranges(h, l, c))
    body, up = abs(c - o), c > o
    o1, c1, b1, o2, c2, b2 = shift(o), shift(c), shift(body), shift(o, 2), shift(c, 2), shift(body, 2)
    fell = c1 < shift(c, 6)
    out = {"Star": (c2 < o2) & (b2 >= 0.6 * atr) & (b1 <= 0.4 * b2) & (np.maximum(o1, c1) < (o2 + c2) / 2) & up & (c >= (o2 + c2) / 2)}
    out["Engulfing"] = (c1 < o1) & up & (c >= o1) & (o <= c1) & (body > b1) & (body >= 0.6 * atr)
    out["Pierce"] = (c1 < o1) & (b1 >= 0.6 * atr) & up & (o <= c1) & (c > (o1 + c1) / 2) & (c < o1)
    out["Pin"] = (np.minimum(o, c) - l >= 2 * body) & (h - np.maximum(o, c) <= 0.25 * (h - l)) & (h - l >= 0.8 * atr)
    steady = lambda a, b, x: (b > a) & (b - a >= 0.4 * atr) & (x - b <= 0.3 * (b - a))
    out["Three"] = steady(o, c, h) & steady(o1, c1, shift(h)) & steady(o2, c2, shift(h, 2)) & (c > c1) & (c1 > c2)
    out["Three"] &= shift(c, 3) < shift(c, 8)                 # the fall came before the three candles
    out["Three"] &= up
    size = np.maximum(h - l, 1e-9)
    inside = (c1 < o1) & (b1 >= 0.6 * atr) & up & (o >= c1) & (c <= o1) & (body <= 0.5 * b1)
    out["Harami"] = inside
    out["Tweezer"] = (c1 < o1) & up & (abs(l - shift(l)) <= 0.1 * atr) & (np.maximum(body, b1) >= 0.4 * atr)
    out["Dragonfly"] = (body <= 0.1 * size) & (h - np.maximum(o, c) <= 0.1 * size) & (size >= 0.8 * atr)
    out["Inverted"] = (h - np.maximum(o, c) >= 2 * body) & (np.minimum(o, c) - l <= 0.1 * size) & (body > 0.1 * size) & (size >= 0.8 * atr)
    out["Doji"] = (body <= 0.1 * size) & (size >= 0.6 * atr)
    before = {k: fell for k in out if k != "Three"}
    out["Inside"] = (shift(1.0 * (inside & fell), 1, 0) == 1) & up & (c > o2)                                     # both are finished by the candle after
    out["Outside"] = (shift(1.0 * (out["Engulfing"] & fell), 1, 0) == 1) & up & (c > c1)
    out["Kicker"] = (c1 < o1) & (b1 >= 0.6 * atr) & up & (body >= 0.6 * atr) & (o >= o1) & (l > c1)
    out["Marubozu"] = up & (body >= 0.9 * size) & (body >= 1.2 * atr)
    o4, c4, h4, l4 = (shift(x, 4) for x in (o, c, h, l))
    rest = [(shift(h, j) <= h4) & (shift(l, j) >= l4) & (shift(body, j) <= 0.5 * (c4 - o4)) for j in (1, 2, 3)]
    out["Methods"] = (c4 - o4 >= 0.8 * atr) & rest[0] & rest[1] & rest[2] & (shift(c) < c4) & up & (body >= 0.6 * atr) & (c > c4)
    return {k: x & before.get(k, True) for k, x in out.items()}


def patterns(k):
    """[(candle number, name, 1 or -1)], at most one a candle: the one of most candles wins."""
    return [(i, PAIRS[kind][0 if side > 0 else 1], side) for i, kind, side in kinds(k)]


def kinds(k):
    o, h, l, c = (k[x].values.astype(float) for x in ("open", "high", "low", "close"))
    if len(c) < 20:
        return []
    out = {}
    for side, got in ((1, _turns(o, h, l, c)), (-1, _turns(-o, -l, -h, -c))):
        for kind in ORDER:
            for i in np.nonzero(got[kind])[0]:
                if int(i) not in out or ORDER.index(kind) < ORDER.index(out[int(i)][0]):
                    out[int(i)] = kind, side
    return [(i, *out[i]) for i in sorted(out)]


def levels(d, each=4):
    """Support and resistance of the last year of daily candles: prices where swings turned at least twice, and the year's high and low."""
    d = d.iloc[-YEAR:]
    h, l, c = (d[x].values.astype(float) for x in ("high", "low", "close"))
    n = len(c)
    if n < 3 * PIVOT:
        return []
    atr, price = ranges(h, l, c)[-1], c[-1]
    full = 2 * PIVOT + 1
    H, L = (np.lib.stride_tricks.sliding_window_view(x, full) for x in (h, l))
    hits = sorted([(h[i + PIVOT], i + PIVOT) for i in np.nonzero(H[:, PIVOT] == H.max(axis=1))[0]] + [(l[i + PIVOT], i + PIVOT) for i in np.nonzero(L[:, PIVOT] == L.min(axis=1))[0]])
    groups = []
    for p, i in hits:
        if groups and p - groups[-1][0][0] <= 0.75 * atr:
            groups[-1].append((p, i))
        else:
            groups.append([(p, i)])
    out = [{"lo": g[0][0], "hi": g[-1][0], "touches": len(g), "last": max(i for _, i in g), "name": None} for g in groups if len(g) > 1]
    for name, p, i in (("52-week high", h.max(), int(h.argmax())), ("52-week low", l.min(), int(l.argmin()))):
        same = next((g for g in out if g["lo"] - 0.25 * atr <= p <= g["hi"] + 0.25 * atr), None)
        if same:
            same.update(name=name, lo=min(same["lo"], p), hi=max(same["hi"], p))
        elif n == YEAR:
            out.append({"lo": p, "hi": p, "touches": 1, "last": i, "name": name})
    for g in out:
        g["side"] = 1 if (g["lo"] + g["hi"]) / 2 <= price else -1
        g["dist_pct"] = round(float((g["lo"] / price - 1) * 100 if g["lo"] > price else (g["hi"] / price - 1) * 100 if g["hi"] < price else 0), 2)
        g["lo"], g["hi"], g["day"] = round(float(g["lo"]), 2), round(float(g["hi"]), 2), str(d.index[g.pop("last")].date())
    pick = lambda s: sorted((g for g in out if g["side"] == s), key=lambda g: abs(g["dist_pct"]))[:each]
    return sorted(pick(-1) + pick(1), key=lambda g: -g["hi"])
