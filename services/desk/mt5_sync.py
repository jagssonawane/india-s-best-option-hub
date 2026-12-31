"""Copies candles out of an open MetaTrader 5 into CSV files. Runs on Windows Python (under Wine on a Mac), because the
MetaTrader5 package exists only there. Reads prices and nothing else: no order function is called, and the caller
(fx.py) starts it only when the terminal is already open; connect() makes sure it never opens one itself."""
import csv
import ctypes
import json
import os
import sys
import time

import MetaTrader5 as mt5

# Daily first: the screen and the chart need it beside every other length.
FRAMES = {"1d": (mt5.TIMEFRAME_D1, 1500), "60m": (mt5.TIMEFRAME_H1, 5000), "15m": (mt5.TIMEFRAME_M15, 5000), "4h": (mt5.TIMEFRAME_H4, 3000)}
# Copied only for the pair whose chart is open: a day of them is out of date before all pairs are copied.
CHART_FRAMES = {**FRAMES, "1m": (mt5.TIMEFRAME_M1, 5000), "5m": (mt5.TIMEFRAME_M5, 5000)}
ORDER = ["Major", "Metal", "Cross", "Exotic"]
HISTORY = 99000         # 5-minute candles for the playbook: about 16 months
# Two years for the backtester, and some before them for the averages to settle; daily candles are in FRAMES.
LONG = {"1m": (mt5.TIMEFRAME_M1, 760000), "5m": (mt5.TIMEFRAME_M5, 156000), "15m": (mt5.TIMEFRAME_M15, 52000), "30m": (mt5.TIMEFRAME_M30, 26500), "60m": (mt5.TIMEFRAME_H1, 13500), "4h": (mt5.TIMEFRAME_H4, 4000)}
TWO_YEARS = 731 * 86400
META_EVERY = 60         # seconds; each new meta.json makes the open pages test every strategy again


def replace(path, write):
    new = "%s.%d.new" % (path, os.getpid())         # the full copy and the open chart may write the same pair
    with open(new, "w", newline="") as f:
        write(f)
    os.replace(new, path)


def bars_of(name, frame, count, tries=3):
    """The first request only makes the terminal fetch the history, so ask again when it is short."""
    for i in range(tries):
        bars = mt5.copy_rates_from_pos(name, frame, 0, count)
        if bars is not None and len(bars) >= count:
            break
        if i < tries - 1:
            time.sleep(1)
    return bars


def save(sym, tf, bars, out):
    if bars is None or not len(bars):
        return False
    os.makedirs(os.path.join(out, tf), exist_ok=True)
    rows = [[int(b["time"]), b["open"], b["high"], b["low"], b["close"], int(b["tick_volume"]), int(b["spread"])] for b in bars]
    replace(os.path.join(out, tf, sym + ".csv"), lambda f: csv.writer(f).writerows([["time", "open", "high", "low", "close", "volume", "spread"]] + rows))
    return True


def history(sym, name, out, tf=None):
    """A file of closed candles: the first copy takes them all, later ones add what is new. Without `tf` the playbook's own 5-minute
    candles, else the backtester's two years; those are copied whole again while they are shorter than that."""
    frame, count = LONG[tf] if tf else (mt5.TIMEFRAME_M5, HISTORY)
    few = 20000 if tf == "1m" else 1000
    path, last = os.path.join(out, *(["long", tf] if tf else ["play"]), sym + ".csv"), 0
    if os.path.exists(path):
        with open(path, "rb") as f:
            f.seek(max(0, os.path.getsize(path) - 200))
            line = f.read().split(b"\n")[-2:]
        last = int(line[0].split(b",")[0]) if len(line) == 2 and line[1] == b"" and line[0][:1].isdigit() else 0      # a half-written last line: copy it all again
        if tf and last:
            with open(path) as f:
                f.readline()
                last = last if int(f.readline().split(",")[0]) < time.time() - TWO_YEARS else 0
    bars = bars_of(name, frame, few, 1) if last else None
    if bars is None or not len(bars) or bars[0]["time"] > last:
        bars, last = bars_of(name, frame, count, 3), 0
    if bars is None or not len(bars):
        return False
    # whole columns at once: 760,000 candles field by field take longer than the caller waits
    columns = (bars[k][:-1].tolist() for k in ("time", "open", "high", "low", "close", "tick_volume", "spread"))
    rows = ["%d,%r,%r,%r,%r,%d,%d\n" % b for b in zip(*columns) if b[0] > last]
    if last:
        with open(path, "a", newline="") as f:
            f.write("".join(rows))
    else:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        replace(path, lambda f: f.write("time,open,high,low,close,volume,spread\n" + "".join(rows)))
    return True


