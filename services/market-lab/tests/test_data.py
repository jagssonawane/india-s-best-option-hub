"""Run: python -m unittest discover tests. Recorded answers only: nothing here reaches a real service."""
import io
import sys
import time
import unittest
import urllib.error
from datetime import date, datetime
from email.message import Message
from pathlib import Path
from unittest import mock

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import app              # noqa: E402
from lab import signs, swing_live  # noqa: E402
import numpy as np       # noqa: E402
import sources          # noqa: E402
from sm import feed     # noqa: E402
from sm import market   # noqa: E402
from sm import smc      # noqa: E402
from sx import archive  # noqa: E402
from sx import live     # noqa: E402
from sx import nse      # noqa: E402

CHART = {"chart": {"result": [{"timestamp": [1000, 2000, 3000], "meta": {"regularMarketPrice": 12.0, "chartPreviousClose": 9.0},
                               "indicators": {"quote": [{"open": [10, None, 11], "high": [11, None, 12], "low": [9, None, 10],
                                                         "close": [10.5, None, 11.5], "volume": [100, None, None]}]}}]}}


class SmartMoneyRead(unittest.TestCase):
    def frame(self, rows, freq):
        i = pd.date_range("2026-11-02 03:45", periods=len(rows), freq=freq, tz="UTC")
        return pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=i).assign(volume=10.0)

    def test_a_touched_gap_says_how_deep_price_has_been(self):
        flat = [(10, 10.4, 9.6, 10)] * 12
        up = flat + [(10, 11, 9, 10), (11, 15, 11, 15), (15, 16, 14, 15)]              # gap 11 to 14
        gaps = lambda rows: [(g["kind"], g["dir"], g["lo"], g["hi"], g["tested"], g.get("left")) for g in smc.read(self.frame(rows, "D"))["chart"]["fvgs"]]
        self.assertEqual(gaps(up), [("FVG", 1, 11, 14, False, None)])
        back = up + [(15, 15, 12, 14.5), (14.5, 15, 13, 14)]                            # two wicks into it, closes at its edge or above
        self.assertEqual(gaps(back), [("FVG", 1, 11, 14, True, 12)])
        self.assertEqual(gaps([(-o, -l, -h, -c) for o, h, l, c in back]), [("FVG", -1, -14, -11, True, -12)])
        for last in [(15, 15, 12, 13), (15, 15, 10, 10.5), (15, 15, 11, 15)]:            # a close inside, one beyond, a wick through all of it
            self.assertEqual(gaps(up + [last]), [])
            self.assertEqual(gaps(up + [last, (15, 17, 14.5, 16)]), [])                 # it does not come back
            self.assertEqual(gaps([(-o, -l, -h, -c) for o, h, l, c in up + [last]]), [])

    def test_an_unfinished_candle_concludes_nothing(self):
        rows = [(100, 101, 99, 100)] * 12 + [(100, 104, 100, 103)] + [(100, 101, 99, 100)] * 8 + [(100, 110, 100, 109)]
        full, open_ = (smc.read(self.frame(rows, "D"), forming=f) for f in (False, True))
        self.assertEqual(full["structure"]["last"]["dir"], "bull")
        self.assertIsNone(open_["structure"]["last"])
        self.assertEqual(open_["price"], 109)

    def test_the_week_and_month_before(self):
        rows = [(100, 101 + i / 10, 99 - i / 10, 100) for i in range(60)]
        levels = {x["label"]: x["price"] for x in smc.read(self.frame(rows, "D"))["liquidity"]["levels"]}
        # 2 Nov + 59 days is Thu 31 Dec: the week before ends on Sun 27 Dec (day 55), the month before on 30 Nov (day 28)
        self.assertEqual({k: levels[k] for k in ("PWH", "PWL")}, {"PWH": 106.5, "PWL": 93.5})
        self.assertNotIn("PMH", levels)                                                 # November may have begun before these candles

    def test_daily_candles_have_dates_and_no_values_of_the_day_s_minutes(self):
        rows = [(100, 101, 99, 100)] * 39 + [(100, 100.5, 90, 91)]
        day, five = (smc.read(self.frame(rows, f)) for f in ("D", "5min"))
        self.assertEqual((day["liquidity"]["swept"], day["liquidity"]["beyond"]), ([], ["PDL"]))      # it closed under it: no sweep
        self.assertEqual({e["time"] for e in day["events"]}, {"11 Dec"})
        for k in ("or_hi", "or_lo"):
            self.assertNotIn(k, day["liquidity"])
            self.assertIn(k, five["liquidity"])
        self.assertFalse({"vwap", "buyers_pct"} & set(day))
        self.assertTrue({"vwap", "buyers_pct"} <= set(five))


