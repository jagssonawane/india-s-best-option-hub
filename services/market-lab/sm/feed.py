"""Live tape for Smart Money: every F&O stock and Nifty, Bank Nifty, Sensex.

Prices: Yahoo's batch "spark" endpoint (20 symbols a call, 1-minute closes since the open and
the last price, 2-3 seconds behind NSE): the three indices every 4 seconds, every stock every
12 seconds. NSE's market-watch adds the official open, high, low, value traded and free-float
size once a minute; daily bars per stock (once a day) give the previous day's levels and a
normal day's range. Structure, order blocks and gaps are read from 5-minute bars built out of
the 1-minute closes. A broker WebSocket with your own key would give true ticks."""
import csv
import io
import threading
import time
from datetime import datetime, timedelta, timezone

import numpy as np
import pandas as pd

import sources
from sx import archive, nse
from . import market as M
from . import smc

INDICES = {"NIFTY": "^NSEI", "BANKNIFTY": "^NSEBANK", "SENSEX": "^BSESN"}
NSE_NAME = {"^NSEI": "NIFTY 50", "^NSEBANK": "NIFTY BANK"}
ORIGIN = pd.Timestamp("2000-01-03 03:45", tz="UTC")

# trading groups for the sector chips: NSE's industry, split where one industry hides several stories
INSURANCE = {"SBILIFE", "HDFCLIFE", "ICICIPRULI", "ICICIGI", "LICI", "POLICYBZR", "NIACL", "GICRE", "STARHEALTH", "MAXHEALTH_X"}
CAP_MKTS = {"BSE", "MCX", "CDSL", "CAMS", "ANGELONE", "KFINTECH", "NUVAMA", "360ONE", "HDFCAMC", "NAM-INDIA", "MOTILALOFS", "IIFL", "UTIAMC", "ABSLAMC"}
PSU_BANK = {"SBIN", "BANKBARODA", "PNB", "CANBK", "UNIONBANK", "INDIANB", "BANKINDIA", "IOB", "UCOBANK", "CENTRALBK", "MAHABANK"}
DEFENCE = {"HAL", "BEL", "BDL", "MAZDOCK", "COCHINSHIP", "GRSE", "BEML", "DATAPATTNS", "SOLARINDS", "ASTRAMICRO", "PARAS", "MIDHANI"}
NEW_AGE = {"ETERNAL", "ZOMATO", "PAYTM", "NYKAA", "SWIGGY", "DELHIVERY_X", "IXIGO", "CARTRADE", "NAUKRI"}
LOGISTICS = {"DELHIVERY", "CONCOR", "BLUEDART", "TCI", "ADANIPORTS", "GMRAIRPORT", "JSWINFRA", "INDIGO"}
TELECOM = {"BHARTIARTL", "IDEA", "INDUSTOWER", "TATACOMM", "HFCL", "TEJASNET"}
GROUP = {"Oil Gas & Consumable Fuels": "OIL & GAS", "Consumer Durables": "CONSUMER", "Consumer Services": "CONSUMER", "Textiles": "CONSUMER",
         "Capital Goods": "CAP GOODS", "Construction": "CAP GOODS", "Metals & Mining": "METAL", "Construction Materials": "CEMENT",
         "Power": "POWER", "Automobile and Auto Components": "AUTO", "Healthcare": "HEALTHCARE", "Chemicals": "CHEM", "Realty": "REALTY",
         "Information Technology": "IT", "Fast Moving Consumer Goods": "FMCG", "Telecommunication": "TELECOM", "Services": "LOGISTICS",
         "Media Entertainment & Publication": "OTHERS", "Diversified": "OTHERS", "Forest Materials": "OTHERS"}
PHARMA_HINT = {"SUNPHARMA", "CIPLA", "DRREDDY", "DIVISLAB", "LUPIN", "AUROPHARMA", "ZYDUSLIFE", "ALKEM", "TORNTPHARM", "BIOCON",
               "GLENMARK", "LAURUSLABS", "MANKIND", "IPCALAB", "GRANULES", "PPLPHARMA", "AJANTPHARM", "NATCOPHARM", "ABBOTINDIA"}


