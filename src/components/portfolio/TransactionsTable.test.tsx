import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { StockInfo } from "@/lib/portfolio/ledger";
import type { Portfolio, Txn } from "@/lib/portfolio/store";
import { TransactionsTable } from "./TransactionsTable";
import type { PortfolioView } from "./usePortfolio";

const today = "2027-01-01";
const row = (symbol: string, qty: number, price: number): Txn => ({ id: symbol, symbol, side: "BUY", qty, price, date: today, statedOn: today, dateUnknown: true, charges: 0, stt: 0, source: "file" });
const stock = (symbol: string, actions: StockInfo["actions"]) => [symbol, { symbol, isin: "", name: symbol, sector: "", kind: "stock", price: 1, prev: 1, day: today, high2018: null, actions }] as const;
const info = new Map<string, StockInfo>([
  stock("TATATECH", [{ day: "2023-11-30", kind: "ipo_price", value: 500 }]),
  stock("SADHNANIQ", [{ day: "2026-02-18", kind: "rights", value: 8 }, { day: "2026-02-18", kind: "rights_price", value: 1 }, { day: "2026-02-18", kind: "rights_days", value: 22 }]),
]);
let saved: Portfolio;
function Page() {
  const [p, set] = useState<Portfolio>({ id: "p", name: "P", events: {}, txns: [row("TATATECH", 30, 500), row("SADHNANIQ", 90, 5)] });
  saved = p;
  return <TransactionsTable view={{ chosen: [p], today, info, state: { portfolios: [p] }, update: (_: string, f: (p: Portfolio) => Portfolio) => set(f) } as unknown as PortfolioView} />;
}

it("fills IPO dates at once and takes rights shares out of a row with one click", () => {
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Fill 1 IPO date" }));
  expect(saved.txns[0]).toMatchObject({ date: "2023-11-30", qty: 30, price: 500 });
  fireEvent.click(screen.getByRole("button", { name: /Rights 8:1 at ₹1, 12 Mar 2026: 80 shares/ }));
  expect(saved.txns.slice(1).map((t) => [t.qty, t.price, t.date, !!t.dateUnknown])).toEqual([[10, 37, today, true], [80, 1, "2026-03-12", false]]);
  expect(screen.queryByRole("button", { name: /Rights/ })).toBeNull();
});
