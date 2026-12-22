import { describe, expect, it } from "vitest";
import { addCalendarDays, toISTDate } from "@/lib/options";
import type { Bar } from "@/lib/stockScan/indicators";
import { DEFAULT_EMA, crosses, emaProblem, pairBars, runEma, type EmaConfig } from "../emaCross";

const at = (day: string, minute: number, close: number, open = close): Bar => ({
  time: toISTDate(day, "00:00").getTime() / 1000 + minute * 60,
  open,
  high: Math.max(open, close),
  low: Math.min(open, close),
  close,
  volume: 10,
});
const session = (day: string, price: (i: number) => number) =>
  Array.from({ length: 25 }, (_, i) => at(day, 555 + i * 15, price(i), i ? price(i - 1) : price(0)));
const D1 = "2026-12-14";
const D2 = "2026-12-15";
/** Day 1 falls (fast below slow), day 2 turns up at 10:00 and keeps rising. */
const bars = [
  ...session(D1, (i) => 25000 - i * 10),
  ...session(D2, (i) => (i < 3 ? 24760 - i * 10 : 24740 + (i - 2) * 60)),
];
const vix = [at(D1, 555, 14)];
const run = (o: Partial<EmaConfig>, b = bars) => runEma({ ...DEFAULT_EMA, ...o }, b, vix);

describe("EMA crossover", () => {
  it("ignores an exact tie and compares with the side before it", () => {
    expect(crosses(new Array(40).fill(5)).every((x) => x === 0)).toBe(true);
  });
  it("enters at the open after the signal bar and squares off at 15:00", () => {
    const r = run({});
    expect(r.trades).toHaveLength(1);
    const [t] = r.trades;
    const signal = crosses(bars.map((b) => b.close)).indexOf(1);
    expect(t).toMatchObject({
      direction: "Long",
      side: "BUY",
      entryDay: D2,
      exitAt: 900,
      reason: "15:00 square-off",
      entrySpot: bars[signal + 1].open,
    });
    expect(t.net).toBeCloseTo(t.gross - t.charges);
    expect(r.equity[r.equity.length - 1].pnl).toBeCloseTo(r.net);
  });
  it("opens nothing outside the entry window", () => {
    expect(run({ start: 840, cutoff: 870 }).trades).toHaveLength(0);
  });
  it("respects the direction and never uses later candles", () => {
    expect(run({ mode: "short_only" }).trades).toHaveLength(0);
    const changed = bars.map((b, i) => (i >= bars.length - 2 ? { ...b, close: 1, low: 1 } : b));
    expect(run({}, changed).trades[0]).toEqual(run({}).trades[0]);
  });
  it("picks a call for a bullish cross when buying and a put when selling, expiring after the day", () => {
    expect(run({ mode: "atm_buy" }).trades[0].label).toMatch(/^NIFTY \d+ CE$/);
    expect(run({ mode: "atm_sell" }).trades[0]).toMatchObject({ side: "SELL", label: expect.stringMatching(/PE$/) });
    const [itm, atm] = [run({ mode: "itm_buy" }), run({ mode: "atm_buy" })].map((r) =>
      Number(r.trades[0].label.split(" ")[1]),
    );
    expect(atm - itm).toBe(250);
  });
  it("prices no option without an earlier India VIX close", () => {
    expect(runEma({ ...DEFAULT_EMA, mode: "atm_buy" }, bars, [at(D2, 555, 14)])).toMatchObject({
      trades: [],
      skipped: 1,
    });
  });
  it("holds overnight on daily candles", () => {
    const days = Array.from({ length: 60 }, (_, i) =>
      at(addCalendarDays("2026-01-01", i), 555, i < 40 ? 1000 - i : 960 + (i - 39) * 8),
    );
    const r = run({ timeframe: "D", symbol: "RELIANCE" }, days);
    expect(r.trades[0]).toMatchObject({ direction: "Long", reason: "End of data", entryAt: null });
    expect(r.equity.some((p) => p.inTrade)).toBe(true);
  });
  it("joins 15-minute bars into 30-minute ones per day", () => {
    const p = pairBars(session(D1, (i) => i + 1));
    expect(p).toHaveLength(13);
    expect(p[0]).toMatchObject({ open: 1, close: 2, volume: 20 });
  });
  it("explains what cannot be run", () => {
    expect(emaProblem({ ...DEFAULT_EMA, symbol: "TCS", mode: "atm_buy" })).toMatch(/indices/);
    expect(emaProblem({ ...DEFAULT_EMA, timeframe: "D", mode: "atm_buy" })).toMatch(/intraday/);
    expect(emaProblem(DEFAULT_EMA)).toBeNull();
  });
});