def sector_of(sym, industry):
    for s, g in ((INSURANCE, "INSURANCE"), (CAP_MKTS, "CAP MKTS"), (PSU_BANK, "PSU BANK"), (DEFENCE, "DEFENCE"),
                 (NEW_AGE, "NEW-AGE"), (LOGISTICS, "LOGISTICS"), (TELECOM, "TELECOM")):
        if sym in s:
            return g
    if industry == "Financial Services":
        return "BANK" if sym.endswith("BANK") or sym in {"HDFCBANK", "ICICIBANK", "AXISBANK", "KOTAKBANK", "INDUSINDBK", "FEDERALBNK",
                                                         "IDFCFIRSTB", "BANDHANBNK", "AUBANK", "RBLBANK", "YESBANK", "CUB"} else "NBFC"
    if industry == "Healthcare":
        return "PHARMA" if sym in PHARMA_HINT else "HEALTHCARE"
    return GROUP.get(industry, "OTHERS")


STATE = {"stocks": {}, "indices": {}, "meta": {}, "daily": {}, "daily_idx": {}, "industry": {}, "trail": {},
         "time": None, "errors": 0, "slow_until": 0}
GOT, LOCK = {}, threading.Lock()


def fno_list():
    try:
        return nse_fno_list()
    except Exception as e:
        log_warn(f"NSE's live server did not answer ({e}); using the F&O lot-size file, prices come from Yahoo")
        return lots_fno_list()


def log_warn(msg):
    print(f"feed: {msg}", flush=True)


def nse_fno_list():
    names = lots_fno_list()
    return {s: {**r, "name": names[s]["name"]} for s, r in nse.stocks(names).items()}


def lots_fno_list():
    """Stock futures list from NSE's lot-size file (a static download that is not blocked): names only, no prices."""
    rows = csv.reader(io.StringIO(M.get("https://nsearchives.nseindia.com/content/fo/fo_mktlots.csv").decode()))
    out, stocks = {}, False
    for r in rows:
        if len(r) < 2:
            continue
        name, sym = r[0].strip(), r[1].strip()
        if name.startswith("Derivatives on Individual"):
            stocks = True
        elif stocks and sym:
            out[sym] = {"name": name.title(), "open": None, "high": None, "low": None, "prev": None, "ltp": None, "value_cr": 0, "ffmc": 0}
    return out


def industries():
    b = M.get("https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv").decode()
    return {r["Symbol"]: r["Industry"] for r in csv.DictReader(io.StringIO(b))}


def fetch(ysyms):
    for i in range(0, len(ysyms), 20):
        try:
            GOT.update(sources.yahoo_spark(ysyms[i:i + 20]))
            STATE["errors"] = 0
        except Exception as e:
            STATE["errors"] += 1
            if "429" in str(e):
                STATE["slow_until"] = time.time() + 120      # Yahoo asks us to slow down: do
                return
        time.sleep(0.08)


def daily_bars(y, rng="3mo"):
    df = sources.yahoo_chart(y, "1d", rng)[0].dropna(subset=["close"])
    if y.startswith("^"):              # Yahoo can leave a whole session out of an index's daily bars: rebuild it from 5-minute ones
        m = sources.candles(y, "5m", "5d")[0]
        have = set(df.index.tz_convert(M.IST).date)
        for d, g in m.groupby(m.index.tz_convert(M.IST).date):
            if d not in have:
                df.loc[g.index[0]] = [g["open"].iloc[0], g["high"].max(), g["low"].min(), g["close"].iloc[-1], g["volume"].sum()]
        df = df.sort_index()
    return df


_PREV = {}


def index_prev(y, day, name=None):
    """An index's previous close, once per day. NSE's own file first: on 23 Dec 2026 Yahoo gave the close from two sessions
    earlier. shortcut: an index NSE does not publish (SENSEX) on such a day gets the last 5-minute price, about 0.1% off the
    official close; use BSE's file if that matters."""
    if (y, day) not in _PREV:
        p = None
        try:
            row = archive.indices().get(name or NSE_NAME.get(y))
            p = archive.close_before(row, day) if row else None
        except Exception:
            pass
        if p is None:
            try:
                p = M.previous_close(daily_bars(y), day)
            except Exception:
                pass
        if p is None:
            return None                # not kept: ask again next time
        _PREV[(y, day)] = p
    return _PREV[(y, day)]


