"""Forex: the local pair list, candles copied from MetaTrader 5, and Market Lab's strategies and smart-money reader on them."""
import json
import os
import re
import select
import subprocess
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd

import rules
import screen                                   # noqa: F401  (puts Market Lab on the path)
from lab import engine as E                     # noqa: E402
from lab import features as F                   # noqa: E402
from lab.strategies import STRATEGIES           # noqa: E402
from sm import smc                              # noqa: E402

HERE = Path(__file__).resolve().parent
ROOT = Path(os.environ.get("DESK_FX_DATA", HERE / "data" / "fx"))
PAIRS = json.loads((HERE / "pairs.json").read_text())
BY_SYM = {p["sym"]: p for p in PAIRS}
TFS = {"1m": 1, "5m": 5, "15m": 15, "60m": 60, "4h": 240}
# MetaTrader stamps candles with the broker's clock, whose midnight is the New York close: a forex day.
SERVER_TZ = "EET"
# These need a stock exchange's opening bell, or an index to compare with.
NOT_FX = {"ORB 15m", "ORB 30m", "NR7 + ORB", "ORB+VWAP+RVOL", "Gap & go", "Opening drive", "Afternoon HOD", "OR-low sweep", "RS pullback"}
STRATS = {k: v for k, v in STRATEGIES.items() if k not in NOT_FX}
HOLD = 48               # candles; a trade that reached neither stop nor target closes there
TARGET_R = 2
RECENT = 3              # closed candles in which a signal still counts as new
MIN_TRADES = 20

smc._day = lambda idx: pd.Index(idx.tz_convert(SERVER_TZ).date)      # previous day's high and low by the forex day, not the Indian one


def load(sym, tf):
    """Candles on the broker's clock. The last one is still forming."""
    p = ROOT / tf / f"{sym}.csv"
    if sym not in BY_SYM or not p.exists():
        return None
    d = pd.read_csv(p)
    d.index = pd.to_datetime(d.pop("time"), unit="s").dt.tz_localize(SERVER_TZ, ambiguous="NaT", nonexistent="NaT")
    return d[d.index.notna() & ~d.index.duplicated(keep="last")]


def meta():
    try:
        return json.loads((ROOT / "meta.json").read_text())
    except (OSError, ValueError):
        return None


def digits(sym):
    m = (meta() or {}).get("pairs", {}).get(sym)
    return m["digits"] if m else BY_SYM[sym]["digits"]


def pip(sym):
    """The last digit of a 5- or 3-digit price is a tenth of a pip. A pip of gold is $0.10, as traders count it."""
    if sym == "XAUUSD":
        return 0.1
    dg = digits(sym)
    return 10.0 ** -(dg - 1 if dg in (3, 5) else dg)


def contract(sym):
    """Units in one lot: the broker's own figure once a sync has read it, else the usual one."""
    m = (meta() or {}).get("pairs", {}).get(sym, {})
    return m.get("contract") or {"XAU": 100, "XAG": 5000}.get(BY_SYM[sym]["base"], 100_000)


def pip_usd(sym):
    """Dollars one pip is worth on one lot, at the newest rate. None while the candles of that rate are missing."""
    try:
        return round(pip(sym) * contract(sym) * usd_rate(sym)(time.time()), 4)
    except RuntimeError:
        return None


def usd_rate(sym):
    """fn(time) -> dollars for one unit of the pair's second currency, from that day's close."""
    q = BY_SYM[sym]["quote"]
    if q == "USD":
        return lambda t: 1.0
    for name, turn in ((q + "USD", False), ("USD" + q, True)):
        d = load(name, "1d")
        if d is not None and len(d):
            ts, c = d.index.as_unit("s").asi8, d["close"].values
            return lambda t: float((1 / c if turn else c)[max(0, np.searchsorted(ts, t, "right") - 1)])
    raise RuntimeError(f"No {q} to dollar candles yet. Sync with MetaTrader first.")


