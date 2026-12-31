"""The price action rules on small charts, then on a long random one: no look-ahead, and the same upside down."""
import random
import sys
import unittest
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from sm import pa  # noqa: E402

FLAT = [(50, 51, 49, 50.2 if i % 2 else 49.8) for i in range(14)]           # a normal range of 2
QUIET = [(50, 50.9, 49.4, 50.5), (50.5, 51, 49.6, 49.9), (49.9, 50.8, 49.3, 50.4), (50.4, 50.9, 49.5, 50.1), (50.1, 50.7, 49.4, 50.5), (50.5, 50.8, 49.2, 49.6)]
RISE = [(49.6, 54.4, 49.5, 54), (54, 56.2, 53.6, 55.8), (55.8, 56, 52.4, 53)]


def frame(rows):
    return pd.DataFrame(rows, columns=["open", "high", "low", "close"])


def zigzag(points, w=0.4):
    rows = []
    for p, q in zip(points, points[1:]):
        for k in range(5):
            o, c = p + (q - p) * k / 5, p + (q - p) * (k + 1) / 5
            rows.append((o, max(o, c) + w, min(o, c) - w, c))
    return frame(rows)


def walk(n, seed):
    r, p, rows = random.Random(seed), 100.0, []
    for _ in range(n):
        path = [p]
        for _ in range(12):
            path.append(path[-1] + r.gauss(0, r.choice([0.2, 0.4, 0.8])))
        rows.append(tuple(round(x, 2) for x in (p, max(path), min(path), path[-1])))
        p = rows[-1][3]
    return frame(rows)


def found(r):
    """Everything a scan concluded, by the candle that made it known."""
    out = [(z.kind, z.dir, z.at, round(z.lo, 6), round(z.hi, 6)) for z in r["zones"]]
    out += [(e.kind, e.dir, e.at, round(e.level, 6), 0) for k in ("events", "raids", "cisd") for e in r[k]]
    return sorted(out + [("level", v["side"], v["at"], round(v["price"], 6), 0) for v in r["levels"]])


class Rules(unittest.TestCase):
    def zones(self, rows, kind):
        return [(z.dir, z.lo, z.hi, z.at) for z in pa.scan(frame(rows))["zones"] if z.kind == kind]

    def test_order_block_breaker_and_weak_move(self):
        rows = FLAT + QUIET + RISE
        self.assertEqual(self.zones(rows, "OB"), [(1, 49.2, 50.8, 20)])
        fall = [(53, 53.2, 48.4, 48.7)]                                      # closes under the block
        self.assertEqual(self.zones(rows + fall, "BB"), [(-1, 49.2, 50.8, 23)])
        self.assertEqual(self.zones(FLAT + QUIET + [(49.6, 51.6, 49.5, 51.5), (51.5, 51.8, 50.8, 51.2)], "OB"), [])

    def test_structure_names(self):
        kinds = lambda *p: [e.kind for e in pa.scan(zigzag(p))["events"]]
        self.assertEqual(kinds(40, 55, 48, 64, 56, 72), ["INIT", "BOS"])
        self.assertEqual(kinds(90, 70, 78, 55, 62, 46, 68)[-1], "CHOCH")
        self.assertEqual(kinds(90, 70, 78, 52, 62, 55, 68)[-1], "CHOCH+")    # the low before the turn was already higher

    def test_a_candle_that_is_both_swings_can_be_broken_twice(self):
        # Both ends of the wide candle 4 are swings; first its high breaks, then its low.
        rows = [(50, 51, 49, 50)] * 4 + [(50, 55, 45, 50)] + [(50, 51, 49, 50)] * 4 + [(50, 57, 50, 56), (56, 56, 43, 44)]
        self.assertEqual([(e.dir, e.level) for e in pa.scan(frame(rows))["events"]], [(1, 55), (-1, 45)])

    def test_grab_sweep_and_break(self):
        def kind(*rows):
            b = pa.Bars(frame([(49, 50, 48, 48.4), (48.4, 48.8, 46.6, 47)] + list(rows)))
            taken = next(i for i in range(b.n) if b.l[i] < 45)
            return [e.kind for e in pa.raids(b, [{"side": -1, "price": 45, "i": 0, "at": 0, "src": "PDL", "taken": taken}])]
        self.assertEqual(kind((46.2, 46.8, 42.4, 46.6)), ["GRAB"])
        out = (47, 47.2, 43.8, 44.2)
        self.assertEqual(kind(out), [])                                       # still under it: nothing is known yet
        self.assertEqual(kind(out, (44.2, 45.9, 43.6, 45.7)), ["SWEEP"])
        self.assertEqual(kind(out, *[(44, 44.5, 43, 44)] * 10), ["BREAK"])

    def test_two_markets_that_disagree(self):
        a = zigzag([70, 50, 60, 45, 64, 58, 66, 60, 68, 50, 60, 45, 64])
        b = zigzag([70, 50, 60, 45, 64, 58, 66, 60, 68, 50, 60, 52, 64])
        self.assertEqual([(e.kind, e.dir) for e in pa.smt(pa.Bars(a), pa.Bars(b))], [("SMT", 1)])
        self.assertEqual(pa.smt(pa.Bars(a), pa.Bars(a)), [])

    def test_nothing_changes_afterwards(self):
        d = walk(260, 7)
        whole = found(pa.scan(d))
        self.assertGreater(len(whole), 100)
        for n in range(40, 260, 20):
            self.assertEqual(found(pa.scan(d.iloc[:n])), [x for x in whole if x[2] < n], n)

    def test_the_same_upside_down(self):
        d = walk(900, 11)
        m = frame(list(zip(-d["open"], -d["low"], -d["high"], -d["close"])))
        count = lambda r, s: sorted((x[0], s * x[1], x[2]) for x in found(r))
        self.assertEqual(count(pa.scan(d), 1), count(pa.scan(m), -1))


if __name__ == "__main__":
    unittest.main()