class PollingHours(unittest.TestCase):
    """Thursday 24 Dec 2026 is a session, Friday 25 a holiday."""

    def due(self, day, hour, minute, last, **k):
        now = datetime(2026, 12, day, hour, minute, tzinfo=market.IST)
        at = datetime(2026, 12, *last, tzinfo=market.IST).timestamp()
        with mock.patch.object(market, "now_ist", lambda: now), mock.patch.object(market, "holidays", lambda: {"2026-12-25"}), \
                mock.patch.object(market.time, "time", lambda: now.timestamp()):
            return market.due(at, 60, **k)

    def test_prices_are_polled_in_the_session_only(self):
        self.assertTrue(self.due(24, 10, 0, (24, 9, 58)))
        self.assertFalse(self.due(24, 15, 45, (24, 15, 29)))
        self.assertTrue(self.due(24, 16, 1, (24, 15, 29)))         # the final prices, once
        self.assertFalse(self.due(24, 22, 0, (24, 16, 1)))
        self.assertFalse(self.due(25, 11, 0, (24, 16, 1)))
        self.assertFalse(self.due(28, 9, 0, (24, 16, 1)))

    def test_day_files_are_looked_for_until_nine(self):
        self.assertTrue(self.due(24, 18, 0, (24, 16, 1), files=True))
        self.assertFalse(self.due(24, 18, 0, (24, 17, 30), files=True))
        self.assertFalse(self.due(24, 22, 0, (24, 16, 1), files=True))


class PreviousClose(unittest.TestCase):
    """BOSCHLTD, 23 Dec 2026: NSE still listed the close from before the split (54,735), Yahoo the adjusted one (2,735)."""

    def test_sector_map_measures_against_yahoos_close(self):
        state = {"stocks": {"BOSCHLTD": {"ltp": 54735.0, "prev": 56600.0, "pct": -3.3}},
                 "spark": {"BOSCHLTD.NS": {"ltp": 3075.0, "prev": 2735.0, "time": time.time()}}}
        with mock.patch.dict(live.S, state):
            self.assertEqual(live.price("BOSCHLTD")["pct"], 12.43)

    def test_older_yahoo_price_beats_yesterdays_file_when_nse_refuses(self):
        state = {"stocks": {"RELIANCE": {"ltp": 1235.0, "prev": 1235.5, "pct": -0.04}}, "nse_off": time.time() + 600,
                 "spark": {"RELIANCE.NS": {"ltp": 1225.8, "prev": 1235.0, "time": time.time() - 300}}}
        with mock.patch.dict(live.S, state):
            p = live.price("RELIANCE")
        self.assertEqual((p["ltp"], p["pct"], p["live"]), (1225.8, -0.74, False))

    def test_smart_money_measures_against_yahoos_close(self):
        closes = pd.Series([2815.0, 3075.0], index=pd.to_datetime([1797997500, 1797997560], unit="s", utc=True))
        state = {"meta": {"BOSCHLTD": {"name": "Bosch", "open": 2815, "high": 3130, "low": 2765, "prev": 54735, "ltp": 3075}},
                 "stocks": {}, "indices": {}, "daily": {}, "industry": {}}
        got = {"BOSCHLTD.NS": {"closes": closes, "ltp": 3075.0, "prev": 2735.0, "time": time.time()}}
        with mock.patch.dict(feed.STATE, state), mock.patch.dict(feed.GOT, got, clear=True), mock.patch.object(feed, "fetch"):
            feed.cycle(True, False)
            self.assertEqual(feed.STATE["stocks"]["BOSCHLTD"]["pct"], 12.43)


