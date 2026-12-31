"""Swing system live: trades for the daily chart, tomorrow's buy list and the model portfolio's open
positions, scanned after each close and compared with the live prices every minute while the market is open; plus the
research summary for the Lab panel."""
import json
import time

import numpy as np
import pandas as pd

import sources
from sm import market as M
from . import bars as B
from . import signs as G
from . import swing as S
from . import swing_pf as P
from .strategies import ema_40_75

CAND = {"strat": "VCP tightening break", "exit": "rr3_40", "k": 10,
        "label": "VCP tightening break · Nifty above 200-DMA · 3R / 40 days",
        "rules": ["Universe: Nifty 500 + F&O stocks, delivery (CNC), longs only",
                  "Market filter: buy only while Nifty closes above its 200-day average",
                  "Stock trend: close > 200 SMA, 50 SMA > 200 SMA, 20 EMA > 50 SMA",
                  "Setup: within 8% of the 52-week high, the last 10 days' range under 3.6 × ATR (tightening)",
                  "Trigger: close above the 10-day high on volume ≥ 1.3 × the 50-day average; buy next day's open",
                  "Stop: under the 10-day low (−0.3 ATR); target 3 × risk; exit after 40 trading days at the latest",
                  "Up to 10 positions of 10% each; when several trigger, take the strongest vs Nifty (63-day relative strength) first"]}
OUT = M.DATA / "swing_summary.json"
STATE = {"live": None, "t": 0, "signs": None}
HOLD = 20           # stocks of the monthly momentum list
EXIT_NAMES = {"trail3": "3-ATR trailing stop", "ema20": "close under 20 EMA", "rr2_20": "2R or 20 days", "rr3_40": "3R or 40 days",
              "time5": "5 days", "time10": "10 days", "mr5": "close above 5 SMA", "ema10": "close under 10 EMA"}


def _stale(sym):
    """True when the file cannot hold the last finished session's final candle, or lacks it (Yahoo can be late: ask again after 25 min)."""
    p, close = B.path(sym, "1d"), M.last_close()
    if not p.exists() or p.stat().st_mtime < close.timestamp():
        return True
    return time.time() - p.stat().st_mtime > 1500 and B.load(sym, "1d").index[-1].date() < close.date()


def _refresh(sym):
    if _stale(sym):
        try:
            B.save(sym, "1d", B.download(sym, "1d"))
        except Exception:
            pass


def _load(sym):
    _refresh(sym)
    d = B.load(sym, "1d")
    if d is None:
        return None
    d = d[(d.volume > 0) & (d.index.date <= M.last_close().date())]      # today's candle counts once it is finished
    return d[~d.index.duplicated(keep="last")]


def setup_state(f):
    """Where the latest close stands in the VCP setup: forming (tight near highs, waiting for the trigger),
    triggered (fired at this close), or nothing."""
    i = f["n"] - 1
    h, l, c, atr = f["h"], f["l"], f["c"], f["atr"]
    hh10, ll10 = float(h[i - 9:i + 1].max()), float(l[i - 9:i + 1].min())
    tight = (hh10 - ll10) < 3.6 * atr[i]
    near = c[i] >= 0.92 * f["hh252"][i] if np.isfinite(f["hh252"][i]) else False
    trend = bool(f["uptrend"][i])
    base = {"close": round(float(c[i]), 2), "atr_pct": round(float(atr[i] / c[i] * 100), 2), "rs63": round(float(f["rs63"][i]), 1) if np.isfinite(f["rs63"][i]) else None,
            "from_high": round(float((c[i] / f["hh252"][i] - 1) * 100), 1) if np.isfinite(f["hh252"][i]) else None, "trend": trend, "tight": bool(tight), "near_high": bool(near),
            "mkt_up": bool(f["mkt_up"][i])}
    if trend and near and tight:
        trig = hh10 + 0.05
        stop = ll10 - 0.3 * atr[i]
        r = trig - stop
        return {**base, "state": "FORMING", "trigger": round(trig, 2), "stop": round(float(stop), 2), "target": round(float(trig + 3 * r), 2),
                "risk_pct": round(float(r / trig * 100), 2), "dist_pct": round(float((trig / c[i] - 1) * 100), 2),
                "vol_need": round(float(1.3 * f["vavg"][i]), 0) if np.isfinite(f["vavg"][i]) else None}
    return {**base, "state": "NONE"}


