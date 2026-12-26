import { describe, expect, it } from "vitest";
import { addCalendarDays, isoWeekday, toISTDate } from "@/lib/options";
import type { Bar } from "@/lib/stockScan/indicators";
import { basket, percentileRanks, quadrant, readSector, rotation, toLine, toWeekly, weighted } from "../calc";

const series = (n: number, growth: (i: number) => number, volume = 100): Bar[] => {
  const out: Bar[] = [];
  let price = 100;
  for (let d = "2025-01-01"; out.length < n; d = addCalendarDays(d, 1)) {
    if (isoWeekday(d) > 5) continue;
    price *= 1 + growth(out.length);
    out.push({
      time: toISTDate(d, "09:15").getTime() / 1000,
      open: price,
      high: price,
      low: price,
      close: price,
      volume: volume + out.length,
    });
  }
  return out;
};

describe("rotation maths", () => {
  it("treats exactly 100 as at or above", () => {
    expect([quadrant(100, 100), quadrant(101, 99), quadrant(99, 99), quadrant(99, 101)]).toEqual([
      "Leading",
      "Weakening",
      "Lagging",
      "Improving",
    ]);
  });
  it("shares the rank of ties and scores a lone value 50", () => {
    expect([
      ...percentileRanks(
        new Map([
          ["a", 1],
          ["b", 2],
          ["c", 2],
          ["d", 3],
          ["e", null],
        ]),
      ).values(),
    ]).toEqual([0, 50, 50, 100, null]);
    expect(percentileRanks(new Map([["a", 7]])).get("a")).toBe(50);
  });
  it("gives no score when an input is missing", () => {
    expect(
      weighted([
        [80, 0.5],
        [null, 0.5],
      ]),
    ).toBeNull();
    expect(
      weighted([
        [80, 1],
        [20, 3],
      ]),
    ).toBe(35);
  });
  it("averages member returns, so a high-priced stock does not dominate", () => {
    const a = { days: ["1", "2"], close: [10, 11], volume: [1, 1] };
    const b = { days: ["1", "2"], close: [5000, 5000], volume: [1, 1] };
    expect(basket([a, b], ["1", "2"])[1]).toBeCloseTo(105);
  });
  it("leaves the running week out", () => {
    const w = toWeekly(toLine(series(8, () => 0)), "2025-01-09"); // Wed 1 Jan … Fri 10 Jan
    expect(w.days).toEqual(["2025-01-03"]);
    expect(w.volume).toEqual([100 + 101 + 102]);
  });
});

describe("rotation", () => {
  const stocks = new Map<string, Bar[]>();
  for (const k of [1, 2, 3]) {
    stocks.set(
      `UP${k}`,
      series(300, (i) => 0.001 * k + (i > 280 ? 0.004 : 0)),
    );
    stocks.set(
      `DN${k}`,
      series(300, (i) => -0.001 * k - (i > 280 ? 0.004 : 0)),
    );
  }
  const of = (s: string) => (s.startsWith("UP") ? "Strong" : "Weak");
  it("puts an accelerating sector in Leading and ranks its strongest stock first", () => {
    const r = rotation(
      stocks,
      series(300, () => 0),
      of,
      "daily",
    );
    expect(r?.sectors.map((s) => [s.sector, s.quadrant, s.rank])).toEqual([
      ["Strong", "Leading", 1],
      ["Weak", "Lagging", 2],
    ]);
    expect(r?.sectors[0].trail).toHaveLength(30);
    const trail = [98, 99, 101, 102, 103, 104, 103].map((ratio, i) => ({ day: `d${i}`, ratio, momentum: 101 }));
    const s = { ...r!.sectors[0], trail };
    expect(readSector(s)).toMatchObject({ quadrant: "Leading", since: "d2", from: "Improving", dRatio: 4 });
    expect(readSector(s, 5)).toMatchObject({ quadrant: "Improving", since: null, from: null, dRatio: 1 });
    expect(r?.leaders.find((l) => l.sector === "Strong" && l.rank === 1)?.symbol).toBe("UP3");
  });
  it("needs enough history", () => {
    expect(
      rotation(
        stocks,
        series(40, () => 0),
        of,
        "daily",
      ),
    ).toBeNull();
  });
});
