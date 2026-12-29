import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { proxyGet } from "@/lib/api/proxyClient";
import type { Holding } from "@/lib/portfolio/reports";
import { AiTab } from "./AiTab";

vi.mock("@/lib/api/proxyClient", async (original) => ({ ...(await original<object>()), proxyGet: vi.fn() }));
const meta = { source: "yahoo" as const, asOf: 1, stale: false };
const review = (sym: string) => ({
  sym, verdict: "Sell", summary: `${sym} is weak.`, results: "Profit fell.", news: "", for_it: [], against: ["Debt is high"], watch: "", dropped: 0, time: 1798000000,
  quarters: [{ ends: "2026-09-30", sales: 1200, profit: 90, sales_growth: 4.2, profit_growth: -11 }], headlines: [{ day: "2026-12-20", title: "Bad link", source: "X", link: "javascript:alert(1)" }],
});
const holdings = ["TCS", "INFY", "ITC"].map((symbol) => ({ symbol }) as Holding);

it("asks for nothing by itself, then reviews all one after the other and goes on after a failure", async () => {
  const asked: string[] = [];
  let open = 0;
  vi.mocked(proxyGet).mockImplementation(async (_path, params) => {
    const sym = String((params as { sym: string }).sym);
    asked.push(sym);
    expect(++open).toBe(1);
    await new Promise((r) => setTimeout(r, 5));
    open--;
    return sym === "INFY" ? { data: null, meta: { ...meta, reason: "ai-not-configured" } } : { data: review(sym), meta };
  });
  render(<QueryClientProvider client={new QueryClient()}><AiTab holdings={holdings} /></QueryClientProvider>);
  expect(asked).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Review all" }));
  await waitFor(() => expect(screen.getAllByText("Sell")).toHaveLength(2));
  expect(asked).toEqual(["TCS", "INFY", "ITC"]);
  expect(screen.getByText(/No AI model is set up/)).toBeInTheDocument();
  expect(screen.getAllByText("+4.2%")).toHaveLength(2);
  expect(screen.getAllByText("Bad link")[0]).not.toHaveAttribute("href");
});
