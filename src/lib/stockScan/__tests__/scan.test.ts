import { describe, expect, it } from "vitest";
import { toISTDate } from "@/lib/options";
import { adjustGaps, isFresh, lastFinishedDay, oneBarPerDay } from "../candles";
import { atr, barDay, barMinute, ema, rsi, type Bar } from "../indicators";
import { macdLevels, nearestLevels } from "../macdLevels";
import { runScanBacktest } from "../scanBacktest";
import { BUILT_IN_SCANNERS, matches, parseScanner, select, type StockScanner } from "../scanners";
import { snapshot } from "../snapshot";

const T0 = toISTDate("2025-01-01", "09:15").getTime() / 1000;
const bar = (i: number, close: number, o: Partial<Bar> = {}): Bar => ({
  time: T0 + i * 86400,
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 1000,
  ...o,
});
const flat = (n: number, price = 100) => Array.from({ length: n }, (_, i) => bar(i, price));
const byId = (id: string) => BUILT_IN_SCANNERS.find((s) => s.id === id) as StockScanner;

describe("indicators", () => {
  it("seeds the EMA with the SMA and leaves the warm-up empty", () => {
    expect(ema([1, 2, 3, 4], 3)).toEqual([null, null, 2, 3]);
  });
  it("gives RSI 100 without losses, 50 when flat, null when short", () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + i);
    expect([rsi(up), rsi(new Array(20).fill(5)), rsi([1, 2])]).toEqual([100, 50, null]);
  });
  it("averages the true range", () => expect(atr(flat(20))).toBe(2));
  it("reads bar times in IST", () => {
    expect([barDay(bar(0, 1)), barMinute(bar(0, 1))]).toEqual(["2025-01-01", 555]);
  });
});

describe("snapshot and scanners", () => {
  it("finds a 52-week high on heavy volume, but no record high without two years", () => {
    const s = snapshot("X", [...flat(260), bar(260, 110, { open: 103, high: 111, low: 102, volume: 5000 })]);
    expect(s?.values).toMatchObject({ rel_volume: 5, gap_pct: 3.0000000000000027 });
    expect(
      ["volume-surge", "gap-up", "range-expansion", "52w-high", "record-high"].map((id) => matches(byId(id), s!)),
    ).toEqual([true, true, true, true, false]);
  });
  it("calls a touched and lost high a failed breakout", () => {
    const s = snapshot("X", [...flat(260), bar(260, 99, { high: 103 })]);
    expect(s?.flags).toMatchObject({ failed_breakout: true, new_52w_high: false });
  });
  it("does not match a number filter without a value", () => {
    const s = snapshot("X", flat(5));
    expect(s?.values.rsi14).toBeNull();
    expect(matches(byId("rsi-oversold"), s!)).toBe(false);
  });
  it("sorts with missing values last", () => {
    const [a, b, c] = ["A", "B", "C"].map((x) => snapshot(x, flat(260))!);
    a.values.rsi14 = null;
    b.values.rsi14 = 20;
    c.values.rsi14 = 10;
    const any = parseScanner({
      name: "All",
      conditions: [{ field: "price", min: 1 }],
      sort: "rsi14",
      desc: false,
    }) as StockScanner;
    expect(select(any, [a, b, c]).map((r) => r.symbol)).toEqual(["C", "B", "A"]);
  });
  it("refuses broken custom scanners", () => {
    for (const bad of [
      { name: "", conditions: [{ field: "doji" }] },
      { name: "x", conditions: [] },
      { name: "x", conditions: [{ field: "price" }] },
      { name: "x", conditions: [{ field: "price", min: 5, max: 1 }] },
      { name: "x", conditions: [{ field: "__proto__", min: 1 }] },
    ]) {
      expect(typeof parseScanner(bad)).toBe("string");
    }
  });
});

describe("scanner backtest", () => {
  const surge = byId("volume-surge");
  const bars = flat(80);
  bars[65] = bar(65, 100, { volume: 9000 });
  bars[66] = bar(66, 100, { volume: 9000, open: 102 });
  bars[67] = bar(67, 107.1);
  const p = { from: "2025-01-01", to: "2026-01-01", hold: 2, side: "long", entry: "next_open" } as const;
  it("enters at the next open, exits at the close and does not re-enter while open", async () => {
    const r = await runScanBacktest(surge, new Map([["X", bars]]), p);
    expect(r.trades).toHaveLength(1);
    expect(r.trades[0]).toMatchObject({ entry: 102, exit: 107.1 });
    expect(r.avg).toBeCloseTo(5);
    expect(r.edge).toBeCloseTo((r.avg ?? 0) - (r.marketAvg ?? 0));
  });
  it("uses only candles up to the signal day", async () => {
    const changed = bars.map((b, i) => (i > 67 ? { ...b, close: 500, high: 500, volume: 1e6 } : b));
    const [a, b] = await Promise.all(
      [bars, changed].map((x) => runScanBacktest(surge, new Map([["X", x]]), { ...p, to: barDay(bars[65]) })),
    );
    expect(a.trades).toEqual(b.trades);
  });
  it("counts signals whose hold has not finished", async () => {
    const late = [...flat(79), bar(79, 100, { volume: 9000 })];
    expect(await runScanBacktest(surge, new Map([["X", late]]), p)).toMatchObject({ trades: [], stillOpen: 1 });
  });
});

describe("MACD levels", () => {
  it("marks a resistance after a top and drops it once price trades through", () => {
    const up = Array.from({ length: 60 }, (_, i) => bar(i, 100 + i));
    const down = Array.from({ length: 10 }, (_, i) => bar(60 + i, 158 - 3 * i));
    const topped = macdLevels([...up, ...down]);
    expect(nearestLevels(topped, 131).resistance).toBeGreaterThan(131);
    const through = macdLevels([...up, ...down, bar(70, 200, { high: 201 })]);
    expect(through.filter((l) => l.kind === "resistance" && l.index < 70)).toEqual([]);
  });
});

describe("corporate actions", () => {
  it("scales earlier prices across a demerger-sized gap and leaves a 20% shock alone", () => {
    const demerger = [bar(0, 100), bar(1, 100), bar(2, 60), bar(3, 61)];
    const shock = [bar(0, 100), bar(1, 80)];
    const r = adjustGaps(
      new Map([
        ["A", demerger],
        ["B", shock],
      ]),
    );
    expect(r.adjusted).toEqual(["A"]);
    expect(r.series.get("A")?.map((b) => b.close)).toEqual([60, 60, 60, 61]);
    expect(r.series.get("B")).toEqual(shock);
  });
});

describe("candle cache", () => {
  it("keeps one bar per day, the newest", () => {
    const live = { ...bar(0, 105), time: T0 + 3600 };
    expect(oneBarPerDay([bar(0, 100), live, bar(1, 101)])).toEqual([live, bar(1, 101)]);
  });
  it("is good for 15 minutes in the session and until the next one after it", () => {
    const at = (d: string, t: string) => toISTDate(d, t);
    // Thursday 17 December 2026 is a trading day.
    expect(isFresh(+at("2026-12-17", "11:00"), at("2026-12-17", "11:10"))).toBe(true);
    expect(isFresh(+at("2026-12-17", "11:00"), at("2026-12-17", "11:20"))).toBe(false);
    expect(isFresh(+at("2026-12-17", "15:00"), at("2026-12-17", "20:00"))).toBe(false);
    expect(isFresh(+at("2026-12-17", "16:00"), at("2026-12-18", "08:00"))).toBe(true);
    expect(lastFinishedDay(at("2026-12-17", "12:00"))).toBe("2026-12-16");
  });
});