def trades_for(sym, strat=None, exit_mode=None, nifty=None):
    strat = strat if strat in S.STRATS else CAND["strat"]
    exit_mode = exit_mode if exit_mode in S.EXITS else CAND["exit"] if strat == CAND["strat"] else S.OWN_EXIT.get(strat, "trail3")
    d = _load(sym)
    if d is None or len(d) < (20 if strat == S.IPO else 260):
        return {"trades": [], "note": "Not enough daily history for a swing read."}
    f = S.features(d, nifty if nifty is not None else S.nifty_table())
    sig, stop = S.STRATS[strat][0](f)
    sig = S.ready(strat, sig, 220)
    ts = np.asarray(d.index.tz_convert("UTC").tz_localize(None).values.astype("datetime64[s]").astype("int64"))
    out, busy, n = [], -1, f["n"]
    for i in np.nonzero(sig)[0]:
        if i <= busy or not np.isfinite(stop[i]):
            continue
        if i == n - 1:      # fired on the latest close: buy at the next open
            e, r = f["c"][i], f["c"][i] - stop[i]
            if r > 0:
                out.append({"side": 1, "t_in": int(ts[i]) + 86400, "p_in": round(float(e), 2), "stop": round(float(stop[i]), 2),
                            "target": round(float(e + 3 * r), 2) if exit_mode == "rr3_40" else round(float(e + 2 * r), 2) if exit_mode == "rr2_20" else None,
                            "status": "SIGNAL", "mkt_up": bool(f["mkt_up"][i]), "rs63": round(float(f["rs63"][i]), 1)})
            continue
        ie = i + 1
        e = f["o"][ie]
        r = e - stop[i]
        if r <= 0 or r / e > 0.25:
            continue
        j, px = S.follow(f, ie, stop[i], exit_mode)
        busy = j
        maxd = S.MAX_DAYS[exit_mode]
        live = j == n - 1 and j - ie + 1 < maxd and abs(px - f["c"][j]) < 1e-9
        tgt = {"rr2_20": e + 2 * r, "rr3_40": e + 3 * r}.get(exit_mode)
        g = (px - e) / e
        net = g - S.COST
        out.append({"side": 1, "t_in": int(ts[ie]), "p_in": round(float(e), 2), "stop": round(float(stop[i]), 2),
                    "target": round(float(tgt), 2) if tgt else None, "t_out": int(ts[j]), "p_out": round(float(px), 2),
                    "R": round(float(net * e / r), 2), "pct": round(float(net * 100), 2), "days": int(j - ie + 1),
                    "status": "OPEN" if live else "CLOSED", "mkt_up": bool(f["mkt_up"][i]), "rs63": round(float(f["rs63"][i]), 1)})
    closed = [x for x in out if x["status"] == "CLOSED"]
    rs = [x["R"] for x in closed]
    state = setup_state(f) if strat == CAND["strat"] else None
    if state is not None and out and out[-1]["status"] in ("SIGNAL", "OPEN"):
        state = {**state, "state": out[-1]["status"], **{k: out[-1][k] for k in ("p_in", "stop", "target")}}
    return {"sym": sym, "tf": "1d", "day": str(d.index[-1].date()), "state": state, "days_held": [x["days"] for x in closed], "strat": strat, "exit": exit_mode, "exit_name": EXIT_NAMES[exit_mode], "swing": True,
            "candidate": strat == CAND["strat"] and exit_mode == CAND["exit"], "cost_pct": round(S.COST * 100, 3), "trades": out,
            "summary": {"n": len(rs), "win": round(100 * np.mean([x > 0 for x in rs]), 1) if rs else None,
                        "avgR": round(float(np.mean(rs)), 3) if rs else None, "totR": round(float(np.sum(rs)), 1) if rs else 0,
                        "pct": round(float(np.sum([x["pct"] for x in closed])), 1) if closed else 0}}


