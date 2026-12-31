import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { fundamentalStrength, levelOf, type Figures } from "@/lib/portfolio/company";
import type { Holding } from "@/lib/portfolio/reports";
import { CompanyTab } from "./CompanyTab";

afterEach(() => vi.unstubAllGlobals());
const weights = { Business: 15, Growth: 20, Profitability: 15, "Financial health": 15, Valuation: 15, "Industry & economy": 10, Momentum: 10 };
const scores = { Business: 8, Growth: 5, Profitability: 6, "Financial health": 10, Valuation: 1, "Industry & economy": 1, Momentum: null };

it("fundamental strength counts the four parts of the business only, and needs three of them", () => {
  expect(fundamentalStrength({ scores, weights })).toBe(71); // (120 + 100 + 90 + 150) / 65
  expect(fundamentalStrength({ scores: { ...scores, Growth: null }, weights })).toBe(80);
  expect(fundamentalStrength({ scores: { ...scores, Growth: null, Business: null }, weights })).toBeNull();
});

it("judges ratios by the usual limits, P/E and P/B against the sector, and lenders without debt and margin", () => {
  const f = { pe: 30, pb: 8, roce: 9.9, roe: 15, de: 1.5, margin: 4, salesGrowth: 3, profitGrowth: -1, dividend: 2, sectorPe: 25, sectorPb: 4 } as Figures;
  const levels = (sector: string, x = f) => ["pe", "pb", "roce", "roe", "de", "margin", "salesGrowth", "profitGrowth", "dividend"].map((k) => levelOf(k, x, sector));
  expect(levels("Retail Trade")).toEqual(["watch", "risk", "risk", "good", "watch", "risk", "watch", "risk", null]);
  expect(levels("Finance").slice(4, 6)).toEqual([null, null]);
  expect(levelOf("pe", { ...f, pe: null, margin: -5 }, "Retail Trade")).toBe("risk");
  expect(levelOf("pe", { ...f, sectorPe: null }, "")).toBeNull();
});

it("shows scores one stock at a time, the price blocks, ratios and a link to the chart", async () => {
  let running = 0;
  let most = 0;
  const fetch = vi.fn(async (url: string) => {
    const u = String(url);
    if (!u.includes("research")) return new Response(JSON.stringify({ data: { stocks: [{ symbol: "TCS", day: "2026-12-24", change: { w1: -2.5, m1: 1, m3: 2, m6: 3, y1: -20 }, pe: 17.35, pb: 7.5, roce: 52.8, roe: 45.8, de: 0.1, margin: 18.2, salesGrowth: 9.9, profitGrowth: 4.4, dividend: 2.6, marketCap: 9.02e12, sectorPe: 28.4, sectorPb: 4, sectorRoce: 14.1 }] } }), { status: 200 });
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    expect(u).toContain("days=7");
    return new Response(JSON.stringify(u.includes("BEES") ? { data: { scores: { ...scores, Business: null, Growth: null }, weights, total: 50, grade: "Average" }, meta: {} } : u.includes("sym=TCS") ? { data: { scores, weights, total: 55, grade: "Average" }, meta: {} } : { data: null, meta: { reason: "no report" } }), { status: 200 });
  });
  vi.stubGlobal("fetch", fetch);
  const h = (symbol: string, value: number) => ({ symbol, name: symbol, sector: symbol === "GOLDBEES" ? "Funds" : "Technology Services", qty: 1, avg: 1, price: value, value, invested: 1, gain: 1, day: 10, long: 1, short: 0, unknown: 0 }) as unknown as Holding;
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CompanyTab holdings={[h("XYZ", 100), h("TCS", 1010), h("GOLDBEES", 5)]} /></MemoryRouter></QueryClientProvider>);
  expect(await screen.findByText(/No score for XYZ: no report/, {}, { timeout: 10_000 })).toBeInTheDocument();
  expect(most).toBe(1);
  expect(screen.queryByText("50")).toBeNull(); // a fund: known too little about to score
  const [first, second] = screen.getAllByRole("link", { name: /TCS/ }).map((l) => l.closest("tr") as HTMLElement);
  for (const text of ["55", "Average", "71", "Good", "+1.0%", "−2.5%", "−20.0%"]) expect(within(first).getAllByText(text).length).toBeGreaterThan(0);
  for (const text of ["17.4", "52.8%", "₹9,02,000 cr"]) expect(within(second).getByText(text)).toBeInTheDocument();
  expect(within(second).getByText("sector 28.4").parentElement).toHaveAttribute("title", "Healthy");
  fireEvent.click(screen.getByRole("radio", { name: "By sector" }));
  expect(screen.getAllByText(/2 stocks · 99.6% of the portfolio · sector P\/E 28.4 · sector ROCE 14.1%/)).toHaveLength(2);
  fireEvent.change(screen.getByRole("searchbox", { name: "Find a stock" }), { target: { value: "gold" } });
  expect(screen.queryByRole("link", { name: /TCS/ })).toBeNull();
  expect(screen.getAllByRole("link", { name: /GOLDBEES/ })).toHaveLength(2);
  expect(screen.getByText("1 of 3 stocks")).toBeInTheDocument();
  fireEvent.change(screen.getByRole("searchbox", { name: "Find a stock" }), { target: { value: "" } });
  expect(within(screen.getAllByRole("link", { name: /TCS/ })[0].closest("tr") as HTMLElement).getByRole("link").getAttribute("href")).toContain("chart=TCS");
});
