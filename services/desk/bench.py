"""Every forex strategy on one pair over the last two years, candle length by candle length, with the user's own stop and trailing stop."""
import threading
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import backtest
import fx
import play
import rules
from lab import features as F
from lab import playbook as P

TFS = {"1m": 1, "5m": 5, "15m": 15, "30m": 30, "60m": 60, "4h": 240, "1d": 1440}
YEARS = 2 * 365 * 86400
STALE = 86400           # seconds after which a pair's candles are copied again: results with other settings must stand on the same candles
PART, WARM = 100_000, 20_000         # candles one process reads at a time, and those before them that only settle its averages
WHOLE, AROUND = 60_000, 20_000       # a chart gets all candles up to WHOLE, else AROUND of them near the chosen trade
WORKERS = 4
PLAY_TF = "5m"          # the playbook's setups enter on 5-minute candles only
_lock, _found, _rows = threading.Lock(), {}, {}


def file(sym, tf):
    return fx.ROOT / ("1d" if tf == "1d" else f"long/{tf}") / f"{sym}.csv"


def fresh(sym, tf):
    """Copies the two years when they are missing or a day old. Why that was not possible, or None."""
    if sym not in fx.BY_SYM:
        raise RuntimeError("Unknown pair")
    p = file(sym, tf)
    if p.exists() and time.time() - p.stat().st_mtime < STALE:
        return None
    problem = fx.ask(sym, tf, *([] if tf == "1d" else ["long"]))[1]
    if not p.exists():
        raise RuntimeError(f"No {tf} candles of {sym} yet. " + ("Open MetaTrader 5 and log in to copy two years of them." if problem in ("mt5-closed", None) else
                           "The MetaTrader daemon is not running (npm run desk:bridge)." if problem == fx.NO_BRIDGE else "MetaTrader is still loading them. Try again in a minute."))
    return problem


def load(sym, tf):
    """Closed candles; the daily file also has the one still forming."""
    if tf == "1d":
        return fx.load(sym, "1d").iloc[:-1]
    return fx.load(sym, f"long/{tf}")


def _signals(args):
    """Where each strategy fires in candles a to b, and its own stop there: {side: {strategy: (candles, stops)}}, and the ATR of a to b."""
    sym, tf, a, b = args
    first = max(0, a - WARM)
    d, daily = load(sym, tf).iloc[first:b], fx.load(sym, "1d")
    daily.index = daily.index.tz_localize(None)
    out, atr = {}, None
    for side in (1, -1):
        g = F.build(d if side > 0 else F.mirror(d), daily if side > 0 else F.mirror(daily), TFS[tf], None, side)
        atr = g["atr"]
        if tf == "1d":
            g.pop("vwap")                        # a day's VWAP says nothing about daily candles: rules that read it are left out
        out[side] = {}
        for name, fn in rules.strategies("fx").items():
            try:
                sig, stop = fn(g)
            except KeyError:
                continue
            stop = np.broadcast_to(stop, len(d))
            i = np.nonzero(np.asarray(sig, bool) & g["dup"] & np.isfinite(stop))[0]
            i = i[i >= a - first]
            out[side][name] = i + first, stop[i]
    return out, atr[a - first:]


def found(sym, tf, pool):
    """The candles and every strategy's signals, kept so that another stop needs no new search."""
    p = file(sym, tf)
    key = (sym, tf, p.stat().st_mtime, rules.version())
    if key not in _found:
        d = load(sym, tf)
        n = len(d)
        if n < 300:
            raise RuntimeError(f"Too few {tf} candles of {sym}")
        parts = list(pool.map(_signals, [(sym, tf, a, min(n, a + PART)) for a in range(0, n, PART)]))
        sig = {side: {name: tuple(np.concatenate([q[0][side][name][k] for q in parts]) for k in (0, 1)) for name in parts[0][0][side]} for side in (1, -1)}
        while len(_found) >= len(TFS):           # one pair at all lengths
            del _found[next(iter(_found))]
        x = {"ts": d.index.as_unit("s").asi8, "spread": d["spread"].values * fx.point_of(sym), "atr": np.concatenate([q[1] for q in parts]), **{k[0]: d[k].values.astype(float) for k in ("open", "high", "low", "close")}}
        _found[key] = x, sig
    return _found[key]