class ChartPreviousClose(unittest.TestCase):
    def test_is_yesterdays_close_not_the_start_of_the_range(self):
        ix = pd.to_datetime(["2021-12-23 03:45", "2026-12-22 03:45", "2026-12-23 03:45"], utc=True)
        self.assertEqual(market.previous_close(pd.DataFrame({"close": [3660.0, 2495.0, 2498.2]}, index=ix)), 2495.0)
        self.assertIsNone(market.previous_close(pd.DataFrame({"close": [1.0]}, index=ix[:1])))


class NseServer(unittest.TestCase):
    """Answers recorded on 23 Dec 2026."""
    def setUp(self):
        nse._C.clear()
        self.addCleanup(nse._C.clear)

    @staticmethod
    def row(sym, prev, last, chg):
        return {"symbol": sym, "series": "EQ", "openPrice": last, "highPrice": last, "lowPrice": last, "preClosePrice": prev, "lastTradedPrice": last, "change": chg,
                "volume": 5, "value": 1.5, "fiftyTwoWeekHigh": last, "fiftyTwoWeekLow": last, "latestTimestamp": "2026-12-23 16:00:27"}

    def test_split_day_and_official_close(self):
        rows = [self.row("BOSCHLTD", 54735, 3270, 535), self.row("5PAISA", 299.8, 303, 3.2)]

        def call(server, tool, **a):
            if tool == "get_bulk_quote":
                return {"quotes": [{"symbol": "5PAISA", "close": 298.95, "date": "2026-12-23"}, {"symbol": "BOSCHLTD", "close": 54735, "date": "2026-12-22"}]}
            return {"stocks": [r for r in rows if r["symbol"].startswith(a["symbolFilter"])]}
        with mock.patch.object(nse, "call", side_effect=call):
            got = nse.stocks(["BOSCHLTD", "5PAISA", "GONE"])
        self.assertEqual({s: (r["ltp"], r["prev"], r["pct"], r["live"]) for s, r in got.items()},
                         {"BOSCHLTD": (3270, 2735, 19.56, False), "5PAISA": (298.95, 299.8, -0.28, False)})

    def test_yesterdays_open_is_not_used_in_the_first_minutes(self):
        t = datetime(2026, 12, 24, 9, 16, tzinfo=market.IST).timestamp()
        got = {"X.NS": {"closes": pd.Series([102.0, 103.0], index=pd.to_datetime([t - 60, t], unit="s", utc=True)), "ltp": 103.0, "prev": 100.0, "time": t}}
        meta = {"X": {"name": "X", "open": 90, "high": 101, "low": 89, "prev": 91, "ltp": 100, "value_cr": 50, "day": date(2026, 12, 23)}}
        with mock.patch.dict(feed.STATE, {"meta": meta, "stocks": {}, "indices": {}, "daily": {}, "industry": {}}), \
             mock.patch.dict(feed.GOT, got, clear=True), mock.patch.object(feed, "fetch"):
            feed.cycle(True, False)
            self.assertEqual((feed.STATE["stocks"]["X"]["from_open"], feed.STATE["stocks"]["X"]["value_cr"]), (0.98, 0))


