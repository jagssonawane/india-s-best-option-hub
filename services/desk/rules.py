"""The strategies in plain words, and the user's own ones: a list of conditions that all must hold, and a stop."""
import inspect
import json
import re
import threading
import uuid
from pathlib import Path

import numpy as np

import screen                                   # noqa: F401  (puts Market Lab on the path)
from lab import strategies as L                 # noqa: E402
from lab import swing as S                      # noqa: E402

FILE = Path(__file__).resolve().parent / "data" / "strategies.json"
LOCK = threading.Lock()
MAX_OWN = 50
NAME = re.compile(r"[\w .,&()+%/@-]{3,50}")

# key -> label, kind. Prices are compared with prices only: for selling the chart is turned upside down, where a fixed price means nothing.
_P = lambda **k: {a: (b, "price") for a, b in k.items()}
_N = lambda **k: {a: (b, "number") for a, b in k.items()}
FIELDS = {
    "fx": {**_P(c="Close", o="Open", h="High", l="Low", ema9="EMA 9", ema20="EMA 20", ema21="EMA 21", ema50="EMA 50", ema200="EMA 200", vwap="VWAP of the day", bbu="Upper Bollinger band", bbm="Middle Bollinger band",
                bbl="Lower Bollinger band", dch="20-candle high before", dcl="20-candle low before", st_line="Supertrend line", pdh="Previous day's high", pdl="Previous day's low", swh="Last swing high", swl="Last swing low"),
           **_N(rsi="RSI 14", rsi2="RSI 2", adx="ADX 14")},
    "swing": {**_P(c="Close", o="Open", h="High", l="Low", ema10="EMA 10", ema20="EMA 20", ema50="EMA 50", sma50="SMA 50", sma100="SMA 100", sma200="SMA 200", bbu="Upper Bollinger band", bbl="Lower Bollinger band",
                   hh20="20-day high before", hh55="55-day high before", hh252="52-week high before", ll10="10-day low", ll20="20-day low", stl="Supertrend line"),
              **_N(rsi14="RSI 14", rsi2="RSI 2", adx="ADX 14", roc63="3-month change %", rs63="3-month change against NIFTY %", vol_ratio="Volume ÷ 50-day average", chg="Day's change %", gap="Opening gap %")},
}
OPS = {">": "is above", "<": "is below", "cross_up": "crosses above", "cross_down": "crosses below"}
STOP_BARS = (1, 3, 5, 10, 20)

