import { expect, it } from "vitest";
import type { SmLive, SmStock } from "./api";
import { onlyStocks } from "./onlyStocks";

it("ranks and counts again among the chosen stocks", () => {
  const s = (sym: string, sector: string, pct: number, rank: number) => ({ sym, sector, pct, rank, side: pct > 0 ? "bull" : "bear" }) as SmStock;
  const d = { stocks: [s("A", "IT", 3, 1), s("B", "IT", 2, 2), s("C", "BANK", 1, 3), s("D", "IT", -1, 1)], bull: ["A", "B", "C"], bear: ["D"], sectors: [], indices: {} } as unknown as SmLive;
  const out = onlyStocks(d, new Set(["B", "C", "D", "UNKNOWN"]));
  expect(out.bull).toEqual(["B", "C"]);
  expect(out.stocks.map((x) => x.rank)).toEqual([1, 2, 1]);
  expect(out.sectors).toEqual([
    { name: "BANK", pct: 1, up: 1, down: 0, n: 1 },
    { name: "IT", pct: 0.5, up: 1, down: 1, n: 2 },
  ]);
});