class IndexPreviousClose(unittest.TestCase):
    """23 Dec 2026: Yahoo had no 22 Dec bar for NIFTY and gave 18 Dec's close (25,728.6) as the previous one."""
    TUE, WED = date(2026, 12, 22), date(2026, 12, 23)
    ROW = {"date": TUE, "last": 25465.2, "prev": 25562.55}

    def setUp(self):
        feed._PREV.clear()
        p = mock.patch.object(market, "holidays", return_value={})
        p.start()
        self.addCleanup(p.stop)

    def test_nse_file_by_its_date(self):
        self.assertEqual(archive.close_before(self.ROW, self.WED), 25465.2)      # yesterday's file
        self.assertEqual(archive.close_before(self.ROW, self.TUE), 25562.55)     # today's file is out
        self.assertIsNone(archive.close_before(self.ROW, date(2026, 12, 24)))    # a session is missing in between
        self.assertEqual(archive.close_before({**self.ROW, "date": date(2026, 12, 18)}, date(2026, 12, 21)), 25465.2)   # weekend

    def test_sector_map_and_smart_money_use_it(self):
        t = datetime(2026, 12, 23, 13, 0, tzinfo=market.IST).timestamp()
        got = {"^NSEI": {"closes": pd.Series([25423.6], index=pd.to_datetime([t], unit="s", utc=True)), "ltp": 25423.6, "prev": 25728.6, "time": t}}
        with mock.patch.object(archive, "indices", return_value={"NIFTY 50": self.ROW}), \
             mock.patch.dict(live.S, {"indices": {"NIFTY 50": self.ROW}, "spark": got}), mock.patch.dict(feed.GOT, got, clear=True), \
             mock.patch.dict(feed.STATE, {"indices": {}}), mock.patch.object(feed, "fetch"), mock.patch.object(feed, "next_expiry"):
            feed.cycle(False, False)
            self.assertEqual((live.index_value("NIFTY 50")["pct"], feed.STATE["indices"]["NIFTY"]["pct"]), (-0.16, -0.16))

    def test_missing_session_is_rebuilt_from_five_minute_bars(self):
        def bars(rows):
            return pd.DataFrame([[c, c + 1, c - 1, c, 0.0] for _, c in rows], columns=["open", "high", "low", "close", "volume"],
                                index=pd.to_datetime([t for t, _ in rows], utc=True))
        daily = bars([("2026-12-21 03:45", 83277.0), ("2026-12-23 03:45", 82800.0)])
        five = bars([("2026-12-22 03:45", 83000.0), ("2026-12-22 09:55", 82756.0), ("2026-12-23 03:45", 82800.0)])
        with mock.patch.object(sources, "yahoo_chart", return_value=(daily, {})), mock.patch.object(sources, "candles", return_value=(five, {})), \
             mock.patch.object(archive, "indices", return_value={}):
            self.assertEqual(feed.index_prev("^BSESN", self.WED), 82756.0)


class Sources(unittest.TestCase):
    def setUp(self):
        sources._blocked.clear()

    def test_candles_drop_empty_rows_and_fill_volume(self):
        with mock.patch.object(sources, "get_json", return_value=CHART):
            df, meta = sources.candles("X.NS", "1d", "5y")
        self.assertEqual((len(df), df["volume"].tolist(), meta["regularMarketPrice"]), (2, [100, 0], 12.0))

    def test_429_blocks_that_host_only(self):
        h = Message()
        h["Retry-After"] = "30"
        busy = urllib.error.HTTPError("u", 429, "Too Many Requests", h, io.BytesIO())
        with mock.patch("urllib.request.urlopen", side_effect=busy):
            with self.assertRaises(urllib.error.HTTPError):
                sources.get("https://a.test/x")
        with mock.patch("urllib.request.urlopen") as o:
            o.return_value.__enter__.return_value.read.return_value = b"ok"
            with self.assertRaisesRegex(RuntimeError, "429"):
                sources.get("https://a.test/y")
            self.assertEqual(sources.get("https://b.test/y"), b"ok")
            self.assertEqual(o.call_count, 1)


class Labels(unittest.TestCase):
    def test_state_follows_market_and_price_age(self):
        now = time.time()
        with mock.patch.object(market, "is_open", return_value=True):
            self.assertEqual(market.meta("x", now, now)["state"], "live")
            self.assertEqual(market.meta("x", now, now - 900)["state"], "delayed")
            self.assertEqual(market.meta("x", now)["state"], "delayed")
        with mock.patch.object(market, "is_open", return_value=False):
            self.assertEqual(market.meta("x", now, now)["state"], "eod")

    def test_last_good_answer_is_marked_stale(self):
        def down():
            raise OSError("down")
        app._GOOD.clear()
        with self.assertRaises(OSError):
            app.last_good("k", down)
        app.last_good("k", lambda: {"v": 1, "meta": {"stale": False, "reason": None}})
        kept = app.last_good("k", down)
        self.assertEqual((kept["v"], kept["meta"]["stale"]), (1, True))
        self.assertIn("down", kept["meta"]["reason"])