def frames(sym, tf):
    """The strategy features of the closed candles, and of their mirror image for selling."""
    d, daily = load(sym, tf), load(sym, "1d")
    if d is None or daily is None or len(d) < 300:
        return None
    d, daily = d.iloc[:-1], daily.copy()
    daily.index = daily.index.tz_localize(None)
    return d, F.build(d, daily, TFS[tf]), F.build(F.mirror(d), F.mirror(daily), TFS[tf], None, -1)


def simulate(g, sig, stop, ts, side, cost_of, rr, hold, warm=60, gain=None, max_cost=0.5, trail=None):
    """One side's trades: in at the next open, out at the stop, at the target or after `hold` candles, one at a time.
    cost_of(candle, entry) is the cost of a round trip in price. `gain` is a target at a fixed distance instead of rr times the risk.
    `trail`: "entry" moves the stop to the entry once the trade was 1R ahead; an array is the distance the stop keeps under the best price so far.
    A stop moves when a candle closes and counts from the next one."""
    n, out, busy = g["n"], [], -1
    for i in np.nonzero(np.asarray(sig, bool))[0]:
        if i <= busy or i < warm or not np.isfinite(stop[i]):
            continue
        fresh = i == n - 1
        e = g["c"][i] if fresh else g["o"][i + 1]
        r = e - stop[i]
        cost = cost_of(i, abs(e)) / r if r > 0 else np.inf
        if r <= 0 or cost > max_cost:            # a stop so near that the cost is half the risk is no trade
            continue
        goal = e + (gain or rr * r)
        t = {"side": side, "i": int(i), "t_in": int(ts[i] if fresh else ts[i + 1]), "p_in": abs(float(e)), "stop": abs(float(stop[i])), "target": abs(float(goal)), "cost_r": float(cost)}
        if fresh:
            out.append({**t, "status": "SIGNAL"})
            continue
        end = min(n - 1, i + hold)
        o, h, l = g["o"], g["h"], g["l"]
        status, j, px, at, best = "OPEN" if end < i + hold else "CLOSED", end, g["c"][end], stop[i], e
        for k in range(i + 1, end + 1):
            if l[k] <= at:                       # stop first when one candle holds both; a gap fills at the open
                status, j, px = "CLOSED", k, min(at, o[k])
                break
            if h[k] >= goal:
                status, j, px = "CLOSED", k, goal
                break
            if trail is not None:
                best = max(best, h[k])
                at = max(at, best - trail[k] if not isinstance(trail, str) else e if best - e >= r else at)
        busy = j
        t["status"] = status
        t["R"] = float((px - e) / r - cost)
        if status == "CLOSED":
            t.update(t_out=int(ts[j]), p_out=abs(float(px)), days=int(j - i))
        out.append(t)
    return out


def trades(d, f, fm, strat, point, rr=TARGET_R, hold=HOLD, only=0, spread=None, sl=None, tp=None):
    """Every trade of one strategy, both ways or `only` 1 (buy) or -1 (sell), in the daily trend's direction, with the spread paid.
    spread, sl (stop) and tp (target) are distances in price that replace the recorded spread and the strategy's own levels."""
    fn = STRATS.get(strat) or rules.strategies("fx")[strat]
    ts, out = d.index.as_unit("s").asi8, []
    paid = d["spread"].values * point if spread is None else np.full(len(d), spread)
    for side, g in ((1, f), (-1, fm)):
        if only == -side:
            continue
        sig, stop = fn(g)
        if sl:
            stop = np.r_[g["o"][1:], g["c"][-1]] - sl            # from the entry: the next open, or this close when it is the last
        out += simulate(g, np.asarray(sig, bool) & g["dup"], stop, ts, side, lambda i, _: paid[i], rr, hold, gain=tp, max_cost=np.inf if sl else 0.5)
    return sorted(out, key=lambda t: t["t_in"])


