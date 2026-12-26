import { describe, expect, it } from "vitest";
import { equityIntradayCharges, pivotLevels, scanBreakout, scanDay, scanFire, sessionBars } from "./intradayScan.mjs";

const DAY = "2026-12-17";
const t0 = Date.parse(`${DAY}T09:15:00+05:30`) / 1000;
/** Previous day 90–110, close 100: P 100, R1 110, R2 120, R3 140, S1 90, S2 80, S3 60. */
const PREV = { time: t0 - 86400, open: 100, high: 110, low: 90, close: 100, volume: 1 };
/** Candles from [close, low?, high?] in 5-minute steps from 09:15. */
const day = (rows) =>
  rows.map(([close, low = close, high = close], i) => ({
    time: t0 + i * 300,
    open: close,
    high,
    low,
    close,
    volume: 100_000,
  }));
const run = (rows, o = {}) =>
  scanBreakout({ symbol: "X", bars: sessionBars(day(rows), DAY), before: [PREV], over: true, ...o });
/** A failed check, so the signal is not a "strong" one and exits in full at R3. */
const weak = { sectorAt: () => ({ name: "IT", own: -1, nifty: 0.5 }) };
const FIRST = [[121], [121, 119], [122]];
/** The second 15-minute candle: low 120, close 124. */
const SECOND = [[122], [123, 120], [124]];