class Radar(unittest.TestCase):
    def test_last_close_skips_the_running_day_the_weekend_and_holidays(self):
        for now, want in (("2026-12-24 15:59", "2026-12-23"), ("2026-12-24 16:00", "2026-12-24"), ("2026-12-28 10:00", "2026-12-24")):
            t = datetime.fromisoformat(now).replace(tzinfo=market.IST)
            with mock.patch.object(market, "now_ist", return_value=t), mock.patch.object(market, "holidays", return_value={"2026-12-25"}):
                self.assertEqual(str(market.last_close().date()), want)

    def test_file_of_the_evening_before_is_stale_after_the_close(self):
        """23 Dec 2026: files saved at 22:00 the evening before were not yet 18 hours old at 16:02, so the scan missed the day."""
        close = datetime(2026, 12, 23, 16, tzinfo=market.IST)
        path = mock.Mock()
        path.stat.return_value.st_mtime = close.timestamp() - 17.9 * 3600
        with mock.patch.object(market, "last_close", return_value=close), mock.patch.object(swing_live.B, "path", return_value=path):
            self.assertTrue(swing_live._stale("TCS"))

    def test_live_price_marks_the_crossing_once_and_keeps_it(self):
        live = {"forming": [{"sym": "LTTS", "state": "FORMING", "trigger": 100.0}, {"sym": "OLD", "state": "FORMING", "trigger": 5.0}], "signals": [], "open": []}
        up = swing_live.check(live, {"LTTS": 101.0}.get, 10)
        self.assertEqual((up["forming"][0]["now"], up["forming"][0]["crossed"], up["live_at"]), (101.0, 10, 10))
        self.assertNotIn("now", up["forming"][1])          # no live price: nothing claimed
        back = swing_live.check(up, {"LTTS": 99.0}.get, 70)["forming"][0]
        self.assertEqual((back["now"], back["crossed"]), (99.0, 10))
        self.assertNotIn("live_at", swing_live.check(live, lambda s: None, 10))

    def test_profile_is_redone_while_only_the_sizes_are_unknown(self):
        known, unknown = [{"k": "Realty"}], [{"k": "Unknown"}]
        self.assertTrue(swing_live.profile_unknown({"Sector": known, "Company size": unknown}))
        self.assertFalse(swing_live.profile_unknown({"Sector": known + unknown, "Company size": [{"k": "Mid cap"}]}))
        self.assertFalse(swing_live.profile_unknown({}))


def candles(rows, start="2026-01-01"):
    d = pd.DataFrame(rows, columns=["open", "high", "low", "close"], index=pd.bdate_range(start, periods=len(rows), tz=market.IST), dtype=float)
    return d.assign(volume=1000.0)