def quote_day(t):
    """The IST date of a Yahoo quote time."""
    return datetime.fromtimestamp(t, M.IST).date() if t else M.now_ist().date()


def load_daily(symbols, log=print):
    out, today = {}, M.now_ist().date()
    for i, s in enumerate(symbols):
        try:
            df = daily_bars(s + ".NS")
            past = df[[t.tz_convert(M.IST).date() < today for t in df.index]]
            if len(past) >= 15:
                rng = (past["high"] - past["low"]) / past["close"] * 100
                out[s] = {"pdh": float(past["high"].iloc[-1]), "pdl": float(past["low"].iloc[-1]),
                          "pdc": float(past["close"].iloc[-1]), "range": float(rng.iloc[-20:].mean())}
        except Exception:
            pass
        if i % 50 == 0:
            log(f"daily levels {i}/{len(symbols)}")
        time.sleep(0.2)
    return out


def bars5(closes, open_px=None):
    if closes is None or len(closes) == 0:
        return None
    df = closes.resample("5min", origin=ORIGIN).agg(["first", "max", "min", "last"]).dropna()
    df.columns = ["open", "high", "low", "close"]
    if open_px and len(df):
        df.iloc[0, 0] = open_px
        df.iloc[0, 1] = max(df.iloc[0, 1], open_px)
        df.iloc[0, 2] = min(df.iloc[0, 2], open_px)
    df["volume"] = 0.0
    return df


def path(closes, base):
    if closes is None or not base:
        return []
    m, _ = M.session_minutes(closes.index)
    return [[int(a), round(float(b), 3)] for a, b in zip(m, (closes.values / base - 1) * 100) if 0 <= a <= 375]


def _read(df, daily=None):
    try:
        r = smc.read(df, 2, daily, M.is_open()) if df is not None else None
    except Exception:
        return None
    if not r:
        return None
    st = r["structure"]["last"]
    return {"struct": st and {"type": st["type"], "dir": st["dir"], "time": st["time"]},
            "ob": (r["order_blocks"] or [None])[0], "fvg": (r["fvgs"] or [None])[0], "liq": r["liquidity"],
            "ev": [[int(M.session_minutes(pd.DatetimeIndex([pd.Timestamp(e["time"], unit="s", tz="UTC")]))[0][0]), 1 if e["dir"] == "bull" else -1]
                   for e in r["chart"]["events"] if e["time"] >= int(df.index[0].timestamp())]}


