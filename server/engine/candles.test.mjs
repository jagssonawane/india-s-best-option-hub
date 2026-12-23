import { describe, expect, it, vi } from "vitest";
import { createCandleSources, tvPath } from "./candleSources.mjs";
import { splitOf } from "./candleStore.mjs";
import { createCandleSync, pickDays, runKey } from "./candleSync.mjs";

const ist = (s) => Date.parse(`${s}:00+05:30`);
const session = (day, step = 1, price = 100) =>
  Array.from({ length: 375 / step }, (_, i) => ({ time: ist(`${day}T09:15`) / 1000 + i * step * 60, open: price, high: price, low: price, close: price, volume: 5 }));

describe("candle job helpers", () => {
  it("names the run that is due", () => {
    expect(runKey(ist("2026-12-23T08:00"))).toBe("2026-12-22 pm");
    expect(runKey(ist("2026-12-23T09:16"))).toBe("2026-12-23 am");
    expect(runKey(ist("2026-12-23T16:00"))).toBe("2026-12-23 pm");
  });

  it("finds a split only when every older day is off by the same factor", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const of = (...v) => new Map(days.map((d, i) => [d, v[i]]));
    expect(splitOf(of(100, 102, 51), of(50, 51, 51))).toEqual({ factor: 0.5, until: "2026-12-02" });
    expect(splitOf(of(100, 102, 51), of(100, 102, 51))).toBeNull();
    expect(splitOf(of(100, 102, 51), of(100, 51, 51))).toBeNull(); // one bad price
    expect(splitOf(of(200, 51, 51), of(100, 51, 51))).toBeNull();
    expect(splitOf(new Map(), of(1, 2, 3))).toBeNull();
  });

  it("counts a day as whole only from open to close, and keeps other days out", () => {
    expect(pickDays(session("2026-12-01", 5).slice(0, 72), new Set(["2026-12-01"])).days).toHaveLength(1); // up to 15:15
    const half = session("2026-12-02").slice(200);
    const got = pickDays([...session("2026-12-01"), ...half, ...session("2026-12-03")], new Set(["2026-12-01", "2026-12-02"]));
    expect(got.days).toEqual([{ day: "2026-12-01", bars: 375 }]);
    expect(got.bars).toHaveLength(375);
    expect(pickDays(session("2026-12-01"), new Set(["2026-12-01"]), new Map([["2026-12-01", 25]])).days).toEqual([]); // still on the scale before a split
  });

  it("writes symbols the way TradingView does", () => {
    expect([tvPath("M&M"), tvPath("BAJAJ-AUTO"), tvPath("SENSEX"), tvPath("LTIM")]).toEqual(["NSE/M_M", "NSE/BAJAJ_AUTO", "BSE/SENSEX", "NSE/LTM"]);
  });
});

function setup({ at = "2026-12-04T16:05", tv = async () => [], yahoo, zerodha = null, high = 100 } = {}) {
  const days = ["2026-11-02", "2026-12-01", "2026-12-02", "2026-12-04"]; // the 3rd: a holiday
  const store = {
    lastDays: async () => new Map([["AAA", "2026-11-02"]]),
    // Asked twice: before the new daily candles are saved, and after.
    dailyHighs: vi.fn(async () => new Map(["AAA", "NIFTY"].map((s) => [s, new Map(days.map((d) => [d, 100]))])))
      .mockResolvedValueOnce(new Map([["AAA", new Map([["2026-10-30", high], ["2026-11-02", high]])]])),
    minuteHighs: async () => new Map([["AAA", new Map([["2026-10-30", 100], ["2026-11-02", 100]])]]),
    completeDays: async () => new Map([["AAA", new Set(["2026-11-02"])], ["NIFTY", new Set(days)]]),
    saveDaily: vi.fn(async () => undefined),
    saveMinutes: vi.fn(async () => undefined),
    rescale: vi.fn(async () => undefined),
    newestMinutes: async () => new Map(),
    coverage: async () => null,
  };
  const daily = ["2026-10-30", ...days].map((d) => ({ ...session(d)[0] }));
  const sources = {
    hasZerodha: () => !!zerodha,
    zerodha: zerodha ?? (async () => []),
    tradingview: vi.fn(tv),
    yahoo: vi.fn(async (s, interval, from, to) => (interval === "1d" ? daily : yahoo ? yahoo(interval, from, to) : [])),
  };
  const sync = createCandleSync({ store, sources, getSymbols: () => ["AAA", "NIFTY"], now: () => ist(at) });
  return { sync, store, sources };
}

