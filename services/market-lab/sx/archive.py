"""Backup for NSE's MCP servers (nse.py), and the index member lists they lack, from NSE's static archive files:
end-of-day prices with volume, index closes with PE, and the member list of each index. Moves are the last
trading day's; Yahoo overlays live prices on top (see live.price and live.index_value)."""
import csv
import io
import time
from datetime import datetime, timedelta

from sm import market as M
from sx import nse

ARCH = "https://nsearchives.nseindia.com"
_C = {}
INDEX_FILE = {"NIFTY FINANCIAL SERVICES": "niftyfinance", "NIFTY INFRASTRUCTURE": "niftyinfra", "NIFTY HEALTHCARE INDEX": "niftyhealthcare"}


def _latest(path, ttl):
    """Newest day's file: the archive is named by date, so step back over weekends and holidays."""
    hit = _C.get(path)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    d = M.now_ist().date()
    for _ in range(7):
        try:
            b = M.get(f"{ARCH}/{d.strftime(path)}", 20).decode()
            _C[path] = (time.time(), b)
            return b
        except Exception:
            d -= timedelta(days=1)
    raise RuntimeError(f"no recent file for {path}")


def _f(x):
    try:
        return float(str(x).strip())
    except ValueError:
        return None


def bhav():
    """Every EQ stock of the last trading day: price, move, volume, traded value."""
    rows = csv.DictReader(io.StringIO(_latest("products/content/sec_bhavdata_full_%d%m%Y.csv", 900).replace(", ", ",")))
    out = {}
    for r in rows:
        if r["SERIES"] != "EQ":
            continue
        c, p = _f(r["CLOSE_PRICE"]), _f(r["PREV_CLOSE"])
        out[r["SYMBOL"]] = {"sym": r["SYMBOL"], "ltp": c, "pct": round((c / p - 1) * 100, 2) if c and p else None, "prev": p,
                            "open": _f(r["OPEN_PRICE"]), "high": _f(r["HIGH_PRICE"]), "low": _f(r["LOW_PRICE"]),
                            "volume": _f(r["TTL_TRD_QNTY"]) or 0, "value_cr": round((_f(r["TURNOVER_LACS"]) or 0) / 100, 2),
                            "ffmc": 0, "high52": None, "low52": None}
    return out


def members(index):
    """Symbols in an NSE index; None when NSE publishes no list file for it."""
    if index in _C:
        return _C[index]
    x = INDEX_FILE.get(index) or index.lower().replace(" ", "")
    for url in (f"{ARCH}/content/indices/ind_{x}list.csv", f"{ARCH}/content/indices/ind_{x}_list.csv"):   # NSE names them both ways
        try:
            b = M.get(url, 20)
        except Exception:
            continue
        _C[index] = [r["Symbol"] for r in csv.DictReader(io.StringIO(b.decode()))]
        return _C[index]
    _C[index] = None
    return None


def watch(index, day):
    """One row per member of an index, from a day's rows (bhav, or nse.stocks)."""
    syms = members(index)
    if syms is None:
        raise RuntimeError(f"no member list for {index}")
    return {s: {**day[s], "name": s.title()} for s in syms if s in day}


def close_before(row, day):
    """An index's close on the last trading day before `day`; None when the file is older than that."""
    if row["date"] >= day:
        return row["prev"] if row["date"] == day else None
    d = row["date"] + timedelta(days=1)
    while d < day:
        if M.is_trading_day(d):
            return None
        d += timedelta(days=1)
    return row["last"]


def indices():
    """Every index's last official close: NSE's MCP server, else the index-close file (no 1-week / 1-year or breadth columns)."""
    try:
        return nse.closing_indices()
    except Exception:
        pass
    rows = csv.DictReader(io.StringIO(_latest("content/indices/ind_close_all_%d%m%Y.csv", 900)))
    out = {}
    for r in rows:
        name, last, chg = r["Index Name"].upper(), _f(r["Closing Index Value"]), _f(r["Points Change"])
        out[name] = {"name": name, "date": datetime.strptime(r["Index Date"].strip(), "%d-%m-%Y").date(), "last": last, "pct": _f(r["Change(%)"]), "chg": chg, "prev": round(last - chg, 2) if last is not None and chg is not None else None,
                     "w1": None, "m1": None, "y1": None, "pe": _f(r["P/E"]), "adv": None, "dec": None, "high52": None, "low52": None,
                     "open": _f(r["Open Index Value"])}
    return out