def cycle(stocks_too, structure):
    meta = STATE["meta"]
    syms = list(meta)
    fetch(([s + ".NS" for s in syms] if stocks_too else []) + list(INDICES.values()))
    now_m = M.minute_now()
    if stocks_too:
        stocks = {}
        for s in syms:
            g, q, dly = GOT.get(s + ".NS"), meta[s], STATE["daily"].get(s)
            if g and q.get("day", quote_day(g.get("time"))) != quote_day(g.get("time")):       # NSE is minutes behind: at the open it still has yesterday
                q = {**q, "open": None, "high": None, "low": None, "value_cr": 0}
            ltp = (g or {}).get("ltp") or q.get("ltp")
            prev = (g or {}).get("prev") or q.get("prev")        # Yahoo first: NSE's is not adjusted on a split's ex-date
            cl = g["closes"] if g else None
            opn = q.get("open") or (float(cl.iloc[0]) if cl is not None and len(cl) else None)
            if not (ltp and prev and opn):
                continue
            fo = (ltp / opn - 1) * 100
            ind = STATE["industry"].get(s, "")
            row = {"sym": s, "name": q["name"], "sector": sector_of(s, ind), "ltp": round(ltp, 2), "pct": round((ltp / prev - 1) * 100, 2),
                   "from_open": round(fo, 2), "disp": round(fo / ((dly or {}).get("range") or 2.0), 2), "path": path(cl, opn),
                   "value_cr": q.get("value_cr"), "ffmc": q.get("ffmc", 0)}
            b = bars5(cl, opn)
            if b is not None:
                row["bars"] = [[round(float(x), 2) for x in r] for r in b[["open", "high", "low", "close"]].values]
            if dly:
                row["pdh"], row["pdl"] = round(dly["pdh"], 2), round(dly["pdl"], 2)
                hi = q.get("high") or (g or {}).get("high") or 0          # NSE's day high/low; Yahoo's when NSE is blocked
                lo = q.get("low") or (g or {}).get("low") or 1e12
                row["liq"] = [a for a, hit in (("above PDH", ltp > dly["pdh"]), ("PDH swept", hi > dly["pdh"] >= ltp), ("below PDL", ltp < dly["pdl"]), ("PDL swept", 0 < lo < dly["pdl"] <= ltp)) if hit]
            old = STATE["stocks"].get(s, {})
            if structure or "read" not in old:
                rd = _read(b)
                row["read"] = rd and {k: rd[k] for k in ("struct", "ob", "fvg", "ev")}
            else:
                row["read"] = old.get("read")
            # where the stock stood 15 minutes ago, for the bead's trail
            p = row["path"]
            row["trail"] = next((v for m, v in reversed(p) if m <= now_m - 15), None) if p else None
            stocks[s] = row
        bull = sorted([r for r in stocks.values() if r["from_open"] > 0], key=lambda r: -r["disp"])
        bear = sorted([r for r in stocks.values() if r["from_open"] <= 0], key=lambda r: r["disp"])
        for i, r in enumerate(bull):
            r["rank"], r["side"] = i + 1, "bull"
        for i, r in enumerate(bear):
            r["rank"], r["side"] = i + 1, "bear"
    else:
        stocks = STATE["stocks"]
    idx = {}
    for k, y in INDICES.items():
        g = GOT.get(y)
        if not g or not g["ltp"]:
            continue
        cl = g["closes"]
        prev = index_prev(y, quote_day(g.get("time")))
        base = float(cl.iloc[0]) if len(cl) else g["ltp"]
        b = bars5(cl, base)
        old = STATE["indices"].get(k, {})
        rd = _read(b, STATE["daily_idx"].get(k)) if structure or not old.get("read") else old.get("read")
        idx[k] = {"ltp": round(g["ltp"], 2), "pct": round((g["ltp"] / prev - 1) * 100, 2) if prev else None,
                  "from_open": round((g["ltp"] / base - 1) * 100, 2), "path": path(cl, base),
                  "bars": [[round(float(x), 2) for x in r] for r in b[["open", "high", "low", "close"]].values] if b is not None else [],
                  "read": rd, "expiry": next_expiry(k), "delay": int(time.time() - g["time"]) if g.get("time") else None}
    with LOCK:
        STATE.update(stocks=stocks, indices=idx, time=datetime.now(timezone.utc).isoformat(timespec="seconds"))


def next_expiry(key):
    """Nifty weekly Tuesday, Bank Nifty last Tuesday of the month, Sensex weekly Thursday."""
    hol = M.holidays()
    d = M.now_ist().date()
    for k in range(45):
        x = d + timedelta(days=k)
        if x.weekday() != (3 if key == "SENSEX" else 1):
            continue
        if key == "BANKNIFTY" and (x + timedelta(days=7)).month == x.month:
            continue
        e = x
        while not M.is_trading_day(e, hol):
            e -= timedelta(days=1)
        if e >= d:
            return e.isoformat()
    return None


def snapshot(paths=True):
    with LOCK:
        stocks = list(STATE["stocks"].values())
        idx = dict(STATE["indices"])
    if not paths:
        stocks = [{k: v for k, v in r.items() if k != "path"} for r in stocks]
    secs = {}
    for r in stocks:
        secs.setdefault(r["sector"], []).append(r)
    sectors = sorted([{"name": k, "pct": round(float(np.mean([r["pct"] for r in v])), 2), "up": sum(r["pct"] > 0 for r in v),
                       "down": sum(r["pct"] < 0 for r in v), "n": len(v)} for k, v in secs.items()], key=lambda s: -s["pct"])
    delay = (idx.get("NIFTY") or {}).get("delay")
    meta = M.meta("Yahoo prices, NSE day range", STATE["time"], time.time() - delay if delay is not None else None,
                  "Yahoo is not answering; showing the last prices" if STATE["errors"] else None)
    return {"time": STATE["time"], "meta": meta, "market": M.market_status(), "errors": STATE["errors"], "indices": idx, "stocks": stocks,
            "sectors": sectors, "bull": [r["sym"] for r in sorted(stocks, key=lambda r: r.get("rank", 999)) if r.get("side") == "bull"],
            "bear": [r["sym"] for r in sorted(stocks, key=lambda r: r.get("rank", 999)) if r.get("side") == "bear"]}