CROSS = "EMA 40/75 cross"
CROSS_EXITS = {"rr2": "2R or the opposite cross", "cross": "the opposite cross", "trail3": "3-ATR trailing stop", "trail6": "6-ATR trailing stop"}
CROSS_COST = 0.0012     # both ways as futures: delivery shares cannot be sold short


def cross_trades(sym, exit_mode=None, df=None):
    """The 15-minute EMA 40/75 cross of a stock, buys and sells, on the 60 days of candles its chart shows: in at the next open."""
    exit_mode = exit_mode if exit_mode in CROSS_EXITS else "rr2"
    d = sources.candles(sym + ".NS", "15m", "60d")[0] if df is None else df
    d = d[d.index + pd.Timedelta(minutes=15) <= pd.Timestamp.now("UTC")]        # finished candles only
    n = len(d)
    if n < 320:
        return {"trades": [], "note": "Not enough 15-minute candles for the 75 EMA."}
    o, h, l, c = (d[k].values.astype(float) for k in ("open", "high", "low", "close"))
    pc = np.r_[c[0], c[:-1]]
    atr = pd.Series(np.maximum(h, pc) - np.minimum(l, pc)).rolling(14).mean().values
    ts = d.index.as_unit("s").asi8
    sig = {s: ema_40_75({"c": s * c, "l": l if s > 0 else -h, "atr": atr}) for s in (1, -1)}
    out = []
    for i in range(300, n):
        s = 1 if sig[1][0][i] else -1 if sig[-1][0][i] else 0
        if not s:
            continue
        ie = i + 1
        e, stop = (o[ie] if ie < n else c[i]), s * sig[s][1][i]
        r = (e - stop) * s
        if r <= 0:
            continue
        t = {"side": s, "p_in": round(float(e), 2), "stop": round(float(stop), 2), "target": round(float(e + 2 * r * s), 2) if exit_mode == "rr2" else None}
        if ie == n:
            out.append({**t, "t_in": int(ts[i]) + 900, "status": "SIGNAL"})
            continue
        sl, best, px, j = stop, e, None, ie
        for j in range(ie, n):
            if j > ie and sig[-s][0][j - 1]:
                px = o[j]
            elif (l[j] <= sl) if s > 0 else (h[j] >= sl):               # the stop first when a candle holds both
                px = min(sl, o[j]) if s > 0 else max(sl, o[j])
            elif t["target"] and (h[j] >= t["target"] if s > 0 else l[j] <= t["target"]):
                px = t["target"]
            if px is not None:
                break
            if exit_mode.startswith("trail"):
                best = max(best, h[j]) if s > 0 else min(best, l[j])
                new = best - s * int(exit_mode[5:]) * atr[j]
                sl = max(sl, new) if s > 0 else min(sl, new)
        live = px is None
        px = c[j] if live else px
        net = (px / e - 1) * s - CROSS_COST
        out.append({**t, "t_in": int(ts[ie]), "t_out": int(ts[j]), "p_out": round(float(px), 2), "R": round(float(net * e / r), 2), "pct": round(float(net * 100), 2), "status": "OPEN" if live else "CLOSED"})
        if live:
            out[-1]["stop"] = round(float(sl), 2)
    done = [t for t in out if t["status"] == "CLOSED"]
    rs = [t["R"] for t in done]
    return {"sym": sym, "tf": "15m", "strat": CROSS, "exit": exit_mode, "exit_name": CROSS_EXITS[exit_mode], "swing": True, "candidate": False, "cost_pct": round(CROSS_COST * 100, 2), "trades": out,
            "days_held": [round((t["t_out"] - t["t_in"]) / 86400, 1) for t in done],
            "summary": {"n": len(rs), "win": round(100 * sum(x > 0 for x in rs) / len(rs), 1) if rs else None, "avgR": round(sum(rs) / len(rs), 3) if rs else None, "totR": round(sum(rs), 1), "pct": round(sum(t["pct"] for t in done), 1)}}


