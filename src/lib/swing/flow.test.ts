import { describe, expect, it } from "vitest";
import type { SmLive } from "./api";
import { stockFlow, sumFlow, withFlow } from "./flow";

const at = (iso: string) => Date.parse(`${iso}+05:30`) / 1000;
const c = (iso: string, open: number, close: number, volume: number) => ({ time: at(iso), open, close, high: Math.max(open, close), low: Math.min(open, close), volume });
const candles = [c("2026-12-23T15:25:00", 100, 100, 9e9), c("2026-12-24T09:15:00", 100, 101, 1e6), c("2026-12-24T09:20:00", 101, 100, 5e5)];

describe("volume flow", () => {
  it("counts only the last day, in crore, with the candle's direction", () => {
    const daily = Array.from({ length: 12 }, (_, i) => c(`2026-12-${String(i + 5).padStart(2, "0")}T09:15:00`, 1, 1, 3e6));
    const f = stockFlow(candles, daily);
    expect(f?.bars).toEqual([[5, 10.1, 1], [10, 5, -1]]);
    expect(f?.net).toBeCloseTo(5.1);
    expect(f?.rel).toBeCloseTo(0.5);
    expect(stockFlow(candles)?.rel).toBeNull();
    expect(stockFlow([])).toBeNull();
  });
  it("adds the stocks up per candle", () => {
    const d = withFlow({ stocks: [{ sym: "A" }, { sym: "B" }, { sym: "C" }] } as unknown as SmLive, new Map([["A", candles], ["B", candles]]));
    expect(d.stocks[2].flow).toBeNull();
    expect(sumFlow(d.stocks)).toEqual([[5, 20.2, 0], [10, 0, 10]]);
  });
});