describe("candle job", () => {
  it("fills only the missing days, and takes the next source for what the first one lacks", async () => {
    const { sync, store } = setup({
      tv: async (_s, interval) => (interval === "1m" ? [...session("2026-12-02"), ...session("2026-12-04")] : session("2026-12-01", 5)),
    });
    expect(sync.due()).toBe(true);
    expect(await sync.fill()).toBe(true);
    const saved = store.saveMinutes.mock.calls.map(([[e]]) => [e.symbol, e.source, e.step, e.days.map((d) => d.day)]);
    expect(saved).toEqual([
      ["AAA", "tradingview", 1, ["2026-12-02", "2026-12-04"]],
      ["AAA", "tradingview", 5, ["2026-12-01"]],
    ]);
    expect(sync.status()).toMatchObject({ open: 0, error: null, filled: { "tradingview 1-minute": 2, "tradingview 5-minute": 1 } });
    expect(sync.due()).toBe(false);
  });

  it("uses Yahoo when the container is off, leaves today alone in the morning, and says so", async () => {
    const { sync, store, sources } = setup({
      at: "2026-12-04T09:20",
      tv: async () => { throw Object.assign(new Error("off"), { offline: true }); },
      yahoo: () => [...session("2026-12-01"), ...session("2026-12-02"), ...session("2026-12-04").slice(0, 5)],
    });
    await sync.fill();
    expect(sources.tradingview.mock.calls.length).toBeLessThanOrEqual(5);
    expect(store.saveMinutes.mock.calls[0][0][0]).toMatchObject({ source: "yahoo", days: [{ day: "2026-12-01" }, { day: "2026-12-02" }] });
    expect(store.saveDaily.mock.calls[0][0][0].bars.map((b) => b.day)).not.toContain("2026-12-04");
    expect(sync.status().note).toBeNull(); // too few refusals to call it off
  });

  it("asks TradingView for a daily candle Yahoo leaves empty", async () => {
    const { sync, store, sources } = setup({ tv: async (_s, interval) => (interval === "1d" ? [session("2026-12-02")[0], { ...session("2026-12-04")[0], high: 101 }] : []) });
    const yahoo = sources.yahoo.getMockImplementation();
    sources.yahoo.mockImplementation(async (s, ...a) => (await yahoo(s, ...a)).slice(0, s === "AAA" ? -1 : undefined));
    await sync.fill();
    expect(sources.tradingview.mock.calls.filter(([, i]) => i === "1d").map(([s]) => s)).toEqual(["AAA"]);
    const saved = store.saveDaily.mock.calls[0][0].find((x) => x.symbol === "AAA").bars;
    expect(saved.at(-1)).toMatchObject({ day: "2026-12-04", high: 101 });
  });

  it("puts old prices on the scale after a split, each table by its own prices", async () => {
    const { sync, store } = setup({ high: 200 }); // daily candles still before the split, minutes already after it
    await sync.fill();
    expect(store.rescale.mock.calls).toEqual([["candles_1d", "AAA", { factor: 0.5, until: "2026-11-02" }]]);
  });

  it("reads today's finished minutes, Zerodha before Yahoo", async () => {
    const at = "2026-12-04T09:21";
    const y = setup({ at, yahoo: () => session("2026-12-04") });
    expect(await y.sync.live("2026-12-04")).toBe(2);
    expect(y.store.saveMinutes.mock.calls[0][0][0]).toMatchObject({ source: "yahoo" });
    expect(y.store.saveMinutes.mock.calls[0][0][0].bars).toHaveLength(6); // 09:15 to 09:20
    const z = setup({ at, zerodha: async () => session("2026-12-04"), yahoo: () => session("2026-12-04") });
    await z.sync.live("2026-12-04");
    expect(z.sync.status().liveSource).toBe("zerodha");
    expect(z.sources.yahoo).not.toHaveBeenCalled();
    await expect(setup({ at }).sync.live("2026-12-04")).rejects.toThrow(/no source/);
  });
});

describe("candle sources", () => {
  it("reads the container's answer, and tells a stopped container from a bad symbol", async () => {
    const good = { timestamp: 1_796_000_040, open: 1, high: 2, low: 1, close: 2, volume: 3 };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: [good, { ...good, open: 0 }] })));
    const s = createCandleSources({ yahoo: async () => [], fetchImpl });
    expect(await s.tradingview("M&M", "1m", 99_999)).toEqual([{ time: 1_796_000_040, open: 1, high: 2, low: 1, close: 2, volume: 3 }]);
    expect(fetchImpl.mock.calls[0][0]).toBe("http://127.0.0.1:8010/api/ohlcv/NSE/M_M?timeframe=1m&candles=5000");
    const off = createCandleSources({ yahoo: async () => [], fetchImpl: async () => { throw new TypeError("refused"); } });
    await expect(off.tradingview("SBIN", "1m", 1)).rejects.toMatchObject({ offline: true });
    const bad = createCandleSources({ yahoo: async () => [], fetchImpl: async () => new Response("{}", { status: 500 }) });
    await expect(bad.tradingview("SBIN", "1m", 1)).rejects.toThrow(/HTTP 500/);
  });
});
