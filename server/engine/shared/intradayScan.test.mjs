import { describe, expect, it } from "vitest";
import { equityIntradayCharges, pivotLevels, scanBreakout, scanDay, scanFire, sessionBars } from "./intradayScan.mjs";

const DAY = "2026-12-17";
const t0 = Date.parse(`${DAY}T09:15:00+05:30`) / 1000;
/** Previous day 90–110, close 100: P 100, R1 110, R2 120, R3 130, S1 90, S2 80, S3 70. */
const PREV = { time: t0 - 86400, open: 100, high: 110, low: 90, close: 100, volume: 1 };
/** Candles from [close, low?, high?] in 5-minute steps from 09:15. */
const day = (rows) =>
  rows.map(([close, low = close, high = close], i) => ({
    time: t0 + i * 300,
    open: close,
    high,
    low,
    close,
    volume: 100,
  }));
const run = (rows, o = {}) =>
  scanBreakout({ symbol: "X", bars: sessionBars(day(rows), DAY), before: [PREV], over: true, ...o });
/** A failed check, so the signal is not a "strong" one and exits in full at R3. */
const weak = { sectorAt: () => ({ name: "IT", own: -1, nifty: 0.5 }) };
const FIRST = [[121], [121, 119], [122]];

describe("R1→R3 breakout", () => {
  it("uses the standard floor pivots", () => {
    expect(pivotLevels(PREV)).toEqual({ p: 100, r1: 110, r2: 120, r3: 130, s1: 90, s2: 80, s3: 70 });
  });
  it("lists only stocks whose first 15 minutes closed above the level", () => {
    expect(run([[115], [116], [118]])).toBeNull();
    expect(run([[115], [116], [118]], { level: "r1" })).not.toBeNull();
  });
  it("enters on a 5-minute close, stops at the previous 15-minute low and books R3", () => {
    const r = run([...FIRST, [124], [126, 124, 131]], weak);
    expect(r).toMatchObject({ status: "target", entry: 124, signalAt: 575, stop: 119, exit: 130 });
    expect(r.resultPct).toBeCloseTo((130 / 124 - 1) * 100);
  });
  it("counts a candle that touches both the stop and R3 as the stop", () => {
    expect(run([...FIRST, [124], [126, 118, 131]])).toMatchObject({ status: "stopped", exit: 119 });
  });
  it("skips a signal that is already at R3", () => {
    expect(run([...FIRST, [131]], weak)).toMatchObject({ status: "skipped", entry: null });
  });
  it("books half at R3 and trails the rest when every check passes", () => {
    const before = Array.from({ length: 20 }, (_, i) => ({ ...PREV, time: PREV.time - (19 - i) * 86400 }));
    const sectorAt = () => ({ name: "IT", own: 2, nifty: 0.5 });
    const r = run(
      [
        ...FIRST,
        [124],
        [131, 124, 132],
        [134, 131, 135],
        [135, 133, 136],
        [136, 134, 137],
        [137, 135, 138],
        [132, 130, 137],
      ],
      { before, sectorAt },
    );
    // Half at R3 (130); the stop trails to 131, the low of the 09:40–09:45 … 15-minute candle.
    expect(r).toMatchObject({ status: "target", partial: 130, note: expect.stringContaining("trailed stop") });
    expect(r.stop).toBeGreaterThan(r.entry);
    expect(r.money.gross).toBeGreaterThan(0);
  });
  it("holds a signal back while a required check fails", () => {
    const sectorAt = () => ({ name: "IT", own: -1, nifty: 0.5 });
    expect(run([...FIRST, [124]], { require: true, sectorAt })).toMatchObject({
      status: "no_signal",
      note: "Held back by the checks",
    });
  });
  it("turns invalid 5% under its trigger, below the VWAP", () => {
    const r = run([[111], [112], [118], [112], [111], [110]], { level: "r1" });
    expect(r).toMatchObject({ status: "invalid", triggeredPrice: 118, entry: null });
  });
});

describe("Fire and Forget", () => {
  const hour = [[103, 100, 112], ...Array.from({ length: 11 }, () => [101, 100, 103])];
  const fire = (rows, o = {}) =>
    scanFire({ symbol: "X", bars: sessionBars(day([...hour, ...rows]), DAY), before: [PREV], over: true, ...o });
  it("needs an up first hour with a long upper wick", () => {
    expect(
      scanFire({
        symbol: "X",
        bars: sessionBars(day(Array.from({ length: 12 }, () => [101, 95, 102])), DAY),
        before: [PREV],
      }),
    ).toBeNull();
  });
  it("signals below S1 and the VWAP and reports the goal it reached", () => {
    const r = fire([[98], [89], [84, 79, 89]]);
    expect(r).toMatchObject({ side: "SELL", status: "target", entry: 89, note: "Reached S2" });
    expect(r.resultPct).toBeCloseTo((1 - 84 / 89) * 100);
  });
  it("stays a candidate until the stock is down on the day", () => {
    expect(fire([[101]], { over: false }).status).toBe("candidate");
  });
});

describe("scanDay", () => {
  it("never looks past `nowSec` and names stocks without candles", () => {
    const o = {
      scanner: "r1r3",
      day: DAY,
      symbols: ["X", "GONE"],
      daily: new Map([["X", [PREV]]]),
      intraday: new Map([["X", day([...FIRST, [124], [126, 124, 131]])]]),
    };
    const at0935 = scanDay({ ...o, nowSec: t0 + 20 * 60 });
    expect(at0935).toMatchObject({ over: false, checked: 1, skipped: ["GONE"] });
    expect(at0935.rows[0]).toMatchObject({ status: "signal", entry: 124 });
    expect(scanDay(o).rows[0].status).toBe("target");
  });
  it("leaves out a stock without the last session's daily candle", () => {
    const bars = day([...FIRST, [124], [126, 124, 131]]);
    const older = { ...PREV, time: PREV.time - 86_400 };
    const r = scanDay({ scanner: "r1r3", day: DAY, symbols: ["X", "OLD"], daily: new Map([["X", [older, PREV]], ["OLD", [older]]]), intraday: new Map([["X", bars], ["OLD", bars]]) });
    expect(r).toMatchObject({ checked: 1, skipped: ["OLD"] });
  });
});

it("charges a ₹10,000 round trip about ₹10 at discount-broker rates", () => {
  const c = equityIntradayCharges([
    { side: "BUY", price: 100, qty: 100 },
    { side: "SELL", price: 100, qty: 100 },
  ]);
  expect(c).toBeCloseTo(10.62, 1);
});
