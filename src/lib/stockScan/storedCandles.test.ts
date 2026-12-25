import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ yahoo: [] as string[], tv: [] as string[], tvDays: null as string[] | null }));
vi.mock("@/lib/api/proxyClient", () => ({
  SAMPLE_DATA_MODE: false,
  PROXY_BASE: "http://proxy.test",
  shouldTryProxy: () => true,
  dhanHeaders: () => ({}),
  proxyFetchJSON: async (path: string, q: { symbol: string }) => {
    if (path === "/api/source-candles") {
      calls.tv.push(q.symbol);
      if (!calls.tvDays) throw new Error("HTTP 502");
      return { data: columns(calls.tvDays) };
    }
    calls.yahoo.push(q.symbol);
    return { data: columns(["2026-12-15", "2026-12-16"]) };
  },
}));
vi.mock("@/lib/localDatabase", () => ({
  getCandleHistory: async () => null,
  saveCandleHistory: async () => undefined,
}));

import { barDay } from "./indicators";
import { fillDays, hasGaps, loadSeries } from "./candles";

function columns(days: string[]) {
  const n = days.map(() => 100);
  return {
    timestamp: days.map((d) => Date.parse(`${d}T09:15:00+05:30`) / 1000),
    open: n,
    high: n,
    low: n,
    close: n,
    volume: n,
  };
}

describe("stored candles first", () => {
  beforeEach(() => {
    calls.yahoo.length = 0;
    calls.tv.length = 0;
    calls.tvDays = null;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-17T08:00:00+05:30") });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  const load = () => loadSeries({ symbols: ["AAA", "OLD", "NEW"], interval: "D", from: "2026-12-01" });

  it("downloads only stocks the database lacks or has without the last session", async () => {
    const series = { AAA: columns(["2026-12-15", "2026-12-16"]), OLD: columns(["2026-12-14", "2026-12-15"]) };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ data: { series } })));
    const r = await load();
    expect(calls.yahoo).toEqual(["OLD", "NEW"]);
    expect([...r.series.keys()]).toEqual(["AAA", "OLD", "NEW"]);
    expect(r.source).toBe("yahoo"); // most of it
  });

  it("fills the gaps of a backtest from TradingView, and asks Yahoo only when it has nothing", async () => {
    const all = ["2026-12-14", "2026-12-15", "2026-12-16"];
    const series = { AAA: columns(all), OLD: columns([all[0], all[2]]) };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ data: { series } })));
    const history = () => loadSeries({ symbols: ["AAA", "OLD", "NEW"], interval: "D", from: all[0], history: true });
    calls.tvDays = all;
    const r = await history();
    expect(calls.tv).toEqual(["OLD", "NEW"]); // AAA lacks nothing
    expect(calls.yahoo).toEqual([]);
    expect(r.series.get("OLD")?.map(barDay)).toEqual(all);
    calls.tvDays = null; // container off
    await history();
    expect(calls.yahoo).toEqual(["OLD", "NEW"]);
    calls.tv.length = 0;
    await load(); // a live page
    expect(calls.tv).toEqual([]);
  });

  it("sees a day that stops early as missing, and replaces it only with a whole one", () => {
    const day = (d: string, n: number, price: number) =>
      Array.from({ length: n }, (_, i) => ({ time: Date.parse(`${d}T09:15:00+05:30`) / 1000 + i * 300, open: price, high: price, low: price, close: price, volume: 1 }));
    const o = { interval: "5" as const, from: "2026-12-15", to: "2026-12-16" };
    const holed = [...day("2026-12-15", 75, 1), ...day("2026-12-16", 40, 1)];
    expect(hasGaps(holed, o)).toBe(true);
    expect(fillDays(holed, day("2026-12-16", 30, 2), false)).toEqual(holed);
    const fixed = fillDays(holed, [...day("2026-12-15", 75, 2), ...day("2026-12-16", 75, 2)], false);
    expect(fixed).toHaveLength(150);
    expect(fixed[0].close).toBe(1); // the whole stored day stays
    expect(hasGaps(fixed, o)).toBe(false);
  });

  it("downloads everything without a database", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
    expect((await load()).failed).toEqual([]);
    expect(calls.yahoo).toHaveLength(3);
  });
});