def previous(y, t, close):
    """Previous close for a pop-up chart: `close` is right for a stock, not always for an index."""
    return index_prev(y, quote_day(t)) if y.startswith("^") else close


def quote(sym):
    """Fresh last price of one symbol (for the pop-up chart's live candle)."""
    y = INDICES.get(sym, sym if sym.startswith("^") else sym + ".NS")
    m = sources.yahoo_chart(y, "1m", "1d", 8)[1]
    return {"ltp": m.get("regularMarketPrice"), "time": m.get("regularMarketTime"), "prev": previous(y, m.get("regularMarketTime"), m.get("chartPreviousClose"))}


def signs(df, daily):
    """Candlestick patterns of the finished candles, and support and resistance from the daily ones."""
    from lab import signs as G
    done = df.iloc[:-1] if M.is_open() else df
    return {"patterns": [{"time": int(done.index[i].timestamp()), "name": name, "side": side} for i, name, side in G.patterns(done)],
            "levels": G.levels(daily) if daily is not None else []}


PARTNER = {"NIFTY": "BANKNIFTY", "BANKNIFTY": "NIFTY"}      # they move together: a high only one of them makes is a warning


def chart(sym, tf="5m"):
    rng = {"1m": "5d", "5m": "1mo", "15m": "60d", "60m": "2y", "1d": "5y"}[tf]
    y = INDICES.get(sym, sym if sym.startswith("^") else sym + ".NS")
    df, m = sources.candles(y, tf, rng)
    daily = None
    if tf != "1d":
        try:
            daily = daily_bars(y)
        except Exception:
            pass
    other = None
    if sym in PARTNER:
        try:
            other = sources.candles(INDICES[PARTNER[sym]], tf, rng)[0]
        except Exception:
            pass
    rd = smc.read(df, daily=daily, forming=M.is_open(), other=other) if len(df) >= 30 else None
    return {"sym": sym, "tf": tf, "signs": signs(df, df if tf == "1d" else daily), "ltp": m.get("regularMarketPrice"), "prev": previous(y, m.get("regularMarketTime"), M.previous_close(daily if daily is not None else df)),
            "meta": M.meta("Yahoo", m.get("regularMarketTime"), m.get("regularMarketTime")), "candles": [{"time": int(t.timestamp()), "open": r.open, "high": r.high, "low": r.low, "close": r.close, "volume": r.volume}
                        for t, r in df.iterrows()], "read": rd}


def run(log=print):
    last = {"day": None, "nse": 0, "stocks": 0, "struct": 0}
    while True:
        try:
            today = M.now_ist().date()
            if last["day"] != today:
                STATE["industry"], STATE["meta"] = industries(), fno_list()
                last.update(day=today, nse=time.time())
                log(f"{len(STATE['meta'])} F&O stocks; loading daily levels")
                STATE["daily_idx"] = {}
                for k, y in INDICES.items():
                    try:
                        STATE["daily_idx"][k] = daily_bars(y)
                    except Exception:
                        pass
                cycle(True, True)                 # show prices before the slow daily levels arrive
                STATE["daily"] = load_daily(list(STATE["meta"]), log)
            live = M.is_open()
            if M.due(last["nse"], 60, files=True):
                try:
                    STATE["meta"] = fno_list() or STATE["meta"]
                except Exception as e:
                    log(f"NSE list: {e}")
                last["nse"] = time.time()
            slow = time.time() < STATE["slow_until"]
            if (live or not slow) and M.due(last["stocks"], 60 if slow else 12):
                st = time.time() - last["struct"] >= 60
                cycle(True, st)
                if live or time.time() >= STATE["slow_until"]:      # refused after the close: the final prices are still to come
                    last["stocks"] = time.time()
                if st:
                    last["struct"] = time.time()
            elif live and not slow:
                cycle(False, False)
        except Exception as e:
            log(f"feed: {e}")
        time.sleep(4 if M.is_open() else 60)