class Signs(unittest.TestCase):
    def walk(self, n=700, seed=3):
        r = np.random.default_rng(seed)
        c = 100 * np.exp(np.cumsum(r.normal(0.001, 0.015, n)))
        o = np.r_[c[0], c[:-1]] * (1 + r.normal(0, 0.003, n))
        return candles(np.c_[o, np.maximum(o, c) * 1.005, np.minimum(o, c) * 0.995, c], "2024-01-01")

    def test_nothing_changes_when_later_candles_arrive(self):
        d = self.walk()
        full, cut = signs.breakout(d, 50), signs.breakout(d.iloc[:500], 50)
        for k in ("near", "broke"):
            self.assertTrue((full[k][:500] == cut[k]).all())
            self.assertTrue(full[k].any())
        self.assertEqual([p for p in signs.patterns(d) if p[0] < 500], signs.patterns(d.iloc[:500]))

    def test_a_breakout_needs_a_high_that_stood_and_a_close_above_it(self):
        rows = [[90 + i * 0.2] * 4 for i in range(50)] + [[100, 104, 99, 100]] + [[100 + i * 0.35, 101 + i * 0.35, 99.5 + i * 0.35, 100.5 + i * 0.35] for i in range(9)]
        b = signs.breakout(candles(rows + [[103, 106, 103, 105]]), 50)
        self.assertEqual((b["top"][-1], b["age"][-1], bool(b["broke"][-1]), bool(b["near"][-2]), bool(b["broke"][51])), (104, 10, True, True, False))

    def test_weeks_and_months_know_whether_they_are_finished(self):
        d = candles([[1, 2, 0.5, 1]] * 8, "2026-12-21")                   # Monday 21 to Wednesday 30 December
        k, done = signs.frame(d, "1w")
        self.assertEqual((len(k), k.volume.iloc[0], done), (2, 5000.0, False))
        self.assertTrue(signs.frame(d.iloc[:5], "1w")[1])
        self.assertFalse(signs.frame(d, "1M")[1])
        self.assertTrue(signs.frame(candles([[1, 2, 0.5, 1]] * 9, "2026-12-21"), "1M")[1])

    def test_patterns_after_a_fall_and_upside_down_after_a_rise(self):
        fall = [[130 - i, 130.5 - i, 128.5 - i, 129 - i] for i in range(25)]
        d = candles(fall + [[104.5, 107.5, 104, 107]])
        self.assertEqual(signs.patterns(d)[-1], (25, "Bullish engulfing", 1))
        up = 300 - d[["open", "low", "high", "close"]].set_axis(["open", "high", "low", "close"], axis=1)
        self.assertEqual(signs.patterns(up.assign(volume=1.0))[-1], (25, "Bearish engulfing", -1))
        self.assertEqual(signs.patterns(candles(fall + [[104, 104.3, 100, 104.2]]))[-1][1], "Dragonfly doji")

    def test_the_other_patterns(self):
        fall = [[130 - i, 130.5 - i, 128.5 - i, 129 - i] for i in range(25)]                # the last one opens at 106 and closes at 105
        big = [105, 105.2, 100.8, 101]
        for rows, name, mirror in (([[104, 104.3, 100, 103.4]], "Hammer", "Shooting star"),
                                   ([[103.4, 107, 103.3, 104.2]], "Inverted hammer", "Hanging man"),
                                   ([[104, 105.5, 102.5, 104.05]], "Doji after a fall", "Doji after a rise"),
                                   ([big, [102, 103.2, 101.8, 103]], "Bullish harami", "Bearish harami"),
                                   ([big, [102, 103.2, 101.8, 103], [103, 105.8, 102.8, 105.5]], "Three inside up", "Three inside down"),
                                   ([big, [100.9, 105.8, 100.7, 105.5], [105.5, 107, 105.2, 106.8]], "Three outside up", "Three outside down"),
                                   ([big, [101.5, 103.6, 100.8, 103.4]], "Tweezer bottom", "Tweezer top"),
                                   ([big, [105.5, 108.2, 105.4, 108]], "Bullish kicker", "Bearish kicker"),
                                   ([[101, 105.9, 100.9, 105.8]], "Bullish marubozu", "Bearish marubozu"),
                                   ([[101, 105.3, 100.8, 105], [104.5, 104.8, 103.5, 104], [104, 104.3, 103, 103.5], [103.5, 104, 102.8, 103.2], [103.3, 106.5, 103.1, 106.2]], "Rising three methods", "Falling three methods")):
            d = candles(fall + rows)
            self.assertEqual(signs.patterns(d)[-1][1:], (name, 1))
            up = pd.DataFrame({"open": -d.open + 300, "high": -d.low + 300, "low": -d.high + 300, "close": -d.close + 300}, index=d.index).assign(volume=1.0)
            self.assertEqual(signs.patterns(up)[-1][1:], (mirror, -1))

    def test_levels_lie_on_their_side_of_the_price(self):
        got = signs.levels(self.walk())
        self.assertTrue(got)
        for g in got:
            self.assertTrue(g["dist_pct"] <= 0 if g["side"] > 0 else g["dist_pct"] >= 0)
        self.assertTrue(all(g["touches"] > 1 or g["name"] for g in got))

    def test_momentum_ranks_at_the_last_finished_month_and_goes_to_cash(self):
        days = [x.date() for x in pd.bdate_range("2025-06-02", "2026-12-15")]
        closes = {f"S{i}": pd.Series(np.linspace(100, 100 + 10 * i, len(days)), index=days) for i in range(25)}
        m = swing_live.momentum(closes, {d: True for d in days})
        self.assertEqual((m["ranked"], len(m["stocks"]), m["stocks"][0]["sym"], m["stocks"][0]["new"], m["cash"]), ("2026-11-30", 20, "S24", False, False))
        off = swing_live.momentum(closes, {d: d.month != 11 for d in days})
        self.assertEqual((off["cash"], off["stocks"], len(off["sell"])), (True, [], 20))


