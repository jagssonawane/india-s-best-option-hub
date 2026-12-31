import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useCloses } from "@/lib/portfolio/api";
import { buildLedger, type StockInfo } from "@/lib/portfolio/ledger";
import { buildReports } from "@/lib/portfolio/reports";
import type { Portfolio, Txn } from "@/lib/portfolio/store";
import { ReportChart } from "./ReportChart";
import { TrendTab } from "./TrendTab";
import type { PortfolioView } from "./usePortfolio";

installResizeObserver();
vi.mock("@/lib/portfolio/api", () => ({ useCloses: vi.fn() }));

const days = Array.from({ length: 60 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
const today = days[59];
const buy = (id: string, date: string, more: Partial<Txn> = {}): Txn => ({ id, symbol: "A", side: "BUY", qty: 10, price: 100, date, charges: 0, stt: 0, source: "", ...more });
const info = new Map([["A", { symbol: "A", isin: "", name: "A", sector: "IT", kind: "stock", price: 159, prev: 158, day: today, high2018: null, actions: [] } as StockInfo]]);
const view = (chosen: Portfolio[]) => ({ chosen, info, today, live: false, state: { version: 1, portfolios: chosen, active: "all" }, stocks: { data: info, error: null, isLoading: false } }) as unknown as PortfolioView;
const show = (chosen: Portfolio[]) => render(<TooltipProvider><TrendTab view={view(chosen)} /></TooltipProvider>);
const folio = (id: string, name: string, txns: Txn[]): Portfolio => ({ id, name, txns, events: {} });

vi.mocked(useCloses).mockReturnValue({ data: { days, nifty: days.map(() => 100), closes: { A: days.map((_, i) => 100 + i) } }, error: null, isLoading: false } as never);

it("keeps the portfolios apart, and compares them from the day each began", () => {
  show([folio("x", "Mine", [buy("1", days[0])]), folio("y", "Family", [buy("2", days[20], { price: 120 })])]);
  const table = within(screen.getByRole("region", { name: "Portfolios compared" }));
  const row = (name: string) => table.getByText(name).closest("tr")!.textContent;
  expect(row("Mine")).toMatch(/1,590.*50%.*590.*59\.0%/);
  expect(row("Family")).toMatch(/since .*1,590.*50%.*390.*32\.5%/);
  expect(row("Together")).toMatch(/3,180/);
  expect(screen.getByRole("radio", { name: "Your trades" })).toBeChecked();
});

it("starts with today's shares when no purchase date is known, and says so for the real trades", () => {
  show([folio("x", "Mine", [buy("1", today, { dateUnknown: true })])]);
  expect(screen.getByRole("radio", { name: "Today's shares" })).toBeChecked();
  expect(screen.getByText(/It is not your real history/)).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Portfolios compared" })).toBeNull();
  fireEvent.click(screen.getByRole("radio", { name: "Your trades" }));
  expect(screen.getByText(/1 stock has no purchase date/)).toBeInTheDocument();
});

it("draws a chart for every report that has rows", () => {
  const txns = [buy("1", "2025-01-10"), buy("2", "2025-11-10"), buy("3", "2026-02-10", { side: "SELL", qty: 5, price: 150 }), buy("4", "2026-05-11", { side: "SELL", qty: 10, price: 90 })];
  const held = new Map([["A", { ...info.get("A")!, actions: [{ day: "2025-06-10", kind: "dividend", value: 2 }] }]]);
  const reports = buildReports({ ledger: buildLedger([folio("x", "Mine", txns)], held, today), info: held, txns, today, year: "all" });
  const drawn = reports.filter((report) => {
    const { container, unmount } = render(<ReportChart report={report} year="all" />);
    const any = container.childElementCount > 0;
    unmount();
    return any;
  });
  expect(drawn.map((r) => r.id)).toEqual(reports.map((r) => r.id));
});
