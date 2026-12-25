import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import { TooltipProvider } from "@/components/ui/tooltip";
import SwingIndexTrades from "@/pages/SwingIndexTrades";
import SwingLab from "@/pages/SwingLab";

const strategy = { exit_name: "3R or 40 days", n: 2707, win: 52.1, days: 30.7, net: 3.76, excess: 0.59, OOS_exc: 0.62, years: { "2024": 1.7 } };
const trade = { sym: "NIFTY", side: 1, t_in: 1798000000, p_in: 100, stop: 90, target: 130, t_out: 1798003600, p_out: 130, status: "CLOSED", reason: "target", R: 2.9 };

const metrics = { "CAGR%": 33.2, "maxDD%": -18.8, Sharpe: 1.72, "years%": { "2024": 24.8 } };
const lab = {
  built: "2026-12-03T22:23",
  cost_pct: 0.341,
  stocks: 465,
  trades: 620000,
  strategies: { "VCP tightening break": strategy },
  removed: ["Golden cross"],
  profile: { Sector: [{ k: "Realty", n: 66, avg: 6.95, win: 66.7 }] },
  best_stocks: [],
  candidate: { strat: "VCP tightening break", label: "VCP", rules: ["Longs only"], metrics, nifty: metrics, ew: metrics, curve: [], curve_ew: [], curve_nifty: [], regime: [], skipped: { n: 0, avg: null }, trades: 10, win: 52 },
  robust: [],
  live: null,
  list: ["VCP tightening break", "Golden cross"],
  exits: {},
  meta: { source: "yahoo", asOf: null, state: "eod", stale: false },
};

function open(page: JSX.Element, answers: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL) => {
      const hit = Object.entries(answers).find(([route]) => String(url).includes(`/api/swing/${route}`));
      const body = hit ? { data: hit[1], meta: { source: "yahoo", asOf: Date.now(), stale: false } } : { data: null, meta: { source: "cache", asOf: Date.now(), stale: true, reason: "swing-engine-off" } };
      return new Response(JSON.stringify(body), { status: hit ? 200 : 503, headers: { "content-type": "application/json" } });
    }),
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("swing pages", () => {
  beforeAll(installResizeObserver);
  afterEach(() => vi.unstubAllGlobals());

  it("keeps the whole lab on one page and opens a strategy's trades over it", async () => {
    open(<SwingLab />, { "lab/swing": lab });
    for (const part of [/Stocks in radar/, /What kind of stocks/, /Swing leaderboard/]) expect(await screen.findByRole("heading", { name: part })).toBeInTheDocument();
    const row = (await screen.findByRole("link", { name: "VCP tightening break" })).closest("tr") as HTMLElement;
    for (const text of ["2,707", "52.1%", "+3.76%", "+0.59%", "+0.62%", "+1.70%"]) expect(within(row).getByText(text)).toBeInTheDocument();
    expect(within(row).getByText("★")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("link"));
    const popup = await screen.findByRole("dialog", { name: "RELIANCE" });
    expect(await within(popup).findByRole("combobox", { name: "Strategy whose trades are drawn" })).toHaveValue("VCP tightening break");
    fireEvent.click(within(popup).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: /Swing leaderboard/ })).toBeInTheDocument();
  });

  it("counts only closed paper trades", async () => {
    open(<SwingIndexTrades />, { "lab/journal": { updated: 1, trades: [trade, { ...trade, t_in: 1798000300, status: "OPEN", R: -0.1, reason: undefined }] } });
    expect(await screen.findByText("1 not closed")).toBeInTheDocument();
    expect(screen.getAllByText("+2.90R")).toHaveLength(3); // total, average and the trade itself
    expect(screen.queryByText("−0.10R")).toBeNull();
  });

  it("says how to start the engine when it is off", async () => {
    open(<SwingLab />, {});
    expect(await screen.findByText(/npm run swing/)).toBeInTheDocument();
  });
});