describe("R1→R3 breakout", () => {
  it("uses the floor pivots of Zerodha's chart", () => {
    expect(pivotLevels(PREV)).toEqual({ p: 100, r1: 110, r2: 120, r3: 140, s1: 90, s2: 80, s3: 60 });
  });
  it("lists only stocks whose first 15 minutes closed above the level", () => {
    expect(run([[115], [116], [118]])).toBeNull();
    expect(run([[115], [116], [118]], { level: "r1" })).not.toBeNull();
  });
  it("enters on a 15-minute close, never on a 5-minute one inside it, stops at its low and books R3", () => {
    expect(run([...FIRST, [124], [125]], { ...weak, over: false }).status).toBe("watching");
    const r = run([...FIRST, ...SECOND, [126, 124, 141]], weak);
    expect(r).toMatchObject({ status: "target", entry: 124, signalAt: 585, stop: 120, exit: 140 });
    expect(r.resultPct).toBeCloseTo((140 / 124 - 1) * 100);
  });
  it("counts a candle that touches both the stop and R3 as the stop", () => {
    expect(run([...FIRST, ...SECOND, [126, 118, 141]])).toMatchObject({ status: "stopped", exit: 120 });
  });
  it("skips a signal that is already at R3", () => {
    expect(run([...FIRST, [124], [130], [141]], weak)).toMatchObject({ status: "skipped", entry: null });
  });
  it("books half at R3 and trails the rest when every check passes", () => {
    const before = Array.from({ length: 20 }, (_, i) => ({ ...PREV, time: PREV.time - (19 - i) * 86400 }));
    const sectorAt = () => ({ name: "IT", own: 2, nifty: 0.5 });
    const r = run(
      [
        ...FIRST,
        ...SECOND,
        [141, 124, 142],
        [144, 141, 145],
        [145, 143, 146],
        [146, 144, 147],
        [147, 145, 148],
        [142, 140, 147],
        [139, 138, 143],
      ],
      { before, sectorAt },
    );
    // Half at R3 (140); the stop trails to 140, the low of the 10:00 to 10:15 candle.
    expect(r).toMatchObject({ status: "target", partial: 140, note: expect.stringContaining("trailed stop") });
    expect(r.stop).toBeGreaterThan(r.entry);
    expect(r.money.gross).toBeGreaterThan(0);
  });
  it("holds a signal back while a required check fails", () => {
    const sectorAt = () => ({ name: "IT", own: -1, nifty: 0.5 });
    expect(run([...FIRST, ...SECOND], { require: true, sectorAt })).toMatchObject({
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
  /** The second hour, down on the day, with this close. */
  const second = (close) => [...Array.from({ length: 11 }, () => [95]), [close]];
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
    const r = fire([...second(89), [84, 79, 89]]);
    expect(r).toMatchObject({ side: "SELL", status: "target", signalAt: 675, entry: 89, note: "Reached S2" });
    expect(r.resultPct).toBeCloseTo((1 - 84 / 89) * 100);
  });
  it("waits for the 1-hour close: a 5-minute or 15-minute close below S1 is not a signal", () => {
    expect(fire([[98], [89], [88], [87]], { over: false })).toMatchObject({ status: "watching", entry: null });
    expect(fire([...second(89).slice(0, 11), [95]])).toMatchObject({ status: "no_signal", entry: null });
  });
  it("takes no signal from the hour that ends at 15:15", () => {
    const flat = Array.from({ length: 47 }, () => [95]);
    expect(fire([...flat.slice(0, 35), [89], ...flat.slice(0, 12)])).toMatchObject({ signalAt: 795 });
    expect(fire([...flat.slice(0, 47), [89]])).toMatchObject({ signalAt: 855 });
    expect(fire([...flat, [95], ...flat.slice(0, 11), [89]])).toMatchObject({ status: "no_signal", entry: null });
  });
  it("does not count a goal passed before the signal", () => {
    expect(fire([...second(75), [74]])).toMatchObject({ status: "closed", note: "S3 was not reached by 15:15" });
    expect(fire([...second(75), [70, 59, 75]])).toMatchObject({ status: "target", note: "Reached S3" });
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
      intraday: new Map([["X", day([...FIRST, ...SECOND, [126, 124, 141]])]]),
    };
    const at0945 = scanDay({ ...o, nowSec: t0 + 30 * 60 });
    expect(at0945).toMatchObject({ over: false, checked: 1, skipped: ["GONE"] });
    expect(at0945.rows[0]).toMatchObject({ status: "signal", entry: 124 });
    expect(scanDay(o).rows[0].status).toBe("target");
  });
  it("shows Zerodha's levels, from the last traded price, and lists by the official close like Chartink", () => {
    // MUTHOOTFIN on 24 December 2026: official close 2449.70, last trade 2461.20.
    const prev = { ...PREV, open: 2440, high: 2462.7, low: 2420, close: 2449.7 };
    const o = { scanner: "r1r3", day: DAY, symbols: ["M"], daily: new Map([["M", [prev]]]), intraday: new Map([["M", day([[2488], [2488], [2488]])]]) };
    const last = { ...prev, time: t0 - 63_000, close: 2461.2 }; // 15:45 the day before is after the close: not used
    const at1525 = { ...last, time: t0 - 64_200 };
    const levels = (bars) => scanDay({ ...o, previous: new Map([["M", bars]]) }).rows[0].levels;
    const r = levels([at1525, ...day([[2488]])]);
    expect(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 100) / 100]))).toEqual({ p: 2447.97, r1: 2475.93, r2: 2490.67, r3: 2533.37, s1: 2433.23, s2: 2405.27, s3: 2362.57 });
    expect(levels([]).r2).toBeCloseTo(2486.83, 1);
  });
  it("needs more than 99,999 shares, like Chartink", () => {
    const thin = day([...FIRST, ...SECOND]).map((b) => ({ ...b, volume: 15_000 }));
    expect(run([...FIRST, ...SECOND]).status).not.toBe("no_signal");
    expect(scanBreakout({ symbol: "X", bars: sessionBars(thin, DAY), before: [PREV], over: true }).status).toBe("no_signal");
  });
  it("leaves out a stock whose daily and minute candles are on different scales", () => {
    const half = { ...PREV, open: 50, high: 55, low: 45, close: 50 };
    const o = { scanner: "r1r3", day: DAY, symbols: ["SPLIT"], daily: new Map([["SPLIT", [half]]]), intraday: new Map([["SPLIT", day([...FIRST, [124]])]]) };
    expect(scanDay(o)).toMatchObject({ checked: 0, skipped: ["SPLIT"] });
  });
  it("leaves out a stock without the last session's daily candle", () => {
    const bars = day([...FIRST, [124], [126, 124, 141]]);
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