def summary(ts):
    rs = np.array([t["R"] for t in ts if t["status"] == "CLOSED"])
    if len(rs) < MIN_TRADES:
        return {"n": len(rs), "win": None, "avgR": None, "totR": round(float(rs.sum()), 1), "pf": None, "dd": None}
    curve = np.r_[0, rs.cumsum()]
    lost = -rs[rs < 0].sum()
    return {"n": len(rs), "win": round(float((rs > 0).mean() * 100), 1), "avgR": round(float(rs.mean()), 2), "totR": round(float(rs.sum()), 1),
            "pf": round(float(rs[rs > 0].sum() / lost), 2) if lost > 0 else None, "dd": round(float((np.maximum.accumulate(curve) - curve).max()), 1)}


FAV = "favourites.json"


def favourites():
    """The pairs the user starred, or None when none were ever saved. They are copied, scanned and shown first."""
    try:
        return [s for s in json.loads((ROOT / FAV).read_text()) if s in BY_SYM]
    except (OSError, ValueError):
        return None


def save_favourites(syms):
    syms = [s for s in dict.fromkeys(syms) if s in BY_SYM]
    ROOT.mkdir(parents=True, exist_ok=True)
    new = ROOT / (FAV + ".new")
    new.write_text(json.dumps(syms))
    new.replace(ROOT / FAV)
    return syms


def point_of(sym):
    return 10.0 ** -digits(sym)


def scan_pair(args):
    sym, tf = args
    x = frames(sym, tf)
    if x is None:
        return None
    d, f, fm = x
    dg, i = digits(sym), f["n"] - 1
    c = f["c"]
    day = load(sym, "1d")["close"].values
    sigs = []
    for s in rules.strategies("fx"):
        ts = trades(d, f, fm, s, point_of(sym))
        live = next((t for t in reversed(ts) if t["status"] != "CLOSED" and t["i"] > i - RECENT), None)
        if live:
            sigs.append({"strat": s, "side": live["side"], "ago": i - live["i"], "status": live["status"], **{k: round(live[k], dg) for k in ("p_in", "stop", "target")},
                         "cost_r": round(live["cost_r"], 2), "past": summary(ts)})
    p = BY_SYM[sym]
    back = lambda k: round(float((day[-1] / day[-1 - k] - 1) * 100), 2) if len(day) > k else None
    return {"sym": sym, "base": p["base"], "quote": p["quote"], "group": p["group"], "digits": dg, "pip": pip(sym), "pip_usd": pip_usd(sym), "price": round(float(day[-1]), dg), "d1": back(1), "w1": back(5), "m1": back(21),
            "trend": 1 if f["dup"][i] else -1 if fm["dup"][i] else 0, "rsi": round(float(f["rsi"][i]), 1), "adx": round(float(f["adx"][i]), 1),
            "range_pct": round(float(f["datr_pct"][i]), 2) if np.isfinite(f["datr_pct"][i]) else None, "spread_pct": round(float(d["spread"].iloc[-1] * point_of(sym) / c[i] * 100), 4),
            "spark": [round(float(v), dg) for v in day[-60:]], "last": int(d.index[-1].timestamp()), "signals": sorted(sigs, key=lambda s: -(s["past"]["avgR"] if s["past"]["avgR"] is not None else -9))}


def strength(rows, key):
    """Each currency's average move against the others it is paired with here."""
    got = {}
    for r in rows:
        if r["group"] in ("Major", "Cross") and r[key] is not None:
            got.setdefault(r["base"], []).append(r[key])
            got.setdefault(r["quote"], []).append(-r[key])
    return {k: round(sum(v) / len(v), 2) for k, v in got.items()}


_scans, _lock = {}, threading.Lock()


