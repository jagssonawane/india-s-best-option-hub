"""NSE clock in IST (hours, holidays) and the source label every answer carries."""
import json
import time
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pandas as pd

from sources import get, get_json          # noqa: F401  (M.get / M.get_json across the app)

IST = ZoneInfo("Asia/Kolkata")
DATA = Path(__file__).resolve().parent.parent / "data"
DATA.mkdir(exist_ok=True)
HOLI = DATA / "holidays.json"


def holidays():
    """NSE trading holidays from NSE's public list, refreshed once a week."""
    try:
        d = json.loads(HOLI.read_text())
        if time.time() - d["fetched"] < 7 * 86400:
            return set(d["days"])
    except Exception:
        d = None
    try:
        rows = get_json("https://www.nseindia.com/api/holiday-master?type=trading", 15).get("CM", [])
        days = sorted({datetime.strptime(r["tradingDate"], "%d-%b-%Y").date().isoformat() for r in rows})
        HOLI.write_text(json.dumps({"days": days, "fetched": time.time()}))
        return set(days)
    except Exception:
        return set(d["days"]) if d else set()


def now_ist():
    return datetime.now(IST)


def is_trading_day(d, hol=None):
    return d.weekday() < 5 and d.isoformat() not in (hol if hol is not None else holidays())


def market_status(t=None):
    t = t or now_ist()
    m = t.hour * 60 + t.minute
    if not is_trading_day(t.date()):
        return "closed"
    if m < 555:
        return "pre-open" if m >= 540 else "closed"
    return "open" if m < 930 else "closed"


def last_close():
    """When the newest finished NSE session's daily candle can be downloaded (16:00 IST)."""
    t = now_ist()
    hol = holidays()
    while not (is_trading_day(t.date(), hol) and t.hour >= 16):
        t = (t - timedelta(days=1)).replace(hour=23)
    return t.replace(hour=16, minute=0, second=0, microsecond=0)


def is_open():
    return market_status() == "open"


def due(last, every, files=False):
    """Live prices are polled in the session only. After it: once from 16:00, for the final prices.
    files: also hourly until 21:00, while NSE publishes the day's files."""
    now = time.time()
    if is_open():
        return now - last >= every
    close = last_close().timestamp()
    return last < close or (files and now - close < 5 * 3600 and now - last >= 3600)


def meta(source, as_of, price_time=None, reason=None):
    """Where an answer came from and how fresh it is; the page's source label shows exactly this."""
    late = price_time is None or time.time() - price_time > 120
    state = "eod" if not is_open() else "delayed" if late else "live"
    return {"source": source, "asOf": as_of, "state": state, "stale": bool(reason), "reason": reason}


def session_minutes(idx):
    """Minutes since 09:15 IST for a UTC index, and each bar's IST date."""
    lt = idx.tz_convert(IST)
    return (lt.hour - 9) * 60 + lt.minute - 15, pd.Index(lt.date)


def previous_close(df, day=None):
    """Close of the last day before `day` (default: the newest candle's day). Yahoo's chartPreviousClose is the close before the whole
    range, so on a 5-year chart it is a price from five years ago."""
    days = df.index.tz_convert(IST).date
    past = df["close"][days < (day or days[-1])] if len(df) else df["close"]
    return float(past.iloc[-1]) if len(past) else None


def minute_now():
    t = now_ist()
    return t.hour * 60 + t.minute - 555
