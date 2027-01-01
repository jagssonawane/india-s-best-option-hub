import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { proxyGet } from "@/lib/api/proxyClient";
import StrategyScreener from "./StrategyScreener";

vi.mock("@/lib/api/proxyClient", async (original) => ({ ...(await original<object>()), proxyGet: vi.fn() }));
const setup = (strat: string) => ({ strat, kind: "trend", ago: 0, entry: 100, stop: 95, target: 110, risk_pct: 5, past: { n: 8, win: 50, avg: 3, pf: 2 } });
const row = (sym: string, strat: string) => ({ sym, sector: "IT", close: 101, chg: 1, m3: 5, rs63: 4, vol_ratio: 1.2, pe: 20, spark: [1, 2, 3], signals: [setup(strat)] });
const strategy = (name: string, edge: number | null) => ({ name, kind: "trend", exit: "3R", n: 100, win: 40, net: 1.5, edge, unseen: edge, now: 1 });
const answer = {
  day: "2026-12-31", rows: [row("TCS", "Bull flag"), row("SBIN", "NR7 breakout")], strategies: [strategy("Bull flag", 0.66), strategy("NR7 breakout", null)],
  late: [], lookback: 5, nifty: { close: 25000, sma200: 24000, up: true }, cost_pct: 0.34, refreshing: null, meta: {},
};

it("lists the strategies with an edge, and one without when it is picked", async () => {
  vi.mocked(proxyGet).mockImplementation(async (path: string) => ({ data: path.includes("screen") ? answer : {}, meta: { source: "yahoo", asOf: 1, stale: false } }) as never);
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><StrategyScreener /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByRole("link", { name: "TCS" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "SBIN" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Strategies with an edge (1)" }));
  fireEvent.click(screen.getByRole("button", { name: /^NR7 breakout.*40% won, \+1.50% a trade/ }));
  expect(screen.getByText("SBIN")).toBeInTheDocument();
  expect(screen.queryByText("TCS")).toBeNull();
  expect(screen.getByText(/did not beat simply owning every stock/)).toBeInTheDocument();
});
