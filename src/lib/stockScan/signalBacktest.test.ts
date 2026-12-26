import { describe, expect, it } from "vitest";
import type { IntradayRow, ScanCandle } from "../../../server/engine/shared/intradayScan.mjs";
import { backtestSignals, type SignalPlan } from "./signalBacktest";

const DAY = "2026-12-24";
const row = (o: Partial<IntradayRow>) => ({ day: DAY, symbol: "A", side: "BUY", status: "closed", signalAt: 600, entry: 100, exit: 103, last: 103, partial: null, ...o }) as IntradayRow;
const bar = (hhmm: string, open: number, high: number, low: number, close: number): ScanCandle => ({ time: Date.parse(`${DAY}T${hhmm}:00+05:30`) / 1000, open, high, low, close, volume: 1 });
const plan: SignalPlan = { capital: 100_000, exits: "own", stop: 1, target: 2, exitAt: 915, perDay: null };
const run = (rows: IntradayRow[], bars: ScanCandle[], p: Partial<SignalPlan> = {}) => backtestSignals(rows, () => bars, { ...plan, ...p });

describe("backtest of screener signals", () => {
  // The candle that made the signal ends at 10:00 and must not decide the trade.
  const before = bar("09:55", 100, 110, 90, 100);
  it("takes the stop first, and the open when the price jumped past it", () => {
    expect(run([row({})], [before, bar("10:00", 100, 103, 98, 101)]).trades[0]).toMatchObject({ exit: 99, why: "stop" });
    expect(run([row({})], [before, bar("10:00", 97, 98, 96, 97)]).trades[0]).toMatchObject({ exit: 97, why: "stop" });
    expect(run([row({ side: "SELL" })], [before, bar("10:00", 100, 100.5, 97, 98)]).trades[0]).toMatchObject({ exit: 98, why: "target" });
  });
  it("closes at the chosen time", () => {
    const bars = [before, bar("10:00", 100, 100.5, 99.5, 100.2), bar("10:05", 100.4, 105, 100, 104)];
    expect(run([row({})], bars, { exitAt: 605 }).trades[0]).toMatchObject({ exit: 100.4, why: "time" });
  });
  it("keeps the screener's exits, pays charges and leaves running signals out", () => {
    const r = run([row({}), row({ symbol: "B", partial: 102, exit: 100 }), row({ symbol: "C", status: "signal", exit: null })], [], { exits: "rules" });
    expect(r.left).toBe(1);
    expect(r.trades[0].net).toBeGreaterThan(2800);
    expect(r.trades[0].net).toBeLessThan(3000);
    expect(r.trades[1].net).toBeLessThan(1000);
    expect(r.trades[1].net).toBeGreaterThan(850);
  });
  it("counts the first signals of a day, the fall and both halves", () => {
    const rows = [row({ signalAt: 700, symbol: "LATE" }), row({}), row({ day: "2026-12-26", exit: 90 })];
    const r = run(rows, [], { exits: "rules", perDay: 1 });
    expect(r.trades.map((t) => t.symbol)).toEqual(["A", "A"]);
    expect(r.fall).toBeGreaterThan(10_000);
    expect(r.halves[0]).toBeGreaterThan(0);
    expect(r.halves[0] + r.halves[1]).toBeCloseTo(r.net);
  });
});