LOGIC = {
    # forex, intraday
    "PDH breakout": "Close crosses above the previous day's high. Stop under the low of 3 candles.",
    "CPR breakout": "The central pivot range is narrow (under 0.4%) and the close crosses above it. Stop under the range.",
    "Pivot R1 break": "Close crosses above the first pivot resistance. Stop under the low of 3 candles.",
    "Donchian 20": "Close crosses above the high of the last 20 candles. Stop under the low of 6 candles.",
    "Keltner break": "Close crosses above the upper Keltner channel (EMA 20 + 1.5 ATR). Stop at EMA 20.",
    "BB squeeze": "Bollinger bands were inside the Keltner channel (quiet market) and the close breaks above the upper band. Stop at the middle band.",
    "Bull flag": "A strong rise, a short tight pause that keeps most of it, then a close above the pause. Stop under the pause.",
    "Inside bar break": "A candle that fits inside the one before it, then a close above both highs. Stop under the inside candle.",
    "VWAP pullback": "Price dips to VWAP and closes back above it with a rising candle. Stop under the recent low.",
    "VWAP reclaim": "Close crosses from below to above VWAP. Stop under the low of 3 candles.",
    "EMA 40/75 cross": "EMA 40 crosses above EMA 75; meant for 15-minute candles. Stop under the low of 20 candles.",
    "EMA 9/21 cross": "EMA 9 crosses above EMA 21. Stop under the low of 6 candles.",
    "EMA20 pullback": "EMA 20 is above EMA 50, price dips to EMA 20 and closes back above it. Stop under the recent low.",
    "Supertrend flip": "Supertrend turns from down to up. Stop at the Supertrend line. On shares the close must also be above SMA 200.",
    "MACD cross": "MACD crosses above its signal line while price is above EMA 50. Stop under the low of 6 candles.",
    "RSI pullback": "RSI 14 was under 40 and crosses back above 50. Stop under the low of 6 candles.",
    "RSI2 dip": "RSI 2 was under 10, price is above EMA 50 and turns up. Stop 1.5 ATR under the close.",
    "ADX trend": "ADX is above 25 with buyers ahead, and the close crosses back above EMA 9. Stop under the low of 3 candles.",
    "Heikin-Ashi": "The first rising Heikin-Ashi candle without a lower wick. Stop under the low of 3 candles.",
    "VWAP+EMA+RSI": "Price above VWAP, EMA 9 above EMA 21 and RSI crossing above 50. Stop under the low of 6 candles.",
    "Engulfing @EMA": "A rising candle swallows the falling one before it, near EMA 20 or VWAP. Stop under both.",
    "Hammer @VWAP": "A hammer (long lower wick) at VWAP that closes above it. Stop under its low.",
    "3 soldiers": "Three rising candles in a row, each closing higher, above VWAP. Stop under the low of 3 candles.",
    "Morning star": "A big fall, a small pause candle, then a rise past half of the fall. Stop under the three.",
    "Marubozu HOD": "A large candle almost without wicks closes at a new high of the day. Stop under its low.",
    "PDL sweep": "ICT liquidity sweep: price goes under the previous day's low and closes back above it. Stop under the sweep.",
    "BOS": "ICT/SMC break of structure: a decisive close above the last swing high. Stop under the last swing low.",
    "Order block": "After a break of structure, price returns to the last falling candle before the move and closes back above it. Stop under that candle.",
    "FVG retest": "A strong candle leaves a fair value gap; price dips into it and closes back above. Stop under the gap.",
    "BOS 50% pullback": "After a break of structure, price gives back 50 to 62% of the move and turns up. Stop under the start of the move.",
    "Double bottom": "Two swing lows at the same level, then a close above the high between them. Stop under the lows.",
    # shares, daily
    "20-day breakout": "In an uptrend, the close is above the 20-day high. Stop 2 ATR under the close.",
    "55-day breakout (Turtle)": "In an uptrend, the close is above the 55-day high. Stop 2.5 ATR under the close.",
    "52-week high + volume": "New 52-week high on more than 1.5 times normal volume. Stop 2.5 ATR under the close.",
    "Pullback to 20 EMA": "In an uptrend, price touches EMA 20 and closes back above it with a rising day. Stop under the two days' low.",
    "Pullback to 50 SMA": "SMA 50 is above SMA 200, price touches SMA 50 and closes above it with a rising day. Stop under the day's low.",
    "RSI(2) dip": "Above SMA 200, RSI 2 falls under 10. Stop 2.5 ATR under the close.",
    "3 down days in uptrend": "Three lower closes in a row in an uptrend. Stop 2.5 ATR under the close.",
    "Close under lower Bollinger": "Above SMA 200, the close is under the lower Bollinger band. Stop 2.5 ATR under the close.",
    "Volatility squeeze break": "Bollinger bands were at their tightest in 120 days and the close breaks above the upper band, above SMA 200. Stop under SMA 20.",
    "NR7 breakout": "In an uptrend, the day after the narrowest of 7 days closes above that day's high. Stop under its low.",
    "Inside-day breakout": "In an uptrend, a day inside the one before it, then a close above both. Stop under the inside day.",
    "EMA20/SMA50 cross": "Above SMA 200, EMA 20 crosses above SMA 50. Stop 2.5 ATR under the close.",
    "Golden cross": "SMA 50 crosses above SMA 200. Stop 3 ATR under the close.",
    "MACD cross > 0": "In an uptrend, MACD crosses above its signal line above zero. Stop 2.5 ATR under the close.",
    "ADX trend dip-buy": "ADX above 25 in an uptrend; the close comes back above EMA 10. Stop under the 10-day low.",
    "Bullish engulfing @EMA": "In an uptrend, a rising day swallows the falling one before it near EMA 20. Stop under both.",
    "Hammer @MA": "In an uptrend, a hammer at EMA 20 or SMA 50. Stop under its low.",
    "Pocket pivot": "In an uptrend, a rising day whose volume beats every falling day of the last 10. Stop 2 ATR under the close.",
    "Earnings-style gap & go": "Opens more than 3% higher on 2.5 times normal volume and closes above the open and SMA 50. Stop under the day's low.",
    "10 EMA box breakout": "After a run of 10%, 4 to 15 closes in a row on or above the 10 EMA in a box at most 10% deep, then a close above it. Stop under the box; exit at a close under the 10 EMA.",
    "Flat base breakout": "In an uptrend, 25 days at most 15% deep near the 52-week high, then a close above them on 1.5 times the volume. Stop 8% under the base's top, or the 50 SMA if higher.",
    "21/50 EMA cross, then base": "The 21 EMA crosses above the 50 after a fall of 20%, the price gains 8%, rests 15 days and breaks out on 1.5 times the volume. Stop under the base, at most 8%.",
    "Pullback to 21 EMA after a run": "In an uptrend, a run of 15%, a quiet dip that holds the 21 EMA, then a close above the day before. Stop under the dip.",
    "IPO base": "In the first 120 sessions after listing, 8 or more without a new high, then a close above the highest price so far on higher volume. Stop under the base.",
    "VCP tightening break": "Near the 52-week high, 10 quiet days, then a close above them on higher volume, in an uptrend. Stop under the 10 days.",
    "RS leader dip-buy": "A share over 15% ahead of NIFTY in 3 months closes back above EMA 10, in an uptrend. Stop under the 10-day low.",
}
LOGIC_SWING = {"Bull flag": "Up more than 12% in 10 days, a 5-day pause narrower than 2 ATR, then a close above it, above SMA 50. Stop under the pause."}