def distance(sym, ts, value, unit, lots):
    """`value` pips, or the price move that loses `value` dollars with these lots at the rate of the day before each candle."""
    if unit == "pips":
        return np.full(len(ts), value * fx.pip(sym))
    days, at = np.unique(ts // 86400, return_inverse=True)
    rate = fx.usd_rate(sym)
    return value / (fx.contract(sym) * lots * np.array([rate((d - 1) * 86400) for d in days]))[at]


def exits(sym, ts, atr, q):
    """The user's stop and trailing stop as fx.simulate and playbook.follow take them; None is the strategy's own."""
    trail = {"none": None, "entry": "entry"}.get(q["trail"], q["by"] * (atr if q["trail"] == "atr" else fx.pip(sym)))
    if isinstance(trail, float):
        trail = np.full(len(ts), trail)
    return distance(sym, ts, q["sl"], q["unit"], q["lots"]) if q["sl"] else None, trail


def _trades(args):
    """{strategy: trades} of some strategies, from their signals."""
    sym, x, sig, q, start = args
    ts, n = x["ts"], len(x["ts"])
    sl, trail = exits(sym, ts, x["atr"], q)
    paid = x["spread"] if q["spread"] is None else np.full(n, q["spread"] * fx.pip(sym))
    out = {}
    for side in (1, -1):
        if q["only"] == -side:
            continue
        g = {"n": n, **({k: x[k] for k in "ohlc"} if side > 0 else {"o": -x["o"], "h": -x["l"], "l": -x["h"], "c": -x["c"]})}
        opens = np.r_[g["o"][1:], g["c"][-1]]
        for name, (i, own) in sig[side].items():
            fires, stop = np.zeros(n, bool), np.full(n, np.nan)
            fires[i], stop[i] = ts[i] >= start, own if sl is None else opens[i] - sl[i]
            out.setdefault(name, []).extend(fx.simulate(g, fires, stop, ts, side, lambda i, _: paid[i], fx.TARGET_R, fx.HOLD, max_cost=0.5 if sl is None else np.inf, trail=trail))
    return out


def _play(args):
    """The same for the playbook's setups on one side. Their targets are their own."""
    sym, side, names, q, start = args
    d = load(sym, PLAY_TF)
    d["spread"] = d["spread"] * fx.point_of(sym) if q["spread"] is None else q["spread"] * fx.pip(sym)
    d.attrs["pip"] = play.scalp_pip(sym)
    x = P.build(d, side)
    sl, trail = exits(sym, x["t"], x["atr"], q)
    return {name: [t for t in play.told(sym, side, x, name, sl=sl, trail=trail) if t["t_in"] >= start] for name in names}


def _money(args):
    fn, a = args
    return {name: backtest.in_money([{**t, "sym": a[0]} for t in ts], a[3]["lots"]) for name, ts in fn(a).items()}


def trades(sym, tf, q, only=None):
    """{strategy: its trades of the last two years in time order}, the candles' first and last time. `only`: this strategy alone."""
    with ProcessPoolExecutor(WORKERS) as pool:
        x, sig = found(sym, tf, pool)
        end = int(x["ts"][-1])
        start = end - YEARS
        names = [n for n in sig[1] if only in (None, n)]
        setups = [n for n in play.NAMES if only in (None, n)] if tf == PLAY_TF and sym in play.SYMS else []
        size = max(1, -(-len(names) // WORKERS))
        jobs = [(_trades, (sym, x, {s: {n: sig[s][n] for n in names[k:k + size]} for s in (1, -1)}, q, start)) for k in range(0, len(names), size)]
        jobs += [(_play, (sym, side, setups, q, start)) for side in (1, -1) if setups and q["only"] != -side]
        out = {n: [] for n in [*setups, *names]}
        for got in pool.map(_money, jobs):
            for name, ts in got.items():
                out[name] += ts
    return {n: sorted(ts, key=lambda t: t["t_in"]) for n, ts in out.items()}, max(start, int(x["ts"][0])), end


def row(name, ts):
    done = sorted((t for t in ts if t["status"] == "CLOSED"), key=lambda t: t["t_out"])
    won = int(sum(t["usd"] > 0 for t in done))   # numpy numbers from the playbook cannot be sent
    s = fx.summary(done)
    c = backtest.cash(done) if done else {"net": 0, "pips": 0, "pf": None, "dd": 0, "worst": None}
    return {"strat": name, "n": len(done), "won": won, "lost": len(done) - won, "open": sum(t["status"] == "OPEN" for t in ts), "usd": c["net"], "avgR": s["avgR"], **{k: c[k] for k in ("pips", "pf", "dd", "worst")}}


def compare(sym, tf, **q):
    """Every strategy on this candle length: trades, won, lost and the money."""
    with _lock:                                  # one length at a time: each uses all workers
        problem = fresh(sym, tf)
        key = (sym, tf, file(sym, tf).stat().st_mtime, rules.version(), *q.values())
        if key not in _rows:
            got, start, end = trades(sym, tf, q)
            if len(_rows) > 100:
                _rows.clear()
            _rows[key] = {"sym": sym, "tf": tf, "rows": [row(n, ts) for n, ts in got.items()], "from": start, "to": end}
        return {**_rows[key], "problem": problem}


def chart(sym, tf, strat, view, at=None, **q):
    """One strategy's trades of the two years, and candles of the length `view` to draw them on."""
    if strat not in rules.strategies("fx") and strat not in play.NAMES:
        raise RuntimeError("Unknown strategy")
    with _lock:
        fresh(sym, tf)
        fresh(sym, view)
        got, start, end = trades(sym, tf, q, strat)
        d = load(sym, view)
    ts, dg = d.index.as_unit("s").asi8, fx.digits(sym)
    a, b = int(np.searchsorted(ts, start - TFS[view] * 60 * 100)), len(ts)         # a few candles before the first trade
    if b - a > WHOLE:
        mid = int(np.searchsorted(ts, at or end))
        a = max(a, min(mid, b - AROUND // 2) - AROUND // 2)
        b = min(b, a + AROUND)
    d = d.iloc[a:b]
    return {"sym": sym, "tf": tf, "view": view, "strat": strat, "digits": dg, "pip": fx.pip(sym), "from": start, "to": end, "row": row(strat, got.get(strat, [])), "trades": [backtest.shown(t, dg) for t in got.get(strat, [])],
            "candles": [[int(t), *(round(v, dg) for v in r)] for t, r in zip(ts[a:b], d[["open", "high", "low", "close"]].values.tolist())]}
