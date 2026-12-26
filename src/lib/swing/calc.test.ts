import { describe, expect, it } from "vitest";
import type { HorizonData, SectorData, SmLive } from "./api";
import { applyQuote, cashPeriods, clock, dayRange, groupColumns, mapAt, nextSnap, mergePaths, nodeRect, placeBubbles, sectorWeb, sessionMinute, valueAt } from "./calc";

const at = (iso: string) => Date.parse(`${iso}+05:30`);
const bar = (time: number) => ({ time, open: 10, high: 11, low: 9, close: 10 });

describe("session clock", () => {
  it("counts from 09:15 and stays inside the session", () => {
    expect(sessionMinute(at("2026-12-23T10:15:30"))).toBe(60);
    expect(sessionMinute(at("2026-12-23T08:00:00"))).toBe(375); // still the last session
    expect(sessionMinute(at("2026-12-25T12:00:00"))).toBe(375); // Christmas
    expect(sessionMinute(at("2026-12-23T18:00:00"))).toBe(375);
    expect(clock(230)).toBe("13:05");
  });
});

describe("applyQuote", () => {
  const t = (iso: string) => at(iso) / 1000;
  it("moves the running candle and opens the next one on time", () => {
    const five = [bar(t("2026-12-23T10:15:00"))];
    expect(applyQuote(five, { ltp: 12, prev: 9, time: t("2026-12-23T10:19:59") }, "5m")).toEqual({ ...five[0], high: 12, close: 12 });
    expect(applyQuote(five, { ltp: 8, prev: 9, time: t("2026-12-23T10:20:01") }, "5m")).toEqual({ time: t("2026-12-23T10:20:00"), open: 8, high: 8, low: 8, close: 8 });
    expect(applyQuote([bar(t("2026-12-23T10:15:00"))], { ltp: 8, prev: 9, time: t("2026-12-23T11:16:00") }, "60m")?.time).toBe(t("2026-12-23T11:15:00"));
  });
  it("keeps one daily candle a day", () => {
    const day = [bar(t("2026-12-22T09:15:00"))];
    expect(applyQuote(day, { ltp: 9.5, prev: 9, time: t("2026-12-22T15:29:30") }, "1d")?.time).toBe(day[0].time);
    expect(applyQuote(day, { ltp: 9.5, prev: 9, time: t("2026-12-23T09:15:30") }, "1d")?.time).toBe(t("2026-12-23T09:15:00"));
    expect(applyQuote(day, { ltp: null, prev: 9, time: 0 }, "1d")).toBeNull();
  });
});

describe("paths", () => {
  const live = (from_open: number, path?: [number, number][]) => ({ stocks: [{ sym: "TCS", from_open, path }] }) as unknown as SmLive;
  it("extends the stored path between full answers", () => {
    const paths = new Map<string, [number, number][]>();
    mergePaths(live(1, [[1, 0.5], [2, 1]]), paths, true, 2);
    mergePaths(live(1.2), paths, false, 2);
    expect(mergePaths(live(1.5), paths, false, 3).stocks[0].path).toEqual([[1, 0.5], [2, 1.2], [3, 1.5]]);
  });
  it("reads a path at a past minute", () => {
    expect(valueAt([[0, 1], [5, null], [10, 2]], 7)).toBe(1);
    expect(valueAt([[5, 1]], 3)).toBeNull();
  });
});

describe("sector map", () => {
  const s = (name: string, v: number, size = 1) => ({ name, index: name, group: "A", v, size, n: 1, rank: 1, rank_open: 1, trail: null, path: [[0, v - 1], [30, v]] as [number, number][] });
  it("replays the day", () => {
    const d = { sectors: [s("X", 2)], nifty: { v: 1, last: 1 }, snaps: [{ m: 0, nifty: -1 }, { m: 30, nifty: 1 }] } as unknown as HorizonData;
    expect(mapAt(d, null).sectors[0].v).toBe(2);
    expect(mapAt(d, 10)).toMatchObject({ nifty: -1, sectors: [{ v: 1, trail: null }] });
  });
  it("steps the replay over the times nothing was recorded", () => {
    const snaps = [{ m: 0, nifty: 1 }, { m: 225, nifty: 1 }];
    expect([-1, 0, 225].map((at) => nextSnap(snaps, at))).toEqual([0, 225, null]);
  });
  it("keeps every bubble at its true height and inside its column", () => {
    const out = placeBubbles([s("X", 1), s("Y", 1), s("Z", 1.1)], [{ name: "A", x: 0, w: 400 }], (v) => 100 - v * 10);
    expect(out.map((b) => b.y)).toEqual([89, 90, 90]);
    for (const a of out) {
      expect(a.x - a.r).toBeGreaterThanOrEqual(0);
      expect(a.x + a.r).toBeLessThanOrEqual(400);
      for (const b of out) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r - 1);
    }
  });
  it("gives a crowded group a wider column and fills the whole width", () => {
    const cols = groupColumns([s("X", 1), s("Y", 1), s("Z", 1), { ...s("Q", 1), group: "B" }], ["A", "B"], 10, 410);
    expect(cols[0].w).toBeGreaterThan(cols[1].w);
    expect(cols[0].x).toBe(10);
    expect(cols[1].x + cols[1].w).toBeCloseTo(410);
  });
  it("sizes the axis to the day", () => {
    expect(dayRange([-0.1, 0.1])).toEqual({ hi: 0.4, lo: -0.4 });
    expect(dayRange([])).toEqual({ hi: 0.4, lo: -0.4 });
  });
});

it("finds the cash periods, the running one included", () => {
  expect(cashPeriods([["1", true], ["2", false], ["3", false], ["4", true], ["5", false]])).toEqual([["2", "4"], ["5", "5"]]);
});

describe("sectorWeb", () => {
  it("draws every stock inside the frame with no name over another", () => {
    const groups = Array.from({ length: 6 }, (_, g) => ({ name: `Group number ${g}`, n: 8, mid: 1, above50: 3, stocks: Array.from({ length: 8 }, (_, i) => ({ sym: `LONGNAME${g}${i}`, pct: (i - 4) / 2 })) })) as unknown as SectorData["groups"];
    const boxes = sectorWeb(groups, 846, 690).groups.flatMap((g) => g.nodes.map(nodeRect));
    expect(boxes).toHaveLength(48);
    boxes.forEach((a, i) => {
      expect(a.x1 >= 0 && a.x2 <= 846 && a.y1 >= 60 && a.y2 <= 660).toBe(true);
      for (const b of boxes.slice(i + 1)) expect(a.x2 <= b.x1 || b.x2 <= a.x1 || a.y2 <= b.y1 || b.y2 <= a.y1).toBe(true);
    });
  });
});