def own():
    try:
        return json.loads(FILE.read_text())
    except (OSError, ValueError):
        return []


def version():
    return FILE.stat().st_mtime if FILE.exists() else 0


def check(d):
    """A strategy the user typed, or a RuntimeError with the reason."""
    if not isinstance(d, dict):
        raise RuntimeError("Not a strategy")
    name, market, conds, stop = str(d.get("name", "")).strip(), d.get("market"), d.get("conditions"), d.get("stop")
    if not NAME.fullmatch(name):
        raise RuntimeError("Give it a name of 3 to 50 letters")
    if market not in FIELDS:
        raise RuntimeError("Choose forex or swing")
    if name in builtin(market):
        raise RuntimeError(f"“{name}” is a built-in strategy. Choose another name")
    if not isinstance(conds, list) or not 1 <= len(conds) <= 8:
        raise RuntimeError("Use 1 to 8 conditions")
    out = []
    for c in conds:
        left, op, right = (c or {}).get("left"), (c or {}).get("op"), (c or {}).get("right")
        f = FIELDS[market]
        if left not in f or op not in OPS:
            raise RuntimeError("A condition is incomplete")
        if f[left][1] == "price":
            if right not in f or f[right][1] != "price" or right == left:
                raise RuntimeError(f"{f[left][0]} must be compared with another price")
        elif isinstance(right, bool) or not isinstance(right, (int, float)) or not np.isfinite(right) or abs(right) > 10000:
            raise RuntimeError(f"{f[left][0]} must be compared with a number")
        out.append({"left": left, "op": op, "right": right})
    kind, x = (stop or {}).get("kind"), (stop or {}).get("x")
    if kind == "atr" and isinstance(x, (int, float)) and 0.5 <= x <= 10 or kind == "low" and x in STOP_BARS:
        return {"name": name, "market": market, "conditions": out, "stop": {"kind": kind, "x": x}}
    raise RuntimeError("Choose a stop: 0.5 to 10 ATR, or the low of a few candles")


