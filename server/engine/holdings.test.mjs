import { expect, it, vi } from "vitest";
import { createHoldingsReader, parseHoldingsQuery } from "./holdings.mjs";

const lines = (rows) => rows.map((r) => JSON.stringify(r)).join("\n");

it("gives price changes, ratios and sector medians, and leaves out what is not known", async () => {
  const fact = (s, roce) => [s, "2026-12-24", 20.004, 4, 25, 0.5, 12, 10, null, 1.5, 4000, roce, 25.004, 3, roce && 14];
  const fetchImpl = vi.fn(async (url, init) => {
    const sql = `${decodeURIComponent(String(url))} ${init?.body ?? ""}`;
    const rows = sql.includes("company_facts") ? [fact("AAA", 20), fact("BANK", null)]
      : sql.includes("FROM companies") ? [["AAA", "I1", "A", "Retail Trade", "stock"], ["BANK", "I2", "B", "Finance", "stock"]]
      : sql.includes("argMaxIf") ? [["AAA", 100, 80, 0, 50, 0], ["BANK", 100, 100, 100, 100, 100]]
      : sql.includes("day > today() - 30") ? [["AAA", [["2026-12-29", 100], ["2026-12-30", 120]]], ["BANK", [["2026-12-30", 90]]]]
      : [];
    return new Response(lines(rows), { status: 200 });
  });
  vi.stubGlobal("fetch", fetchImpl);
  const read = createHoldingsReader({ url: "http://db" });
  const { stocks } = await read(parseHoldingsQuery({ symbols: ["AAA", "BANK"], figures: true }));
  vi.unstubAllGlobals();
  expect(stocks[0]).toEqual({
    symbol: "AAA", day: "2026-12-24", change: { w1: 20, m1: 50, m3: null, m6: 140, y1: null },
    pe: 20, pb: 4, roe: 25, de: 0.5, margin: 12, salesGrowth: 10, profitGrowth: null, dividend: 1.5, marketCap: 4000, roce: 20, sectorPe: 25, sectorPb: 3, sectorRoce: 14,
  });
  expect(stocks[1]).toMatchObject({ symbol: "BANK", roce: null, sectorRoce: null, roe: 25, change: { w1: -10 } });
});

it("gives saved daily candles only, and refuses a bad day", async () => {
  const bar = ["2026-12-30", 10, 12, 9, 11, 500];
  const fetch = vi.fn(async () => new Response(lines([["AAA", [bar]]]), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const out = await createHoldingsReader({ url: "http://db" })(parseHoldingsQuery({ symbols: ["AAA", "ZZZ"], candlesFrom: "2026-12-29" }));
  vi.unstubAllGlobals();
  expect(out).toEqual({ candles: { AAA: [bar] } });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(() => parseHoldingsQuery({ candlesFrom: "yesterday" })).toThrow("candlesFrom");
});

it("gives closes on the days of NIFTY, with today's price, and refuses a bad day", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url, init) => {
    const sql = `${decodeURIComponent(String(url))} ${init?.body ?? ""}`;
    return new Response(lines(sql.includes("candles_1d") ? [["AAA", ["2026-12-29"], [10]], ["NIFTY", ["2026-12-29", "2026-12-30"], [100, 101]]] : [["AAA", "2026-12-31", 12], ["NIFTY", "2026-12-31", 102]]), { status: 200 });
  }));
  const out = await createHoldingsReader({ url: "http://db" })(parseHoldingsQuery({ symbols: ["AAA", "ZZZ"], closesFrom: "2026-12-29" }));
  vi.unstubAllGlobals();
  expect(out).toEqual({ days: ["2026-12-29", "2026-12-30", "2026-12-31"], nifty: [100, 101, 102], closes: { AAA: [10, null, 12] } });
  expect(() => parseHoldingsQuery({ closesFrom: "2026-13-40" })).toThrow("closesFrom");
});
