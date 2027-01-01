"""Chart shapes: found where they were drawn, nowhere else, and never with later candles."""
import sys
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from lab import shapes, signs   # noqa: E402
from sm import market as M      # noqa: E402


def candles(corners, step=12, start="2024-01-01"):
    """Daily candles that run straight from corner to corner."""
    c = np.concatenate([np.linspace(a, b, step, endpoint=False) for a, b in zip(corners, corners[1:])] + [[corners[-1]]])
    return pd.DataFrame({"open": c, "high": c + 0.3, "low": c - 0.3, "close": c, "volume": 1000.0}, index=pd.date_range(start, periods=len(c), freq="B", tz="Asia/Kolkata"))


def cup():
    rise, bowl = np.linspace(60, 100, 60), 100 - 25 * (1 - np.linspace(-1, 1, 70) ** 4)
    c = np.r_[rise, bowl[1:], np.linspace(99.5, 95, 8), np.linspace(96, 101.5, 6)]
    return pd.DataFrame({"open": c, "high": c + 0.2, "low": c - 0.2, "close": c, "volume": 1000.0}, index=pd.date_range("2024-01-01", periods=len(c), freq="B", tz="Asia/Kolkata"))


def flipped(d):
    return pd.DataFrame({"open": 200 - d.open, "high": 200 - d.low, "low": 200 - d.high, "close": 200 - d.close, "volume": d.volume})


def names(d):
    return {(r["name"], r["state"]) for r in shapes.read(d, "1d")}


class Shapes(unittest.TestCase):
    DOUBLE = [130, 100, 110, 100.5, 111.5]
    HEAD = [130, 105, 115, 95, 115, 105, 117]
    LINE = [90, 120, 100, 115, 98, 110, 99, 108]

    def test_each_is_found_and_upside_down_too(self):
        for corners, up, down in ((self.DOUBLE, "Double bottom", "Double top"), (self.HEAD, "Inverse head and shoulders", "Head and shoulders"),
                                  (self.LINE, "Trend line breakout", "Trend line breakdown")):
            d = candles(corners)
            self.assertIn((up, "broke"), names(d), up)
            self.assertIn((down, "broke"), names(flipped(d)), down)

    def test_a_cup_is_round_and_a_v_is_not(self):
        self.assertIn(("Cup and handle", "broke"), names(cup()))
        self.assertFalse(any(n == "Cup and handle" for n, _ in names(candles([60, 100, 75, 100, 95, 101.5], 30))))

    def test_stop_and_target_lie_on_their_sides(self):
        r = next(r for r in shapes.read(candles(self.DOUBLE), "1d") if r["name"] == "Double bottom")
        self.assertAlmostEqual(r["line"], 110.3, 1)
        self.assertAlmostEqual(r["stop"], 99.7, 1)
        self.assertAlmostEqual(r["target"], 110.3 + 10.6, 1)
        self.assertEqual(len(r["points"]), 3)

    def test_the_signal_is_the_close_that_broke_the_line(self):
        d = candles(self.DOUBLE)
        for tf in ("1d", "1w"):
            r = next((r for r in shapes.read(d, tf) if r["name"] == "Double bottom"), None)
            if tf == "1w" and r is None:
                continue
            i = len(d) - 1 - r["signal_days"]
            self.assertEqual(r["signal"], round(d.close.iloc[i], 2))
            self.assertEqual(r["signal_day"], str(d.index[i].date()))
        waiting = shapes.read(d.iloc[:-5], "1d")
        self.assertTrue(waiting and all(r["signal"] is None for r in waiting if r["state"] != "broke"))

    def test_the_signal_of_a_week_is_its_last_close(self):
        d = candles([100, 110, 120])
        k, _ = signs.frame(d, "1w")
        s = shapes._signal(d, k, 1, "1w")
        friday = d[d.index.day_of_week == 4].index[1]
        self.assertEqual((s["signal"], s["signal_day"], s["signal_days"]), (round(d.close[friday], 2), str(friday.date()), int((d.index > friday).sum())))

    def test_a_failed_shape_is_gone_before_its_week_is_over(self):
        d = candles([130, 100, 110, 100.5, 106], 60)
        self.assertIn("Double bottom", {r["name"] for r in shapes.read(d, "1w")})
        day = d.index[-1] + pd.offsets.Week(weekday=0)
        low = pd.DataFrame({"open": 97.0, "high": 97.2, "low": 95.0, "close": 96.0, "volume": 1000.0}, index=[day])
        self.assertNotIn("Double bottom", {r["name"] for r in shapes.read(pd.concat([d, low]), "1w")})

    def test_later_candles_change_nothing(self):
        rng = np.random.default_rng(5)
        c = 100 * np.exp(np.cumsum(rng.normal(0, 0.02, 1200)))
        h, l = c * (1 + abs(rng.normal(0, 0.01, 1200))), c * (1 - abs(rng.normal(0, 0.01, 1200)))
        atr, cut, seen = signs.ranges(h, l, c), 900, 0
        for side in (1, -1):
            full = [s for s in shapes.find(h, l, c, atr, "1d", side)[3] if s["known"] < cut]
            H, L, C, part = shapes.find(h[:cut], l[:cut], c[:cut], atr[:cut], "1d", side)
            self.assertEqual(full, part)
            seen += len(part)
            self.assertTrue(all(shapes.follow(s, L, C)[1] > s["known"] for s in part if shapes.follow(s, L, C)[0] == "broke"))
        self.assertGreater(seen, 10)

    def test_a_candle_pattern_waits_is_confirmed_or_fails(self):
        fall = pd.DataFrame([[130 - i, 130.5 - i, 128.5 - i, 129 - i] for i in range(30)], columns=["open", "high", "low", "close"])
        def seen(*more):
            d = pd.concat([fall, pd.DataFrame([[99.5, 99.8, 95.5, 98.9], *more], columns=fall.columns)], ignore_index=True).assign(volume=1000.0)
            d.index = pd.date_range("2026-01-01", periods=len(d), freq="B", tz="Asia/Kolkata")
            return [(r["name"], r["state"], r["line"], r["stop"]) for r in shapes.candles(d, "1d") if r["name"] == "Hammer"]
        self.assertEqual(seen(), [("Hammer", "forming", 99.8, 95.5)])
        self.assertEqual(seen([99, 101, 98.8, 100.2]), [("Hammer", "broke", 99.8, 95.5)])
        self.assertEqual(seen([98, 98.5, 94, 95]), [])

    def test_the_scan_waits_for_the_evening(self):
        at = lambda day, hour, minute=0: datetime(2026, 12, day, hour, minute, tzinfo=M.IST)
        with mock.patch.object(M, "holidays", return_value=set()):
            old = {"day": "2026-12-29"}
            self.assertFalse(shapes.due(at(30, 17, 59), old, at(30, 16)))
            self.assertTrue(shapes.due(at(30, 18), old, at(30, 16)))
            self.assertFalse(shapes.due(at(30, 18), {"day": "2026-12-30"}, at(30, 16)))
            self.assertTrue(shapes.due(at(31, 7), old, at(30, 16)))
            self.assertFalse(shapes.due(at(31, 11), None, at(30, 16)))
            self.assertTrue(shapes.due(at(27, 11), None, at(24, 16)))        # a Sunday


if __name__ == "__main__":
    unittest.main()
