"""Live state of the sector map.

- every NSE index and every Nifty 500 stock (NSE's MCP server) once a minute, 1-3 minutes behind the market
- the sector indices Yahoo carries, and the stocks of whatever sector or stock is open on the
  page, from Yahoo's batch feed every 5 s (2-3 s behind NSE)
- each sector index's members (NSE's list files) once an hour
Every 5 minutes the sectors' moves are recorded, so the day can be replayed and each bubble
can show where it was 30 minutes ago."""
import json
import threading
import time
from datetime import datetime, timezone


from . import archive as A
from . import nse
import sources
from sm import feed, market as M
from . import universe as U

DAYS = M.DATA / "days"
DAYS.mkdir(exist_ok=True)
S = {"indices": {}, "stocks": {}, "members": {}, "spark": {}, "focus": [], "focus_until": 0, "day": {"snaps": []},
     "time": None, "errors": 0, "slow_until": 0, "nse_off": 0}
LOCK = threading.Lock()


def nse_ok():
    """False for ten minutes after NSE's live server failed: the archive files answer instead."""
    return time.time() >= S["nse_off"]


def all_indices():
    if not nse_ok():
        return A.indices()
    try:
        return nse.indices()
    except Exception as e:
        S["nse_off"] = time.time() + 600
        log_nse(e)
        return A.indices()


def log_nse(e):
    print(f"live: NSE's live server did not answer ({e}); using its end-of-day files plus Yahoo prices", flush=True)


def watch(index):
    if nse_ok():
        try:
            return A.watch(index, nse.stocks(A.members(index) or []))
        except Exception as e:
            if A.members(index) is None:         # NSE publishes no member list: not an outage
                raise
            S["nse_off"] = time.time() + 600
            log_nse(e)
    return A.watch(index, A.bhav())


def spark(symbols):
    out = {}
    for i in range(0, len(symbols), 20):
        try:
            out.update(sources.yahoo_spark(symbols[i:i + 20]))
        except Exception as e:
            S["errors"] += 1
            if "429" in str(e):
                S["slow_until"] = time.time() + 120
                break
        time.sleep(0.08)
    return out


def focus(syms):
    """The page asks for these stocks to be refreshed every few seconds (the open sector or stock)."""
    S["focus"] = [s for s in syms if s in U.U["list"]][:120]
    S["focus_until"] = time.time() + 60


def price(sym):
    """Best live price for a stock: Yahoo (seconds old) if it is being watched, else NSE (a minute)."""
    st = S["stocks"].get(sym) or {}
    y = S["spark"].get(sym + ".NS")
    fresh = bool(y and y["ltp"]) and time.time() - (y.get("time") or 0) < 120
    if fresh or (y and y["ltp"] and not nse_ok()):       # without NSE an older Yahoo price still beats yesterday's file
        prev = y["prev"] or st.get("prev")      # NSE's end-of-day file holds the close before last, and no split adjustment
        return {**st, "ltp": y["ltp"], "pct": round((y["ltp"] / prev - 1) * 100, 2) if prev else st.get("pct"), "live": fresh}
    return st


def index_value(name):
    """An index's level and move, Yahoo-fresh when Yahoo carries it."""
    ix = dict(S["indices"].get(name) or {})
    y = U.YAHOO.get(name)
    g = S["spark"].get(y) if y else None
    if g and g["ltp"]:
        day = feed.quote_day(g.get("time"))          # NSE's row can still be yesterday's in the first minutes of a session
        prev = (A.close_before(ix, day) if ix else None) or feed.index_prev(y, day, name)
        if prev:
            ix.update(last=round(g["ltp"], 2), pct=round((g["ltp"] / prev - 1) * 100, 2), live=True)
    return ix


def meta():
    y = S["spark"].get("^NSEI") or {}
    ok = nse_ok()
    return M.meta("NSE and Yahoo" if ok else "Yahoo prices, NSE end-of-day files", S["time"], y.get("time"))


def record():
    """Every 5 minutes: each sector's move, for the replay and the 30-minute tails."""
    m = M.minute_now()
    if not (0 <= m <= 375):
        return
    d = S["day"]
    if d["snaps"] and d["snaps"][-1]["m"] > m - 5:
        return
    snap = {"m": m, "nifty": index_value("NIFTY 50").get("pct"), "sec": {}}
    for sec in U.SECTORS:
        v = index_value(sec["index"]).get("pct")
        if v is not None:
            snap["sec"][sec["name"]] = v
    d["snaps"].append(snap)
    (DAYS / f"{M.now_ist().date()}.json").write_text(json.dumps(d))


def run(log=print):
    last = {"idx": 0, "watch": 0, "members": 0, "fast": 0, "all": 0, "day": None}
    while True:
        try:
            today = M.now_ist().date()
            if last["day"] != today:
                p = DAYS / f"{today}.json"
                S["day"] = json.loads(p.read_text()) if p.exists() else {"snaps": []}
                last["day"] = today
            live = M.is_open()
            # NSE's site blocks scripts (HTTP 403): a failed NSE step must not stop the Yahoo prices below
            if M.due(last["idx"], 60, files=True):
                last["idx"] = time.time()
                try:
                    S["indices"] = all_indices() or S["indices"]
                except Exception as e:
                    log(f"live: NSE indices unavailable ({e})")
            if M.due(last["watch"], 60, files=True):
                last["watch"] = time.time()
                try:
                    S["stocks"] = watch("NIFTY 500") or S["stocks"]
                except Exception as e:
                    log(f"live: NSE stock list unavailable ({e})")
            focus_on = [s + ".NS" for s in S["focus"]] if time.time() < S["focus_until"] else []
            polls = M.due(last["fast"], 0)
            new = [y for y in focus_on if y not in S["spark"]]       # after hours a page that opens still gets its stocks once
            if time.time() > S["slow_until"] and (polls or new):
                ys = list(dict.fromkeys(U.YAHOO.values())) + focus_on if polls else new
                if polls and not nse_ok() and time.time() - last["all"] > 60:      # NSE's prices are a day old: take them all from Yahoo
                    ys += [s + ".NS" for s in U.U["list"]]
                    last["all"] = time.time()
                got = spark(ys)
                with LOCK:
                    S["spark"].update(got)
                if polls and (live or time.time() > S["slow_until"]):
                    last["fast"] = time.time()
            if M.due(last["members"], 3600):
                mem = {}
                for sec in U.SECTORS:
                    try:
                        mem[sec["index"]] = watch(sec["index"])
                    except Exception:
                        pass                       # no member list for this index: the stock classification covers it
                    time.sleep(0.3)
                S["members"] = mem or S["members"]
                last["members"] = time.time()
            record()
            S["time"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        except Exception as e:
            log(f"live: {e}")
        time.sleep(5 if M.is_open() else 30)
