"""One strategy over all saved candles: forex pairs both ways with the spread, or shares on daily candles, bought only, after costs."""
import threading
from concurrent.futures import ProcessPoolExecutor

import numpy as np

import fx
import play
import rules
import screen
from lab import swing as S

MAX_TRADES = 200        # shown; every trade counts in the figures
MAX_POINTS = 300
_cache, _lock = {}, threading.Lock()


def curve(ts, key="R"):
    """Running total after each closed trade, by the day it closed."""
    done = sorted((t for t in ts if t["status"] == "CLOSED"), key=lambda t: t["t_out"])
    total = np.cumsum([t[key] for t in done])
    pts = [[t["t_out"], round(float(v), 2)] for t, v in zip(done, total)]
    step = max(1, -(-len(pts) // MAX_POINTS))
    return pts[::step] + (pts[-1:] if pts and (len(pts) - 1) % step else [])


def shown(t, dg):
    return {**{k: t[k] for k in ("side", "status", "t_in", "t_out", "days", "sym") if k in t}, **{k: round(t[k], dg) for k in ("p_in", "stop", "target", "p_out") if k in t}, **{k: round(t[k], n) for k, n in (("R", 2), ("pips", 1), ("usd", 2)) if k in t}}


def performance(sym, tf):
    """Every strategy on one pair, best total first, and the newest signals of them all. Dollars are for one lot."""
    x = fx.frames(sym, tf)
    if x is None:
        raise RuntimeError(f"No candles of {sym} yet")
    dg, out, last = fx.digits(sym), [], []
    for name in rules.strategies("fx"):
        ts = in_money([{**t, "sym": sym} for t in fx.trades(*x, name, fx.point_of(sym))], 1)
        done = [t for t in ts if t["status"] == "CLOSED"]
        out.append({"strat": name, "summary": fx.summary(ts), "usd": round(sum(t["usd"] for t in done), 2), "pips": round(sum(t["pips"] for t in done), 1), "curve": [v for _, v in curve(ts, "usd")]})
        last += [{**shown(t, dg), "strat": name} for t in ts[-3:]]
    out.sort(key=lambda r: -r["usd"])
    return {"sym": sym, "tf": tf, "digits": dg, "from": int(x[0].index[0].timestamp()), "strategies": out, "signals": sorted(last, key=lambda t: -t["t_in"])[:15], "rules": {"target_r": fx.TARGET_R, "hold": fx.HOLD}}


def _fx(args):
    sym, tf, strat, rr, hold, only, lots, *dist = args
    x = fx.frames(sym, tf)
    if x is None:
        return []
    pip = fx.pip(sym)
    ts = fx.trades(*x, strat, fx.point_of(sym), rr, hold, only, *(v if v is None else v * pip for v in dist))
    return in_money([{**t, "sym": sym} for t in ts], lots)


def _play(args):
    sym, strat, full, only, lots, spread = args
    return in_money(play.trades(sym, strat, full, only, spread), lots)


def in_money(ts, lots):
    """Adds each trade's result in pips and in dollars for this many lots, spread paid."""
    if not ts:
        return ts
    sym = ts[0]["sym"]
    pip, size, rate = fx.pip(sym), fx.contract(sym) * lots, fx.usd_rate(sym)
    for t in ts:
        if "R" in t:
            move = t["R"] * abs(t["p_in"] - t["stop"])
            t.update(pips=move / pip, usd=move * size * rate(t.get("t_out", t["t_in"])))
    return ts


def cash(done):
    """The report's money side: `done` are closed trades in the order they ended."""
    v = np.array([t["usd"] for t in done])
    total = np.r_[0, v.cumsum()]
    lost = -v[v < 0].sum()
    by = lambda key: {str(k): {"n": len(g), "usd": round(sum(t["usd"] for t in g), 2), "pips": round(sum(t["pips"] for t in g), 1)} for k in dict.fromkeys(t[key] for t in done) for g in [[t for t in done if t[key] == k]]}
    months = {}
    for t in done:
        m = str(np.datetime64(t["t_out"], "s"))[:7]
        months[m] = months.get(m, 0) + t["usd"]
    return {"net": round(float(v.sum()), 2), "pips": round(sum(t["pips"] for t in done), 1), "won": int((v > 0).sum()), "pf": round(float(v[v > 0].sum() / lost), 2) if lost > 0 else None, "best": round(float(v.max()), 2), "worst": round(float(v.min()), 2),
            "dd": round(float((np.maximum.accumulate(total) - total).max()), 2), "curve": curve(done, "usd"), "months": [[k, round(x, 2)] for k, x in sorted(months.items())], "by": by("sym"), "sides": by("side")}


def _share(args):
    sym, strat, rr, hold, nifty = args
    d = screen._clean(sym)
    if d is None:
        return []
    f = S.features(d, nifty)
    sig, stop = rules.strategies("swing")[strat](f)
    ts = d.index.as_unit("s").asi8
    out = fx.simulate(f, sig, stop, ts, 1, lambda i, e: S.COST * e, rr, hold, 200)
    return [{**t, "sym": sym} for t in out]


def shares():
    return sorted(p.stem for p in (screen.B.ROOT / "1d").glob("*.pkl") if p.stem not in S.SKIP)


def run(market, strat, tf, sym, rr, hold, only=0, lots=0.01, spread=None, sl=None, tp=None, full=True):
    """The playbook's setups bring their own candles, stop and exits; `full` is their whole checklist."""
    ours = market == "fx" and strat in play.NAMES
    if not ours and strat not in rules.strategies(market):
        raise RuntimeError("Unknown strategy")
    if ours:
        syms, tf = play.need(sym), "5m"
        stamp, rr, hold, sl, tp = (play.stamp(syms), full), 0, 0, None, None
    elif market == "fx":
        syms = [sym] if sym else [p["sym"] for p in fx.PAIRS if (fx.ROOT / tf / f"{p['sym']}.csv").exists()]
        stamp = (fx.meta() or {}).get("synced")
    else:
        syms, stamp, tf = [sym] if sym else shares(), screen._files_key(), "1d"
    key = (market, strat, tf, sym, rr, hold, only, lots, spread, sl, tp, stamp, rules.version())
    with _lock:
        if key not in _cache:
            if ours:
                fn, jobs = _play, [(s, strat, full, only, lots, spread) for s in syms]
            elif market == "fx":
                fn, jobs = _fx, [(s, tf, strat, rr, hold, only, lots, spread, sl, tp) for s in syms]
            else:
                nifty = S.nifty_table()
                fn, jobs = _share, [(s, strat, rr, hold, nifty) for s in syms]
            if len(jobs) == 1:
                got = [fn(jobs[0])]
            else:
                with ProcessPoolExecutor(4) as ex:
                    got = list(ex.map(fn, jobs, chunksize=4))
            if len(_cache) > 20:
                _cache.clear()
            _cache[key] = report(got)
        return {"market": market, "strat": strat, "tf": tf, "sym": sym, "rr": rr, "hold": hold, "cost_pct": round(S.COST * 100, 2) if market == "swing" else None, **_cache[key]}


def report(got):
    ts = sorted((t for g in got for t in g), key=lambda t: t["t_in"])
    done = [t for t in ts if t["status"] == "CLOSED"]
    months, years = {}, {}
    for t in done:
        m = str(np.datetime64(t["t_out"], "s"))[:7]
        months[m] = months.get(m, 0) + t["R"]
        years[m[:4]] = years.get(m[:4], 0) + t["R"]
    by = [{"sym": g[0]["sym"], **fx.summary(g)} for g in got if any(t["status"] == "CLOSED" for t in g)]
    by_out = sorted(done, key=lambda t: t["t_out"])        # the worst fall follows the order trades ended in
    return {"cash": cash(by_out) if by_out and "usd" in by_out[0] else None, "summary": fx.summary(by_out), "curve": curve(ts), "months": [[k, round(v, 1)] for k, v in sorted(months.items())], "years": [[k, round(v, 1)] for k, v in sorted(years.items())],
            "sides": {str(s): fx.summary([t for t in by_out if t["side"] == s]) for s in (1, -1)}, "by": sorted(by, key=lambda r: -r["totR"]), "tested": len(got),
            "from": ts[0]["t_in"] if ts else None, "to": ts[-1]["t_in"] if ts else None,
            "trades": [shown(t, fx.digits(t["sym"]) if t["sym"] in fx.BY_SYM else 2) for t in ts[-MAX_TRADES:]][::-1]}
