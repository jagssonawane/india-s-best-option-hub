import { describe, expect, it } from "vitest";
import { DEFAULT_STUDIES, bollinger, dailyVwap, pivotLevels, studyLines } from "./studies";

const candle = (time: number, close: number, volume = 1) => ({ time, high: close, low: close, close, volume });

describe("chart studies", () => {
  it("puts Bollinger bands two standard deviations around the 20-close average", () => {
    const closes = Array.from({ length: 21 }, (_, i) => i + 1);
    const b = bollinger(closes);
    expect(b.mid[18]).toBeNull();
    expect(b.mid[19]).toBe(10.5);
    expect(b.up[19]).toBeCloseTo(10.5 + 2 * Math.sqrt((20 ** 2 - 1) / 12), 10);
    expect(b.low[20]).toBeCloseTo(11.5 - 2 * Math.sqrt((20 ** 2 - 1) / 12), 10);
  });

  it("weighs VWAP by volume, starts again each day and has none without volume", () => {
    const day = (t: number) => String(Math.floor(t / 10));
    expect(dailyVwap([candle(1, 10, 1), candle(2, 20, 3), candle(11, 5, 2)], day)).toEqual([10, 17.5, 5]);
    expect(dailyVwap([candle(1, 10, 0)], day)).toEqual([null]);
    const [line] = studyLines([candle(1, 10), candle(11, 5)], { ...DEFAULT_STUDIES, vwap: true }, day);
    expect(line.points).toEqual([{ time: 1, value: 10 }, { time: 11, value: 5, breaks: true }]);
  });

  it("starts an average where its history is long enough", () => {
    const lines = studyLines(Array.from({ length: 60 }, (_, i) => candle(i, 100)), DEFAULT_STUDIES, () => "");
    expect(lines.map((l) => [l.key, l.points[0].time, l.points.length])).toEqual([["ema50", 49, 11]]);
  });

  it("draws the chosen strategy's averages in place of EMA 50 and 200", () => {
    const candles = Array.from({ length: 80 }, (_, i) => candle(i, i));
    const lines = studyLines(candles, DEFAULT_STUDIES, () => "", ["EMA 40", "SMA 75"]);
    expect(lines.map((l) => [l.key, l.points[0]])).toEqual([["avg0", { time: 39, value: 19.5 }], ["avg1", { time: 74, value: 37 }]]);
  });

  it("reads pivots from the previous day, or none", () => {
    expect(Object.fromEntries(pivotLevels({ high: 110, low: 90, close: 100 }))).toEqual({ P: 100, R1: 110, S1: 90, R2: 120, S2: 80, R3: 140, S3: 60 });
    expect(pivotLevels({ high: 110, low: 90 })).toEqual([]);
  });
});