def save(d):
    s = check(d)
    with LOCK:
        have = own()
        if any(x["name"].lower() == s["name"].lower() and x["market"] == s["market"] and x["id"] != d.get("id") for x in have):
            raise RuntimeError("You already have a strategy with this name")
        s["id"] = d["id"] if any(x["id"] == d.get("id") for x in have) else uuid.uuid4().hex[:8]
        have = [s if x["id"] == s["id"] else x for x in have] if any(x["id"] == s["id"] for x in have) else [*have, s]
        if len(have) > MAX_OWN:
            raise RuntimeError(f"At most {MAX_OWN} own strategies")
        _write(have)
    return s


def remove(i):
    with LOCK:
        _write([x for x in own() if x["id"] != i])


def _write(rows):
    FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = FILE.with_suffix(".new")
    tmp.write_text(json.dumps(rows))
    tmp.replace(FILE)


def compile_(s):
    """fn(f) -> (signal, stop), like Market Lab's own. RSI turns over by itself when the chart is mirrored for selling."""
    def value(f, k):
        return f["v"] / f["vavg"] if k == "vol_ratio" else np.asarray(f[k], float)

    def fn(f):
        ok = np.ones(f["n"], bool)
        with np.errstate(invalid="ignore", divide="ignore"):
            for c in s["conditions"]:
                a = value(f, c["left"])
                b = value(f, c["right"]) if isinstance(c["right"], str) else np.full(f["n"], float(c["right"]))
                if c["op"] == ">":
                    ok &= a > b
                elif c["op"] == "<":
                    ok &= a < b
                elif c["op"] == "cross_up":
                    ok &= (a > b) & (L.shift(a) <= L.shift(b))
                else:
                    ok &= (a < b) & (L.shift(a) >= L.shift(b))
        x = s["stop"]["x"]
        low = lambda n: np.lib.stride_tricks.sliding_window_view(np.r_[np.full(n - 1, np.inf), f["l"]], n).min(axis=1)
        return ok, f["c"] - x * f["atr"] if s["stop"]["kind"] == "atr" else low(int(x)) - 0.1 * f["atr"]
    return fn


def builtin(market):
    import fx
    return {k: v for k, v in fx.STRATS.items()} if market == "fx" else {k: v for k, (v, _) in S.STRATS.items()}


def strategies(market):
    """Name -> function, the user's own last."""
    return {**builtin(market), **{s["name"]: compile_(s) for s in own() if s["market"] == market}}


def words(s):
    f = FIELDS[s["market"]]
    parts = [f"{f[c['left']][0]} {OPS[c['op']]} {f[c['right']][0] if isinstance(c['right'], str) else format(c['right'], 'g')}" for c in s["conditions"]]
    st = s["stop"]
    return f"{' and '.join(parts)}. Stop {format(st['x'], 'g')} ATR under the close." if st["kind"] == "atr" else f"{' and '.join(parts)}. Stop under the low of {st['x']} candle{'s' if st['x'] > 1 else ''}."


def listing():
    from lab import playbook
    rows = [{"id": None, "name": name, "market": "fx", "logic": text, "code": "\n\n".join(inspect.getsource(f) for f in (fn, getattr(fn, "entry", None)) if f), "playbook": True} for name, (fn, text) in playbook.SETUPS.items()]
    for market in FIELDS:
        for name, fn in builtin(market).items():
            text = (LOGIC_SWING.get(name) if market == "swing" else None) or LOGIC.get(name) or (fn.__doc__ or "").strip()
            rows.append({"id": None, "name": name, "market": market, "logic": text, "code": inspect.getsource(fn)})
    rows += [{**s, "logic": words(s), "code": None} for s in own()]
    return {"strategies": rows, "fields": {m: [{"key": k, "label": a, "kind": b} for k, (a, b) in f.items()] for m, f in FIELDS.items()}, "ops": OPS, "stop_bars": STOP_BARS,
            "notes": {"fx": "Buys only in a rising daily trend. For selling, the same rules run on the chart turned upside down in a falling one.", "swing": "Buys only: delivery shares cannot be sold short."}}
