import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { netOf, type Traded } from "@/lib/screenerTrades";
import { OptionPaper, record } from "./OptionPaper";

afterEach(() => vi.unstubAllGlobals());
const ts = Date.parse("2026-12-30T04:16:00Z");
const trade = (o: Partial<Traded>): Traded => ({ id: Math.random().toString(), day: "2026-12-30", scanner: "r1r3", symbol: "TRENT", type: "CE", ts, signalAt: 585, signalPrice: 3310, note: "", status: "closed", expiry: "2027-01-25", strike: 3300, lot: 225, spot: 3312, entry: 100, stop: 95, last: 94, lastAt: ts, exit: 94, endedAt: ts + 60_000, reason: "stop", ...o });

it("takes charges off, counts ended trades only and finds the worst fall", () => {
  const net = netOf(trade({})) as number;
  expect(net).toBeLessThan(-1350); // 6 x 225, and charges
  expect(net).toBeGreaterThan(-1500);
  const r = record([trade({}), trade({ exit: 110, reason: "time", endedAt: ts }), trade({ status: "open", exit: null, reason: null }), trade({ status: "lost", exit: null, reason: null })]);
  expect(r).toMatchObject({ n: 2, won: 1, stopped: 1 });
  expect(r.fall).toBeCloseTo(net);
});

it("shows each strategy's record, says why a signal was not traded, and has a switch", async () => {
  const rows = [{ ...trade({}), id: "s", symbol: "VEDL", scanner: "fire", type: "PE", status: "skipped", note: "No live option prices" }, trade({}), trade({ symbol: "PFC", type: "PE", status: "open", exit: null, endedAt: null, reason: null, level: 312.4, now: { spot: 303.2, left: 17 }, watch: [["warning", "Close to its stop"]] })];
  const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ data: { on: true, stopPct: 5, error: null, rows }, meta: {} }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><OptionPaper /></MemoryRouter></QueryClientProvider>);
  const vedl = (await screen.findByRole("link", { name: "VEDL" })).closest("tr") as HTMLElement;
  expect(within(vedl).getByText("Not traded")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Broker settings" })).toBeInTheDocument();
  expect(within(screen.getByRole("link", { name: "TRENT" }).closest("tr") as HTMLElement).getByText("Stop loss")).toBeInTheDocument();
  const pfc = screen.getByRole("link", { name: "PFC" }).closest("tr") as HTMLElement;
  expect(pfc).toHaveTextContent("Open, be careful");
  expect(pfc).toHaveTextContent("Stock 303.20, out over 312.40");
  expect(within(pfc).getByText("Close to its stop")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("switch", { name: "Trade new signals" }));
  await waitFor(() => expect(fetch.mock.calls.some(([, init]) => init?.method === "POST" && init.body === '{"on":false}')).toBe(true));
});
