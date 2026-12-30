"""EMA 40/75 cross on 15-minute candles of the F&O stocks, both ways, from the 1-minute candles that the engine saves
every 5 minutes of market time. It asks no outside source for anything."""
import json
import re
import threading
import time

import numpy as np
import pandas as pd

import company
from lab.features import ema
from sm import market as M

FAST, SLOW = 40, 75
FRESH = 25              # candles: one session; an older cross is not an entry any more
NEED = 300              # candles before the slow average no longer depends on where they start
_state, _lock = {"t": 0, "data": None}, threading.Lock()


def crosses(d, fresh=FRESH):
    """The newest cross of one stock (columns o h l c, finished candles only) while it still holds and its stop was not touched, else None."""
    if len(d) < NEED:
        return None
    o, h, l, c = (d[k].values.astype(float) for k in "ohlc")
    f, z, n = ema(c, FAST), ema(c, SLOW), len(c)
    up = f > z
    turn = np.nonzero(up[1:] != up[:-1])[0] + 1
    if not len(turn) or turn[-1] < n - fresh:
        return None
    i, side = int(turn[-1]), 1 if up[-1] else -1
    tr = np.maximum(h - l, np.abs(np.diff(c, prepend=c[0])))
    room = 0.2 * tr[max(0, i - 55):i + 1].mean()
    stop = l[i - 19:i + 1].min() - room if side > 0 else h[i - 19:i + 1].max() + room
    if (l[i + 1:] <= stop).any() if side > 0 else (h[i + 1:] >= stop).any():
        return None
    entry = o[i + 1] if i + 1 < n else c[i]                 # the next open; on the newest candle it is still to come
    risk = (entry - stop) * side
    if risk <= 0:
        return None
    return {"side": side, "ago": n - 1 - i, "at": int(d["t"].iloc[i]) + 900, "entry": round(entry, 2), "stop": round(stop, 2), "target": round(entry + 2 * risk * side, 2),
            "risk_pct": round(risk / entry * 100, 2), "price": round(c[-1], 2), "move": round((c[-1] / entry - 1) * 100 * side, 2)}


def finished(d, now):
    """Without a candle that is still forming, or whose last minutes have not been saved yet."""
    t, last = d["t"].iloc[-1], d["last"].iloc[-1]
    return d if last >= t + 840 or now >= t + 1500 else d.iloc[:-1]


def build(now=None):
    now = now or time.time()
    rows = company.ask("SELECT symbol, toUnixTimestamp(toStartOfInterval(ts, INTERVAL 15 MINUTE)) AS t, argMin(open, ts), max(high), min(low), argMax(close, ts), toUnixTimestamp(max(ts)) "
                       "FROM candles_1m WHERE ts > now() - INTERVAL 45 DAY AND toHour(ts) * 60 + toMinute(ts) BETWEEN 225 AND 599 GROUP BY symbol, t ORDER BY symbol, t FORMAT JSONCompactEachRow", 20)
    if not rows:
        raise RuntimeError("The candle database is not answering, so there are no 15-minute candles")
    try:
        cls = json.loads((M.DATA / "classification.json").read_text())
    except (OSError, ValueError):
        cls = {}
    out, checked, newest = [], 0, 0
    for sym, d in pd.DataFrame(rows, columns=["s", "t", "o", "h", "l", "c", "last"]).groupby("s"):
        if re.search("NIFTY|SENSEX|VIX", sym):
            continue
        d = finished(d, now)
        checked += len(d) >= NEED
        newest = max(newest, int(d["t"].iloc[-1]) if len(d) else 0)
        x = crosses(d)
        if x:
            out.append({"sym": sym, "sector": (cls.get(sym) or {}).get("sector") or "Other", "last": int(d["t"].iloc[-1]), **x})
    # A stock whose candles stopped earlier than the others' has no signal of now.
    return {"rows": sorted((r for r in out if r["last"] >= newest - 3600), key=lambda r: (r["ago"], r["sym"])), "checked": checked, "asOf": newest + 900}


def data():
    with _lock:
        if time.time() - _state["t"] > 60:
            _state.update(data=build(), t=time.time())
        return _state["data"]
