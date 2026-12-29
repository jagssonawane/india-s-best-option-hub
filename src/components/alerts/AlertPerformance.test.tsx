import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { AlertTrade } from "@/lib/alerts/serverEngine";
import AlertPerformance from "./AlertPerformance";
import { tally } from "./performance";

vi.mock("@/components/desk/FxChartDialog", () => ({ FxChartDialog: ({ open }: { open: { sym: string } | null }) => (open ? <p>{`chart ${open.sym}`}</p> : null) }));
afterEach(() => vi.unstubAllGlobals());

const trade = (o: Partial<AlertTrade>): AlertTrade => ({ id: Math.random().toString(), kind: "ict_fx", symbol: "EURUSD", strat: "Order block", side: 1, ts: Date.parse("2026-12-29T08:00:00Z"), entry: 1.1, stop: 1.09, target: 1.12, digits: 5, fill: null, status: "active", r: 0.4, exit: null, endedAt: null, note: "", ...o });
const rows = [
  trade({}),
  trade({ symbol: "USDJPY", fill: 1.1012, status: "target", r: 1.9 }),
  trade({ symbol: "TCS", kind: "r1r3", strat: null, status: "stop", r: -1 }),
  trade({ symbol: "HYUNDAI", kind: "fire", side: -1, stop: null, status: "closed", r: -0.6 }),
  trade({ symbol: "GBPUSD", status: "missed", r: null, ts: Date.parse("2026-12-28T08:00:00Z") }),
];

it("counts ended trades only", () => {
  expect(tally(rows)).toMatchObject({ sent: 5, active: 1, won: 1, lost: 2, average: expect.closeTo(0.1) });
  expect(tally([rows[0]]).average).toBeNull();
});

it("shows each day with its trades, active ones apart, and opens a chart", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: { rows, at: Date.now(), error: null }, meta: {} }), { status: 200 })));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <AlertPerformance />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("4 sent, 1 active, 1 won, 2 lost")).toBeInTheDocument();
  const row = (name: string) => within(screen.getByText(name).closest("tr") as HTMLElement);
  expect(row("USDJPY").getByText("Target")).toBeInTheDocument();
  expect(row("USDJPY").getByText("+1.90R")).toBeInTheDocument();
  expect(row("USDJPY").getByText("got 1.10120")).toBeInTheDocument();
  expect(row("TCS").getByText("−1.00R")).toBeInTheDocument();
  expect(row("HYUNDAI").getByText("None")).toBeInTheDocument();
  expect(row("EURUSD").getByText("Active")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "USDJPY" }));
  expect(screen.getByText("chart USDJPY")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Fire and Forget" }));
  expect(screen.queryByText("USDJPY")).toBeNull();
  expect(screen.getByText("HYUNDAI")).toBeInTheDocument();
});