def scan(tf):
    m = meta()
    with _lock:
        state = (m and m["synced"], rules.version())
        key = (tf, *state)
        if key not in _scans:
            have = [p["sym"] for p in PAIRS if (ROOT / tf / f"{p['sym']}.csv").exists()]
            with ProcessPoolExecutor(4) as ex:
                rows = [r for r in ex.map(scan_pair, [(s, tf) for s in have]) if r]
            for k in [k for k in _scans if k[1:] != state]:
                del _scans[k]
            _scans[key] = {"tf": tf, "rows": rows, "strategies": list(rules.strategies("fx")), "strength": {k: strength(rows, k) for k in ("d1", "w1", "m1")},
                           "rules": {"hold": HOLD, "target_r": TARGET_R, "recent": RECENT, "min_trades": MIN_TRADES}}
        return {**_scans[key], "pairs": [{k: p[k] for k in ("sym", "base", "quote", "group")} for p in PAIRS], "absent": (m or {}).get("absent", []), "meta": info(m)}


def info(m):
    return {"source": f"MetaTrader 5 · {m['server']}" if m else "MetaTrader 5", "asOf": m and m["synced"], "state": "delayed", "stale": False, "reason": None}


PRICES = {"lo", "hi", "left", "level", "price", "atr", "pdh", "pdl", "pdc", "value", "vwap"}


def unscale(x, k, dg):
    """smc.read rounds to two decimals, so it is given prices times k; this turns its prices back."""
    if isinstance(x, list):
        return [unscale(v, k, dg) for v in x]
    if isinstance(x, dict):
        return {a: round(v / k, dg) if a in PRICES and isinstance(v, (int, float)) else unscale(v, k, dg) for a, v in x.items()}
    return x


PARTNER = {a: b for x, y in (("EURUSD", "GBPUSD"), ("AUDUSD", "NZDUSD"), ("XAUUSD", "XAGUSD"), ("EURJPY", "GBPJPY")) for a, b in ((x, y), (y, x))}     # they move together


def chart(sym, tf):
    """The levels are read from this candle length's own candles, copied again just before if MetaTrader is open."""
    problem = fresh(sym, tf)
    d, daily = load(sym, tf), load(sym, "1d")
    if d is None or daily is None:
        raise RuntimeError(f"No {tf} candles of {sym} yet. " + ("Open MetaTrader 5 and log in to copy them." if problem == "mt5-closed" else "Sync with MetaTrader first."))
    copied = (ROOT / tf / f"{sym}.csv").stat().st_mtime
    dg = digits(sym)
    d = d.iloc[-1500:]
    k = 10.0 ** max(0, dg - 2)
    big = lambda x: x[["open", "high", "low", "close"]] * k
    rd = smc.read(big(d).assign(volume=d["volume"]), daily=big(daily), forming=True, other=load(PARTNER[sym], tf) if sym in PARTNER else None)
    if rd:
        rd = unscale(rd, k, dg)
        for x in ("or_hi", "or_lo"):
            rd["liquidity"].pop(x, None)             # the first 15 minutes of an Indian session
    day = daily["close"]
    return {"sym": sym, "tf": tf, "digits": dg, "pip": pip(sym), "pip_usd": pip_usd(sym), "ltp": float(d["close"].iloc[-1]), "prev": float(day.iloc[-2]), "meta": {**info(meta()), "asOf": copied, "reason": problem},
            "candles": [{"time": int(t.timestamp()), "open": r.open, "high": r.high, "low": r.low, "close": r.close, "volume": r.volume} for t, r in zip(d.index, d.itertuples())], "read": rd}


def pair_trades(sym, tf, strat):
    import backtest                             # both need this module first
    import play
    dg = digits(sym)
    if strat in play.NAMES:                     # they always read 5-minute candles, whatever the chart shows
        play.need(sym)
        ts, start = play.trades(sym, strat), 0
    else:
        x = frames(sym, tf)
        if x is None or strat not in rules.strategies("fx"):
            raise RuntimeError(f"No candles of {sym} yet" if x is None else "Unknown strategy")
        ts, start = trades(*x, strat, point_of(sym)), int(x[0].index[0].timestamp())
    ts = backtest.in_money([{**t, "sym": sym} for t in ts], 1)
    done = sorted((t for t in ts if t["status"] == "CLOSED"), key=lambda t: t["t_out"])
    return {"sym": sym, "tf": tf, "strat": strat, "trades": [backtest.shown(t, dg) for t in ts], "summary": summary(ts), "cash": backtest.cash(done) if done else None, "from": start}


