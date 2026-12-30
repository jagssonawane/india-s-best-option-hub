import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { proxyGet } from "@/lib/api/proxyClient";
import { Cross15 } from "./Cross15";

vi.mock("@/lib/api/proxyClient", async (original) => ({ ...(await original<object>()), proxyGet: vi.fn() }));
const row = { sym: "TCS", sector: "IT", side: 1, ago: 0, at: 1798000000, entry: 100, stop: 98, target: 104, risk_pct: 2, price: 101, move: 1 };

it("lists both sides, filters one, and opens the 15-minute chart", async () => {
  vi.mocked(proxyGet).mockResolvedValue({ data: { rows: [row, { ...row, sym: "SBIN", side: -1, ago: 3 }], checked: 230, asOf: 1798000000 }, meta: { source: "yahoo", asOf: 1, stale: false } });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={["/strategy-screener?view=15m"]}><Cross15 /></MemoryRouter></QueryClientProvider>);
  const tcs = await screen.findByRole("link", { name: "TCS" });
  expect(tcs.getAttribute("href")).toContain("view=15m&chart=TCS&tf=15m&strat=EMA+40%2F75+cross");
  expect(within(tcs.closest("tr")!).getByText("New")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("radio", { name: "Sell" }));
  expect(screen.queryByRole("link", { name: "TCS" })).toBeNull();
  expect(screen.getByRole("link", { name: "SBIN" })).toBeInTheDocument();
});
