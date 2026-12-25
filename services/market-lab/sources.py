"""The only module that talks to the outside world (NSE, Yahoo, Google News, Wikipedia).

Requests to one host are spaced out, and a host that answers 429 is left alone for as long as it asks;
the other hosts carry on. Callers get plain bytes, JSON or one candle table, never a URL to fetch themselves."""
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import pandas as pd

UA = {"User-Agent": "Mozilla/5.0"}
YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}?interval={}&range={}"
YAHOO_SPARK = "https://query2.finance.yahoo.com/v7/finance/spark?symbols={}&range=1d&interval=1m"
GAP = 0.08
_next, _blocked, _lock = {}, {}, threading.Lock()


def _pause(headers):
    """Seconds to leave a host alone after a 429 (Retry-After when it is a number, else two minutes)."""
    try:
        return min(3600, max(1, int(headers.get("Retry-After"))))
    except (AttributeError, TypeError, ValueError):
        return 120


def get(url, timeout=20, post=None):
    """The answer's bytes; `post` is a JSON body to send."""
    host = urllib.parse.urlsplit(url).netloc
    with _lock:
        now = time.time()
        if now < _blocked.get(host, 0):
            raise RuntimeError(f"429: {host} asked us to wait {int(_blocked[host] - now) + 1}s")
        slot = max(now, _next.get(host, 0))
        _next[host] = slot + GAP
    time.sleep(slot - now)
    try:
        with urllib.request.urlopen(urllib.request.Request(url, post, {**UA, "Content-Type": "application/json", "Accept": "application/json, text/event-stream"} if post else UA), timeout=timeout) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        if e.code == 429:
            with _lock:
                _blocked[host] = time.time() + _pause(e.headers)
        raise


def get_json(url, timeout=20):
    return json.loads(get(url, timeout))


def yahoo_chart(symbol, tf, rng, timeout=20):
    """(candles, meta) for a Yahoo symbol: open/high/low/close/volume on a UTC index, empty rows left in."""
    d = get_json(YAHOO_CHART.format(urllib.parse.quote(symbol), tf, rng), timeout)["chart"]["result"][0]
    o = d["indicators"]["quote"][0]
    return pd.DataFrame({k: o[k] for k in ("open", "high", "low", "close", "volume")},
                        index=pd.to_datetime(d["timestamp"], unit="s", utc=True)), d["meta"]


def candles(symbol, tf, rng, timeout=20):
    """yahoo_chart without the empty rows, and 0 where Yahoo has no volume."""
    df, meta = yahoo_chart(symbol, tf, rng, timeout)
    df = df.dropna(subset=["open", "high", "low", "close"])
    df["volume"] = df["volume"].fillna(0)
    return df, meta


def yahoo_spark(symbols):
    """Today's 1-minute closes and the last price for up to 20 Yahoo symbols in one call."""
    out = {}
    for res in get_json(YAHOO_SPARK.format(",".join(urllib.parse.quote(s) for s in symbols)))["spark"]["result"]:
        r = (res.get("response") or [None])[0]
        if not r or not r.get("timestamp"):
            continue
        m = r["meta"]
        closes = pd.Series(r["indicators"]["quote"][0]["close"], index=pd.to_datetime(r["timestamp"], unit="s", utc=True)).dropna()
        out[res["symbol"]] = {"closes": closes, "ltp": m.get("regularMarketPrice"), "prev": m.get("chartPreviousClose"),
                              "time": m.get("regularMarketTime"), "high": m.get("regularMarketDayHigh"), "low": m.get("regularMarketDayLow")}
    return out
