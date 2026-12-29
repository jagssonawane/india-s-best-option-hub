import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { SentAlerts } from "./SentAlerts";
import { SWING_ALERTS, linkOf } from "./alertLinks";

vi.mock("@/components/desk/FxChartDialog", () => ({ FxChartDialog: ({ open }: { open: { sym: string; tf: string } | null }) => (open ? <p>{`chart ${open.sym} ${open.tf}`}</p> : null) }));
afterEach(() => vi.unstubAllGlobals());

const Address = () => <p data-testid="address">{useLocation().search}</p>;
function show(node: JSX.Element, entries: object[]) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => (calls.push(url), new Response(JSON.stringify({ data: { entries, next: null }, meta: {} }), { status: 200 }))));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        {node}
        <Address />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return calls;
}
const entry = (o: object) => ({ seq: 1, id: "a", kind: "scan", ruleId: "r", ts: Date.now(), tone: "info", symbol: "", delivery: { telegram: "sent" }, ...o });

it("shows the newest message first and opens the chart of a pair", async () => {
  const calls = show(<SentAlerts />, [
    entry({ seq: 1, type: "scan_ict_fx", title: "Older", message: "x" }),
    entry({ seq: 2, type: "scan_ict_fx", title: "Forex: 1 ICT/SMC buy setup", message: "USDJPY: Liquidity sweep\nBuy 162.755, stop 162.604, target 163.056" }),
  ]);
  fireEvent.click(await screen.findByRole("button", { name: "USDJPY" }));
  expect(screen.getByText("chart USDJPY 60m")).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")[1]).toHaveTextContent("Older");
  expect(calls[0]).toContain("newest=1");
  expect(calls[0]).toContain("types=scan_ict_fx%2Cscan_playbook%2Cscan_fvg");
});

it("puts the chart of a stock in the address, where the page's popup reads it", async () => {
  show(<SentAlerts types={SWING_ALERTS} />, [entry({ type: "scan_ict_swing", title: "Swing stocks", message: "M&M: Order block\nBuy 1.00, stop 0.90, target 1.20", delivery: { telegram: "off" } })]);
  fireEvent.click(await screen.findByRole("link", { name: "M&M" }));
  expect(screen.getByTestId("address")).toHaveTextContent("chart=M%26M");
  expect(screen.getByText("Telegram off")).toBeInTheDocument();
});

it("finds the stock in every kind of line and no other word in capitals", () => {
  const nk = { type: "scan_r1r3_signals", title: "R1 to R3 breakout: 2 new signals", symbol: "TCS" };
  const found = (line: string, e: Parameters<typeof linkOf>[0] = nk) => linkOf(e, line);
  expect(found("TCS 3,100.00 at 09:45, stop 3,050.00, R3 3,200.00, checks 3 of 3, 3120 CE")).toBe("TCS");
  expect(found("360ONE: 50% pullback after a break")).toBe("360ONE");
  expect(found("Stop hit: BAJAJ-AUTO 9,050.00, −0.5% since the signal at 9,100.00")).toBe("BAJAJ-AUTO");
  expect(found("1% below its signal: M&M 3,050.00")).toBe("M&M");
  for (const line of ["Buy 1295.00, stop 1222.20", "Running:", "Nearest to R2:", "3 on the list, 3 signals: 1 at target", "Net −₹88 on ₹10,000 in each signal", "and 3 more"]) expect(found(line)).toBeNull();
  expect(found("IT: Weakening to Leading (daily)", { type: "scan_evening", title: "Evening update", symbol: "" })).toBeNull();
  expect(found("EURUSD buy, Unicorn", { type: "scan_playbook", title: "EURUSD buy, Unicorn", symbol: "EURUSD" })).toBe("EURUSD");
});
