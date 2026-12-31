import { describe, expect, it } from "vitest";
import type { Candle, Pattern, PriceLevel, Zone } from "@/lib/swing/api";
import { breakLines, candleAt, namedLevels, nearZones, shownPatterns, stackTags, zoneName } from "./chartLevels";

const tag = (y: number) => ({ y, text: String(y), token: "up" });

describe("smart-money levels on the chart", () => {
  it("keeps the two nearest zones on each side of the price", () => {
    const zones = [-36, -31, -4.6, -10.8, 3, 9, 6].map((dist_pct) => ({ dist_pct }) as Zone);
    expect(nearZones(zones).map((z) => z.dist_pct)).toEqual([3, 6, -4.6, -10.8]);
  });
  it("numbers supports and resistances from the price outwards, and flags only the newest patterns", () => {
    const l = [9, 4, -2, -7].map((dist_pct) => ({ dist_pct, side: dist_pct > 0 ? -1 : 1 }) as PriceLevel);
    expect(namedLevels(l).map((x) => x.label)).toEqual(["R2", "R1", "S1", "S2"]);
    const p = Array.from({ length: 9 }, (_, time) => ({ time }) as Pattern);
    expect([shownPatterns(p, false).map((x) => x.time), shownPatterns(p, true).length]).toEqual([[3, 4, 5, 6, 7, 8], 9]);
  });
  it("names a zone by its kind, and a larger timeframe's by its group", () => {
    expect(zoneName({ kind: "BB", dir: -1 }, "OB", "tag")).toBe("Breaker");
    expect(zoneName({ kind: "IFVG", dir: 1 }, "FVG", "full")).toBe("Inverted FVG ↑");
    expect(zoneName({ kind: "BAG", dir: -1 }, "FVG", "short")).toBe("BAG ↓");
    expect([zoneName({ dir: 1 }, "OB", "tag"), zoneName({ kind: "SD", dir: -1 }, "SD", "full")]).toEqual(["OB", "Supply"]);
  });
  it("draws a break from the swing it broke", () => {
    const candles = [10, 14, 12, 11, 15].map((high, time) => ({ time, high, low: high - 2, open: high - 1, close: high - 1 }) as Candle);
    expect(breakLines(candles, [{ time: 4, type: "BOS", dir: "bull", level: 14 }], 6)).toEqual([{ type: "BOS", dir: "bull", level: 14, from: 1, to: 4 }]);
    // A larger timeframe names its own swing: its times need not be candles of this chart, but one that ended before them is not drawn.
    const own = { type: "BOS", dir: "bull" as const, level: 14, from: -8 };
    expect(breakLines(candles, [{ ...own, time: -4 }, { ...own, time: 2.5 }], 6)).toEqual([{ ...own, to: 2.5 }]);
    expect(breakLines(candles, [{ time: 99, type: "BOS", dir: "bull", level: 14 }], 6)).toEqual([]);
  });
  it("puts a larger timeframe's time on the candle it falls in", () => {
    const candles = [0, 240, 480].map((time) => ({ time }));
    // Gold opens an hour into its first 4-hour candle: 300 belongs to the candle of 240, not to the next one.
    expect([-5, 0, 300, 479, 480, 9999].map((t) => candleAt(candles, t))).toEqual([0, 0, 1, 1, 2, 2]);
  });
  it("never lets two labels touch, keeps their order and stays inside the pane", () => {
    const out = stackTags([tag(100), tag(102), tag(98), tag(300), tag(2), tag(399), tag(500)], 400, 16);
    expect(out.map((t) => t.y)).toEqual([2, 98, 100, 102, 300, 399]);
    out.slice(1).forEach((t, i) => expect(t.at - out[i].at).toBeGreaterThanOrEqual(16));
    expect(out[0].at).toBe(8);
    expect(out[5].at).toBe(392);
    expect(out[2].at).toBe(100);
    expect(out[4].at).toBe(300);
  });
});