# ── the bridge ──
WINE = os.environ.get("MT5_WINE", "/Applications/MetaTrader 5.app/Contents/SharedSupport/wine/bin/wine64")
PREFIX = os.environ.get("MT5_WINEPREFIX", str(Path.home() / "Library/Application Support/net.metaquotes.wine.metatrader5"))
PY = HERE / ".mt5" / "python" / "python.exe"
STALLED = 300           # seconds without a finished pair
SYNC = {"running": False, "problem": None, "done": 0, "total": 0}
BRIDGE = os.environ.get("MT5_BRIDGE_URL", "").rstrip("/")            # in Docker: the daemon mt5_bridge.py on the computer that has MetaTrader
NO_BRIDGE = "mt5-bridge-off"


def wine():
    """MetaTrader's Wine, looked up at every use because an update replaces it: "wine64" up to Wine 10, "wine" since 11."""
    return next((p for p in (WINE, WINE.removesuffix("64")) if Path(p).exists()), None)


def _bridge(path, post=False, **q):
    """The bridge's answer, or None when it does not answer."""
    try:
        with urllib.request.urlopen(f"{BRIDGE}/{path}?{urllib.parse.urlencode(q)}", b"" if post else None, timeout=(LONG_ANSWER if q.get("what") == "long" else ANSWER) + 10) as r:
            return json.load(r)
    except (OSError, ValueError):
        return None


def _bridge_state(path, post=False):
    got = _bridge(path, post) or {"open": False, "installed": True, "running": False, "problem": NO_BRIDGE, "done": 0, "total": 0}
    SYNC.update({k: got[k] for k in SYNC})
    m = meta()                                   # what this container can read counts, not what the bridge sees
    return {**got, "synced": m and m["synced"], "server": m and m["server"], "pairs": len(m["pairs"]) if m else 0, "of": len(PAIRS)}


def terminal_open():
    return subprocess.run(["pgrep", "-f", r"terminal64\.exe"], capture_output=True).returncode == 0


def bridge():
    if BRIDGE:
        return _bridge_state("bridge")
    m = meta()
    return {"open": terminal_open(), "installed": PY.exists() and bool(wine()), "synced": m and m["synced"], "server": m and m["server"], "pairs": len(m["pairs"]) if m else 0, "of": len(PAIRS), **SYNC}


LIVE = {"proc": None, "timer": None, "retry": 0}
_live_lock = threading.Lock()
IDLE = 90               # seconds without an open chart after which its reader ends
ANSWER = 25             # seconds for one answer; the first one includes starting Python and fetching history
LONG_ANSWER = 75        # the same for two years of candles


def _end_live():
    p, LIVE["proc"] = LIVE["proc"], None
    if p:
        p.stdin.close()             # it says goodbye to MetaTrader by itself
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()


def _idle():
    with _live_lock:
        _end_live()