def copy_pair(sym, name, out):
    for frame, count in FRAMES.values():
        mt5.copy_rates_from_pos(name, frame, 0, count)
    time.sleep(0.5)
    for tf, (frame, count) in FRAMES.items():
        save(sym, tf, bars_of(name, frame, count), out)


def connect():
    """Connects to the open MetaTrader. When that does not answer, initialize() starts another copy of it, at every try. So this
    program first takes away its own ability to start programs: Windows' CreateProcess here only answers "failed"."""
    k = ctypes.WinDLL("kernel32")
    for name in ("CreateProcessW", "CreateProcessA"):
        at, old = ctypes.cast(getattr(k, name), ctypes.c_void_p), ctypes.c_ulong()
        if not k.VirtualProtect(at, ctypes.c_size_t(3), 0x40, ctypes.byref(old)):
            sys.exit("Not connected: MetaTrader could have been started again")
        ctypes.memmove(at, b"\x31\xc0\xc3", 3)         # xor eax, eax; ret
    if not mt5.initialize(timeout=20000):
        sys.exit("MetaTrader did not answer: %s" % (mt5.last_error(),))


def main(pairs_file, out):
    """The very first copy takes about 40 seconds a pair, because the terminal downloads years of history. So every pair is
    saved as it arrives, the favourites and then the main ones first, and a stopped copy goes on where the terminal's own history ends."""
    with open(pairs_file) as f:
        pairs = json.load(f)
    try:
        with open(os.path.join(out, "favourites.json")) as f:
            first = json.load(f)
    except (OSError, ValueError):
        first = []
    pairs.sort(key=lambda p: (p["sym"] not in first, ORDER.index(p["group"])))
    connect()
    try:
        found = {}
        for p in pairs:
            name = next((n for n in p["broker"] if mt5.symbol_select(n, True)), None)
            if name:
                found[p["sym"]] = name
        time.sleep(3)
        account = mt5.account_info()
        server = account.server if account else None
        meta_file = os.path.join(out, "meta.json")
        try:
            with open(meta_file) as f:
                old = json.load(f)
            info = old["pairs"] if old["server"] == server else {}
        except (OSError, ValueError, KeyError):
            info = {}
        saved = 0
        for i, (sym, n) in enumerate(found.items(), 1):
            copy_pair(sym, n, out)
            s = mt5.symbol_info(n)
            info[sym] = {"broker": n, "digits": s.digits, "point": s.point, "spread": s.spread, "contract": s.trade_contract_size}
            if i == len(found) or time.time() - saved > META_EVERY:
                saved = time.time()
                meta = {"synced": saved, "server": server, "pairs": info, "absent": [p["sym"] for p in pairs if p["sym"] not in found]}
                replace(meta_file, lambda f: json.dump(meta, f))
            print("%d/%d" % (i, len(found)), flush=True)
    finally:
        mt5.shutdown()


def live(out):
    """For an open chart: each input line [pair, broker's name, candle length] copies that pair again. With "tick" at the end it
    only answers with the price and the last two candles, with "history" it brings the playbook's 5-minute candles up to date, with "long" the backtester's. Ends with its input."""
    connect()
    try:
        for line in iter(sys.stdin.readline, ""):
            sym, name, tf, *tick = json.loads(line)
            mt5.symbol_select(name, True)
            if tick in (["history"], ["long"]):
                print("ok" if history(sym, name, out, tf if tick == ["long"] else None) else "none", flush=True)
                continue
            if tick:
                now, bars = mt5.symbol_info_tick(name), mt5.copy_rates_from_pos(name, CHART_FRAMES[tf][0], 0, 2)
                ok = now is not None and bars is not None and len(bars)
                print(json.dumps({"bid": now.bid, "ask": now.ask, "at": int(now.time), "bars": [[int(b["time"]), *(float(b[k]) for k in ("open", "high", "low", "close")), int(b["tick_volume"])] for b in bars]}) if ok else "none", flush=True)
                continue
            done = [save(sym, k, bars_of(name, *CHART_FRAMES[k], tries=1 if os.path.exists(os.path.join(out, k, sym + ".csv")) else 3), out) for k in {"1d", tf}]
            print("ok" if all(done) else "none", flush=True)
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    live(sys.argv[2]) if sys.argv[1] == "live" else main(sys.argv[1], sys.argv[2])
