import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { proxyGet } from "@/lib/api/proxyClient";
import { AiScan } from "./AiScan";

vi.mock("@/lib/api/proxyClient", async (original) => ({ ...(await original<object>()), proxyGet: vi.fn() }));
const meta = { source: "yahoo" as const, asOf: 1, stale: false };
const answer = {
  plan: { strategies: ["Bull flag"], match: "any", rules: [], sort: "de", descending: false, explanation: "Read as a flag.", not_covered: ["results next week"] },
  syms: ["TCS"], of: 2, notes: [], day: "2026-12-23", fields: { de: { label: "Debt to equity", unit: "×" } },
  steps: [{ rule: null, left: 2 }, { rule: "strategies", left: 2 }, { rule: { field: "de", op: "<=", value: 0.5 }, left: 1 }],
};
const onResult = vi.fn();
const ask = () => {
  render(<QueryClientProvider client={new QueryClient()}><AiScan symbols={["TCS", "INFY"]} scope="2 stocks" onResult={onResult} /></QueryClientProvider>);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "flags with low debt" } });
  fireEvent.click(screen.getByRole("button", { name: "Scan" }));
};
beforeEach(() => onResult.mockClear());

it("scans only the given stocks and shows each rule and what was not checked", async () => {
  vi.mocked(proxyGet).mockResolvedValue({ data: answer, meta });
  ask();
  expect(await screen.findByText("1 of 2 stocks match")).toBeInTheDocument();
  expect(vi.mocked(proxyGet).mock.calls[0][1]).toEqual({ q: "flags with low debt", syms: "TCS,INFY" });
  expect(screen.getByText("Debt to equity at most 0.5×")).toBeInTheDocument();
  expect(screen.getByText(/results next week/)).toBeInTheDocument();
  await waitFor(() => expect(onResult).toHaveBeenLastCalledWith(answer));
});

it("says what to do when no AI key is set", async () => {
  vi.mocked(proxyGet).mockResolvedValue({ data: null, meta: { ...meta, reason: "ai-not-configured" } });
  ask();
  expect(await screen.findByText(/No AI model is set up/)).toBeInTheDocument();
});