def scan(log=print):
    """Tomorrow's buy list and the open positions of the candidate, over the whole universe."""
    _refresh("NIFTY")       # stocks are refreshed daily: a stale Nifty leaves today's market filter and relative strength empty
    nifty = S.nifty_table().loc[:M.last_close().date()]
    sig, opn, forming, recent, days = [], [], [], [], {}
    cut = time.time() - 15 * 86400
    syms = [p.stem for p in sorted((B.ROOT / "1d").glob("*.pkl")) if p.stem not in S.SKIP]
    for s in syms:
        try:
            r = trades_for(s, CAND["strat"], CAND["exit"], nifty)
        except Exception:
            continue
        if "day" not in r:
            continue
        days[s] = r["day"]
        for t in r["trades"]:
            if t["status"] == "SIGNAL":
                sig.append({**t, "sym": s})
            elif t["status"] == "OPEN" and t["mkt_up"]:
                opn.append({**t, "sym": s})
            elif t["status"] == "CLOSED" and t["t_in"] >= cut:
                recent.append({**t, "sym": s})
        st = r.get("state") or {}
        if st.get("state") == "FORMING":
            forming.append({**st, "sym": s})
    day = sorted(days.values())[len(days) // 2]          # the day most stocks have; one that stopped trading keeps an older one
    sig, opn, forming = ([x for x in xs if days[x["sym"]] == day] for xs in (sig, opn, forming))
    n = nifty.dropna()
    up = bool(n.c.iloc[-1] > n.sma200.iloc[-1])
    STATE["live"] = {"time": int(time.time()), "day": day, "checked": sum(d == day for d in days.values()), "of": len(days), "nifty": round(float(n.c.iloc[-1]), 1), "nifty_200": round(float(n.sma200.iloc[-1]), 1),
                     "mkt_up": up, "signals": sorted(sig, key=lambda x: -x["rs63"]), "open": sorted(opn, key=lambda x: -x["t_in"]),
                     "forming": sorted(forming, key=lambda x: x["dist_pct"]), "recent": sorted(recent, key=lambda x: -x["t_in"])}
    log(f"swing scan: {len(forming)} forming, {len(sig)} signals, {len(opn)} open, market {'up' if up else 'down'}")
    return STATE["live"]


def near_breaks(d, tf):
    """This stock's place on one candle length: about to break its resistance, above it in a candle that is not finished, or just through it."""
    k, done = G.frame(d, tf)
    b, i = G.breakout(k, G.LOOK[tf]), len(k) - 1
    if i < G.LOOK[tf] + 1:
        return None
    fresh = [j for j in range(max(0, i - G.FRESH + 1), i + 1) if b["broke"][j] and (done or j < i)]
    if fresh and k.close.iloc[-1] > b["top"][fresh[-1]]:
        at, state = fresh[-1], "broke"
    elif b["broke"][i] or b["near"][i]:
        at, state = i, "above" if b["broke"][i] else "near"
    else:
        return None
    top, c, vol = b["top"][at], k.close.iloc[-1], b["vol"][at]
    return {"state": state, "top": round(float(top), 2), "dist_pct": round(float((top / c - 1) * 100), 2), "age": int(b["age"][at]), "ago": i - at if state == "broke" else None,
            "atr": round(float((top - c) / b["atr"][i]), 2), "vol": round(float(vol), 2) if (done or at < i) and np.isfinite(vol) else None}


def momentum(closes, up):
    """The strongest stocks of the last finished month: the rise over 12 months without the newest one. Cash while the market filter is off."""
    C = pd.DataFrame(closes).sort_index()
    m = pd.PeriodIndex(pd.to_datetime(C.index), freq="M")
    ends = [i for i in range(len(C) - 1) if m[i] != m[i + 1]] + ([len(C) - 1] if (pd.Timestamp(C.index[-1]) + pd.offsets.BDay(1)).to_period("M") != m[-1] else [])
    ends = [i for i in ends if i >= 252][-2:]
    if len(ends) < 2:
        return None

    def best(i):
        if not up.get(C.index[i], False):
            return {}
        s = (C.iloc[i - 21] / C.iloc[i - 252] - 1).where(C.iloc[i].notna()).dropna().sort_values(ascending=False)
        return {k: round(float(v * 100), 1) for k, v in s.iloc[:HOLD].items()}
    old, new = best(ends[0]), best(ends[1])
    last = C.iloc[-1]
    since = lambda s: round(float((last[s] / C.iloc[ends[1]][s] - 1) * 100), 2) if np.isfinite(last[s]) else None
    return {"ranked": str(C.index[ends[1]]), "cash": not new, "stocks": [{"sym": s, "rise": v, "since": since(s), "new": s not in old} for s, v in new.items()], "sell": [s for s in old if s not in new]}


def scan_signs(log=print):
    """After each close: breakouts about to come on daily, weekly and monthly candles, and the momentum list of the month."""
    nifty = S.nifty_table().loc[:M.last_close().date()]
    try:
        cls = json.loads((M.DATA / "classification.json").read_text())
    except Exception:
        cls = {}
    rows, closes, days = {tf: [] for tf in G.LOOK}, {}, {}
    for s in [p.stem for p in sorted((B.ROOT / "1d").glob("*.pkl")) if p.stem not in S.SKIP]:
        d = B.load(s, "1d")
        if d is None:
            continue
        d = d[(d.volume > 0) & (d.index.date <= M.last_close().date())]
        d = d[~d.index.duplicated(keep="last")]
        if len(d) < 120 or (d.close.pct_change().abs().iloc[-60:] > 0.35).any():     # a split that is not in the older candles yet
            continue
        days[s] = d.index[-1].date()
        closes[s] = pd.Series(d.close.values, index=[x.date() for x in d.index])
        marks = [x for x in G.patterns(d.iloc[-40:]) if x[0] >= min(len(d), 40) - 3]
        info = {"sym": s, "sector": (cls.get(s) or {}).get("sector") or "Other", "close": round(float(d.close.iloc[-1]), 2), "turnover_cr": round(float((d.close * d.volume).iloc[-50:].mean() / 1e7), 1),
                "pattern": {"name": marks[-1][1], "side": marks[-1][2]} if marks else None}
        for tf in G.LOOK:
            r = near_breaks(d, tf)
            if r:
                rows[tf].append({**info, **r})
    day = sorted(days.values())[len(days) // 2]
    order = {"above": 0, "near": 1, "broke": 2}
    out = {tf: sorted((r for r in v if days[r["sym"]] == day), key=lambda r: (order[r["state"]], r["atr"])) for tf, v in rows.items()}
    n = nifty.dropna()
    STATE["signs"] = {"time": int(time.time()), "day": str(day), "checked": sum(x == day for x in days.values()), "look": G.LOOK, "tf": out, "momentum": momentum(closes, (n.c > n.sma200).to_dict()),
                      "mkt_up": bool(n.c.iloc[-1] > n.sma200.iloc[-1])}
    log(f"breakout scan: " + ", ".join(f"{len(v)} {k}" for k, v in out.items()))
    return STATE["signs"]


def check(live, price, now):
    """The scan's stocks at the live price. `crossed` is when a waiting stock was first seen above its trigger today; it is only
    an entry if it also closes there on enough volume, which the next scan decides."""
    seen = False

    def at(x):
        nonlocal seen
        p = price(x["sym"])
        if p is None:
            return x
        seen = True
        x = {**x, "now": round(float(p), 2)}
        if x.get("state") == "FORMING" and p > x["trigger"]:
            x.setdefault("crossed", now)
        return x
    out = {**live, **{k: [at(x) for x in live[k]] for k in ("forming", "signals", "open")}}
    return {**out, "live_at": now} if seen else live


def live_price(sym):
    """The feed's price, or None while the feed has only an old one."""
    from sx import live as L
    p = L.price(sym)
    return p.get("ltp") if p.get("live", L.nse_ok()) else None


def build_summary():
    """Research numbers for the Lab (run after python -m lab.swing)."""
    from . import swing_an as A
    t = pd.read_pickle(B.ROOT.parent / "swing_trades.pkl")
    ew_i, _ = A.ew_index()
    T, tt = A.table(t, ew_i)
    rows = {}
    for (s, x), r in T.iterrows():
        cur = rows.get(s)
        if cur is None or r["excess%"] > cur["excess"]:
            rows[s] = {"exit": x, "exit_name": EXIT_NAMES[x], "n": int(r.n), "win": float(r["win%"]), "net": float(r["net%"]), "excess": float(r["excess%"]),
                       "days": float(r.days), "IS": float(r.IS_net), "OOS": float(r.OOS_net), "OOS_exc": float(r.OOS_exc),
                       "years": {int(y): float(r[y]) for y in (2022, 2023, 2024, 2025, 2026) if y in r and np.isfinite(r[y])}}
    working = {k: v for k, v in rows.items() if v["excess"] >= 0.25 and v["OOS_exc"] > 0 and v["net"] > 0}
    removed = sorted(set(rows) - set(working))
    profile, best = stock_profile(t)
    O, C = P.panels()
    start = "2022-11-01"
    m = (t.strat == CAND["strat"]) & (t.exit == CAND["exit"]) & t.mkt_up
    e, log = P.simulate(t[m], O, C, k=CAND["k"], start=start)
    nb, ew = P.bench(C, start)
    nt = S.nifty_table()
    regime = [[str(k), bool(nt.c.get(k, np.nan) > nt.sma200.get(k, np.nan))] for k in e.dropna().index]
    skipped = t[(t.strat == CAND["strat"]) & (t.exit == CAND["exit"]) & ~t.mkt_up & (pd.to_datetime(t.d_in) >= pd.Timestamp(start))]
    def curve(x):
        x = x.dropna()
        return [[str(k), round(float(v / x.iloc[0] * 100), 2)] for k, v in x.items()]
    out = {"built": pd.Timestamp.now().isoformat(timespec="minutes"), "cost_pct": round(S.COST * 100, 3), "stocks": int(t.sym.nunique()),
           "trades": int(len(t)), "strategies": working, "removed": removed, "profile": profile, "best_stocks": best, "candidate": {**CAND, "metrics": P.metrics(e.copy()), "nifty": P.metrics(nb.copy()),
           "ew": P.metrics(ew.copy()), "curve": curve(e), "regime": regime, "skipped": {"n": int(len(skipped)), "avg": round(float(skipped.net.mean()), 2) if len(skipped) else None},
           "curve_nifty": curve(nb), "curve_ew": curve(ew), "trades": int(len(log)),
           "win": round(float((log.pnl > 0).mean() * 100), 1) if len(log) else None},
           "robust": []}
    OUT.write_text(json.dumps(out, default=float))
    return out


def stock_profile(t):
    """Which kinds of stocks the system's own trades (VCP, 3R/40d, market filter on) worked best in."""
    v = t[(t.strat == CAND["strat"]) & (t.exit == CAND["exit"]) & t.mkt_up].copy()
    try:
        cls = json.loads((M.DATA / "classification.json").read_text())
    except Exception:
        cls = {}
    v["sector"] = v.sym.map(lambda x: (cls.get(x) or {}).get("sector") or "Other")
    mc = v.sym.map(lambda x: ((cls.get(x) or {}).get("mcap") or 0) / 1e7)
    v["size"] = np.where(mc >= 50000, "Large cap (₹50k cr+)", np.where(mc >= 15000, "Mid cap (₹15–50k cr)", np.where(mc > 0, "Small cap (< ₹15k cr)", "Unknown")))
    v["liq"] = pd.cut(v.val_cr, [0, 10, 30, 100, 1e9], labels=["Turnover < ₹10 cr/day", "₹10–30 cr/day", "₹30–100 cr/day", "₹100 cr+/day"])
    v["vol"] = pd.cut(v.risk, [0, 6, 9, 13, 100], labels=["Tight base (risk < 6%)", "Risk 6–9%", "Risk 9–13%", "Wide base (risk > 13%)"])
    v["rsb"] = pd.cut(v.rs63, [-999, 0, 15, 30, 999], labels=["Weaker than Nifty", "RS 0–15", "RS 15–30", "RS 30+ (leaders)"])
    out = {}
    for col, title in (("sector", "Sector"), ("size", "Company size"), ("liq", "Liquidity"), ("vol", "Base width"), ("rsb", "Strength vs Nifty (3 months)")):
        g = v.groupby(col, observed=True).agg(n=("net", "size"), avg=("net", "mean"), win=("net", lambda x: (x > 0).mean() * 100))
        g = g[g.n >= (25 if col == "sector" else 40)].sort_values("avg", ascending=False)
        out[title] = [{"k": str(k), "n": int(r.n), "avg": round(float(r.avg), 2), "win": round(float(r.win), 1)} for k, r in g.iterrows()]
    s = v.groupby("sym").agg(n=("net", "size"), avg=("net", "mean"), tot=("net", "sum"), win=("net", lambda x: (x > 0).mean() * 100))
    s = s[s.n >= 4].sort_values(["avg"], ascending=False).head(40)
    best = [{"sym": k, "n": int(r.n), "avg": round(float(r.avg), 2), "tot": round(float(r.tot), 1), "win": round(float(r.win), 1),
             "sector": (cls.get(k) or {}).get("sector", "")} for k, r in s.iterrows()]
    return out, best


def profile_unknown(prof):
    """True when a whole group of the profile says nothing: the companies' sectors or sizes came after the backtest."""
    return any(rows and all(r.get("k") in ("Other", "Unknown") for r in rows) for rows in (prof.get("Sector"), prof.get("Company size")))


def summary():
    try:
        s = json.loads(OUT.read_text())
    except Exception:
        s = {"error": "run: python -m lab.setup"}
    # on a fresh install the backtest runs before the company classification exists: redo the stock profile once it does
    prof = s.get("profile") or {}
    if not STATE.get("profiled") and profile_unknown(prof) and (M.DATA / "classification.json").exists():
        STATE["profiled"] = True          # once a start: a list without sizes would otherwise be read on every request
        try:
            s["profile"], s["best_stocks"] = stock_profile(pd.read_pickle(B.ROOT.parent / "swing_trades.pkl"))
            OUT.write_text(json.dumps({k: v for k, v in s.items() if k not in ("live", "list", "exits")}, default=float))
        except Exception:
            pass
    s["live"] = STATE["live"]
    s["list"] = list(S.STRATS)
    s["exits"] = EXIT_NAMES
    return s


def run(log=print):
    tried = 0
    while True:
        try:
            live = STATE["live"]
            if (live is None or live["day"] < str(M.last_close().date())) and time.time() - tried > 1800:
                tried = time.time()
                scan(log)
                scan_signs(log)
            elif live and M.is_open():
                STATE["live"] = check(live, live_price, int(time.time()))
        except Exception as e:
            log(f"swing scan error: {e}")
        time.sleep(60)
