import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { installResizeObserver, renderPage } from "@/components/positions/testUtils";
import { matchRoundTrips } from "@/lib/journal";
import { exitOf, netOf, toFills, type Traded } from "@/lib/screenerTrades";

vi.mock("@/hooks/useMarketData", () => ({
  useLiveOptionChain: () => ({ data: undefined, isLoading: false, isError: false }),
  useAllIndices: () => ({ data: {}, isLoading: false }),
}));

const ts = Date.parse("2026-12-30T04:16:00Z");
const trade = (o: Partial<Traded>): Traded => ({ id: "a", day: "2026-12-30", scanner: "r1r3", symbol: "TRENT", type: "CE", ts, signalAt: 585, signalPrice: 3310, note: "", status: "closed", expiry: "2027-01-25", strike: 3300, lot: 225, spot: 3312, entry: 100, stop: 95, last: 94, lastAt: ts, exit: 94, endedAt: ts + 60_000, reason: "stop", ...o });
const ROWS = [trade({}), trade({ id: "b", scanner: "fire", symbol: "PFC", strike: 242.5, type: "PE", status: "open", entry: 10, stop: 9.5, last: 10.4, exit: null, endedAt: null, reason: null }), { ...trade({ id: "c", symbol: "VEDL" }), status: "skipped", note: "No live option prices" }];

beforeAll(installResizeObserver);
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).includes("option-trades") ? new Response(JSON.stringify({ data: { on: true, stopPct: 5, error: null, rows: ROWS }, meta: {} }), { status: 200 }) : new Response("{}", { status: 503 }))));
});
afterEach(() => vi.unstubAllGlobals());

it("keeps the strategy and the net in the journal, apart from own trades in the same contract", () => {
  const t = trade({});
  const own = { ...toFills(t)[0], id: "own", orderId: "own", strategy: undefined, side: "SELL" as const, ts: ts + 1000 };
  const { trips, open } = matchRoundTrips([...toFills(t), own], { now: new Date(ts + 120_000) });
  expect(trips).toMatchObject([{ strategy: "R1 to R3 breakout", entryPrice: 100, exitPrice: 94 }]);
  expect(trips[0].net).toBeCloseTo(netOf(t) as number, 1);
  expect(open).toHaveLength(1);
  expect(toFills(trade({ status: "lost", exit: null, endedAt: null, reason: null }))).toEqual([]);
});

it("calls a trail that sold at a loss a stop loss", () => {
  expect(exitOf(trade({ reason: "trail" }))[0]).toBe("Stop loss");
  expect(exitOf(trade({ reason: "trail", exit: 120 }))[0]).toBe("Trailing stop");
});

it("shows the trades with their strategy on all three pages, without touching the paper account", async () => {
  const Paper = (await import("@/pages/PaperTrading")).default;
  const paper = renderPage(<Paper />, "/paper-trading");
  const pfc = (await screen.findByText("Fire and Forget")).closest("tr") as HTMLElement;
  expect(pfc).toHaveTextContent(/242.5.*Stop 9.50/);
  expect(within(pfc).queryByRole("button")).toBeNull();
  const closed = screen.getByRole("tab", { name: "Closed trades" });
  fireEvent.mouseDown(closed);
  fireEvent.click(closed);
  expect((await screen.findByText("R1 to R3 breakout")).closest("tr")).toHaveTextContent(/TRENT.*Stop loss/);
  paper.unmount();
  expect(localStorage.getItem("mc_paper_v1") ?? "").not.toContain("PFC");

  const shared = renderPage(<Paper />, "/paper-trading?tab=screener");
  expect(await screen.findByText("No live option prices")).toBeInTheDocument();
  shared.unmount();

  const Tracker = (await import("@/pages/PositionTracker")).default;
  const tracker = renderPage(<Tracker />, "/position-tracker?account=paper");
  expect(await screen.findByText("Fire and Forget: PFC")).toBeInTheDocument();
  tracker.unmount();

  const Journal = (await import("@/pages/Journal")).default;
  renderPage(<Journal />, "/journal?source=paper");
  await waitFor(() => expect(screen.getAllByText("R1 to R3 breakout").length).toBeGreaterThan(0));
});