def ask(sym, tf, *more):
    """One question to the reader of open charts: its answer, and why there is none."""
    if BRIDGE:
        a = _bridge("ask", sym=sym, tf=tf, **({"what": more[0]} if more else {}))
        return (a["got"], a["problem"]) if a else (None, NO_BRIDGE)
    if not PY.exists() or not wine():
        return None, "mt5-not-set-up"
    if not terminal_open():
        return None, "mt5-closed"
    name = (meta() or {}).get("pairs", {}).get(sym, {}).get("broker")
    if not name:
        return None, "not-synced"
    with _live_lock:
        if time.time() < LIVE["retry"]:
            return None, "mt5-no-answer"
        if LIVE["timer"]:
            LIVE["timer"].cancel()
        try:
            if not LIVE["proc"] or LIVE["proc"].poll() is not None:
                LIVE["proc"] = subprocess.Popen([wine(), str(PY), str(HERE / "mt5_sync.py"), "live", str(ROOT)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=0,
                                                env={**os.environ, "WINEPREFIX": PREFIX, "WINEDEBUG": "-all"})
            p = LIVE["proc"]
            p.stdin.write((json.dumps([sym, name, tf, *more]) + "\n").encode())
            got = p.stdout.readline().strip() if select.select([p.stdout], [], [], LONG_ANSWER if more == ("long",) else ANSWER)[0] else b""
        except OSError:
            got = b""
        if not got:
            if LIVE["proc"]:
                LIVE["proc"].kill()
            LIVE.update(proc=None, retry=time.time() + 60)
            return None, "mt5-no-answer"
        LIVE["timer"] = threading.Timer(IDLE, _idle)
        LIVE["timer"].daemon = True
        LIVE["timer"].start()
        return (None, "mt5-no-answer") if got == b"none" else (got, None)


def fresh(sym, tf):
    """Copy the candles of one open chart. Returns why that was not possible, or None."""
    return ask(sym, tf)[1]


def live(sym, tf):
    """The newest price and the last two candles, straight from MetaTrader: cheap enough for every two seconds."""
    got, problem = ask(sym, tf, "tick")
    if problem:
        return {"reason": problem, "at": None, "bid": None, "ask": None, "candles": []}
    t = json.loads(got)
    now, *at = pd.to_datetime([t["at"], *(c[0] for c in t["bars"])], unit="s").tz_localize(SERVER_TZ, ambiguous="NaT", nonexistent="NaT")
    return {"reason": None, "at": None if now is pd.NaT else int(now.timestamp()), "bid": t["bid"], "ask": t["ask"], "candles": [{"time": int(i.timestamp()), **dict(zip(("open", "high", "low", "close", "volume"), c[1:]))} for i, c in zip(at, t["bars"]) if i is not pd.NaT]}


def _sync():
    try:
        p = subprocess.Popen([wine(), str(PY), str(HERE / "mt5_sync.py"), str(HERE / "pairs.json"), str(ROOT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                             env={**os.environ, "WINEPREFIX": PREFIX, "WINEDEBUG": "-all"})
        last, stalled = "", threading.Event()
        stop = lambda: (stalled.set(), p.kill())
        timer = threading.Timer(STALLED, stop)
        timer.start()
        for line in p.stdout:
            last = line.strip() or last
            if re.fullmatch(r"\d+/\d+", last):
                SYNC["done"], SYNC["total"] = map(int, last.split("/"))
                timer.cancel()
                timer = threading.Timer(STALLED, stop)
                timer.start()
        code = p.wait()
        timer.cancel()
        if stalled.is_set():
            SYNC["problem"] = "MetaTrader stopped sending candles. The pairs copied so far are kept; sync again to go on."
        elif code:
            SYNC["problem"] = (last or "MetaTrader gave no answer")[:200]
    except Exception as e:
        SYNC["problem"] = str(e)[:200]
    finally:
        SYNC["running"] = False


def sync():
    """Copy fresh candles, only from a MetaTrader the user has open: opening it would also start the robots on its charts."""
    if BRIDGE:
        return _bridge_state("sync", post=True)
    with _lock:
        if not SYNC["running"]:
            if not PY.exists() or not wine():
                SYNC["problem"] = "mt5-not-set-up"
            elif not terminal_open():
                SYNC["problem"] = "mt5-closed"
            else:
                SYNC.update(running=True, problem=None, done=0, total=0)
                ROOT.mkdir(parents=True, exist_ok=True)
                threading.Thread(target=_sync, daemon=True).start()
    return bridge()