class PdfSetups(unittest.TestCase):
    NIFTY = pd.DataFrame({"c": 1.0, "sma200": 1.0, "roc63": 0.0}, index=[pd.Timestamp("2023-01-02").date()])

    def features(self, rows, start="2024-01-01"):
        return swing_live.S.features(candles(rows, start), self.NIFTY)

    def test_none_of_them_looks_ahead(self):
        r = np.random.default_rng(5)
        n = 900
        c = 100 * np.exp(np.cumsum(r.normal(0.0012, 0.017, n)))
        o = np.r_[c[0], c[:-1]]
        d = candles(np.c_[o, np.maximum(o, c) * 1.004, np.minimum(o, c) * 0.996, c], "2023-06-01").assign(volume=r.lognormal(0, 0.5, n))
        fired = 0
        for name in ("10 EMA box breakout", "Flat base breakout", "21/50 EMA cross, then base", "Pullback to 21 EMA after a run", "IPO base"):
            fn = swing_live.S.STRATS[name][0]
            sig, stop = fn(swing_live.S.features(d, self.NIFTY))
            fired += sig.sum()
            for k in (90, 500, 777):
                cut, st = fn(swing_live.S.features(d.iloc[:k], self.NIFTY))
                self.assertTrue((cut == sig[:k]).all(), name)
                np.testing.assert_allclose(st[cut], stop[:k][cut])
        self.assertGreater(fired, 5)

    def test_box_on_the_10_ema(self):
        run = [[100 + i, 101.5 + i, 99.5 + i, 101 + i] for i in range(70)]
        box = [[170, 172, 168, 170]] * 6
        name = "10 EMA box breakout"
        sig, stop = swing_live.S.STRATS[name][0](self.features(run + box + [[171, 176, 170, 175]]))
        self.assertTrue(sig[-1])
        self.assertLess(stop[-1], 168)
        sig, _ = swing_live.S.STRATS[name][0](self.features(run + box + [[171, 176, 170, 171.5]]))     # only a poke above it
        self.assertFalse(sig[-1])

    def test_ipo_base_needs_a_new_listing_and_counts_from_its_first_weeks(self):
        rows = [[100, 104, 99, 103], [103, 120, 102, 118]] + [[112, 116, 108, 112]] * 14 + [[113, 124, 112, 123]]
        d = candles(rows, "2024-01-01")
        d.iloc[-1, d.columns.get_loc("volume")] = 5000
        f = swing_live.S.features(d, self.NIFTY)
        sig, stop = swing_live.S.s_ipo(f)
        self.assertEqual(list(np.nonzero(swing_live.S.ready("IPO base", sig, 260))[0]), [16])
        self.assertLess(stop[16], 108)
        self.assertFalse(swing_live.S.s_ipo({**f, "listed": False})[0].any())


if __name__ == "__main__":
    unittest.main()


def test_cross_trades_go_both_ways_and_a_trail_only_tightens():
    from lab import swing_live as SW
    n = 1000
    c = 100 + 8 * np.sin(np.arange(n) / 60)
    d = pd.DataFrame({"open": np.r_[c[0], c[:-1]], "high": c + .3, "low": c - .3, "close": c, "volume": 1}, index=pd.date_range("2026-01-01", periods=n, freq="15min", tz="UTC"))
    a = {k: SW.cross_trades("X", k, d) for k in SW.CROSS_EXITS}
    t = a["cross"]["trades"]
    assert [x["side"] for x in t] == [t[0]["side"] * (-1) ** i for i in range(len(t))] and len(t) >= 4
    x, y = t[0], t[1]
    i = list(d.index.as_unit("s").asi8).index(y["t_in"])
    assert x["t_out"] == y["t_in"] and x["p_out"] == y["p_in"] == round(d["open"].iloc[i], 2)          # out where the other side goes in
    assert abs(x["pct"] - ((x["p_out"] / x["p_in"] - 1) * 100 * x["side"] - .12)) < .02
    assert all((x["target"] - x["p_in"]) * x["side"] > 0 for x in a["rr2"]["trades"])
    assert all(p["t_out"] <= q["t_out"] <= r["t_out"] for p, q, r in zip(a["trail3"]["trades"], a["trail6"]["trades"], t))
    assert SW.cross_trades("X", None, d.iloc[:200])["note"]
