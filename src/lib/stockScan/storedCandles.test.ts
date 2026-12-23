import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ yahoo: [] as string[] }));
vi.mock("@/lib/api/proxyClient", () => ({
  SAMPLE_DATA_MODE: false,
  PROXY_BASE: "http://proxy.test",
  shouldTryProxy: () => true,
  dhanHeaders: () => ({}),
  proxyFetchJSON: async (_path: string, q: { symbol: string }) => {
    calls.yahoo.push(q.symbol);
    return { data: columns(["2026-12-15", "2026-12-16"]) };
  },
}));
vi.mock("@/lib/localDatabase", () => ({
  getCandleHistory: async () => null,
  saveCandleHistory: async () => undefined,
}));

import { loadSeries } from "./candles";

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

  it("downloads everything without a database", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
    expect((await load()).failed).toEqual([]);
    expect(calls.yahoo).toHaveLength(3);
  });
});
