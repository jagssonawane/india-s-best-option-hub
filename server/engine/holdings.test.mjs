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
