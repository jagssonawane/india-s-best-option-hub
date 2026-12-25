import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import ServiceHealth from "@/pages/ServiceHealth";

const at = Date.parse("2026-12-24T13:20:00+05:30");
const answer = (status: string) => ({
  data: {
    proxy: { version: "2.0.0", startedAt: at },
    checkedAt: at,
    nextCheckAt: at + 900_000,
    services: [{ id: "swing", name: "Swing engine", use: "Sector map", where: "http://127.0.0.1:8810", status, since: at, error: status === "down" ? "Not answering" : null }],
  },
  meta: { source: "cache", asOf: at, stale: false },
});
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function open(fetchImpl: (url: string) => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL) => fetchImpl(String(url))));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter>
          <ServiceHealth />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("service health page", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows a down service in red with its time, and green again after Check now", async () => {
    open(async (url) => json(answer(url.includes("check=1") ? "up" : "down")));
    await screen.findByText("Swing engine");
    expect(row("Swing engine")).toHaveTextContent(/127\.0\.0\.1:8810.*Not answering.*Down.*since 24 Dec 2026, 13:20 IST/);
    expect(screen.getByText("Down")).toHaveClass("text-bearish");
    expect(screen.getByRole("status")).toHaveTextContent("1 down");
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(row("Swing engine")).toHaveTextContent("Running"));
    expect(screen.getByRole("status")).toHaveTextContent("None down");
  });

  it("marks the proxy itself down when nothing answers", async () => {
    open(async () => { throw new TypeError("Failed to fetch"); });
    await waitFor(() => expect(row("Data proxy")).toHaveTextContent("Down"));
  });

  it("does not call a proxy without this route down", async () => {
    open(async () => json({ data: null, meta: { source: "cache", asOf: at, stale: true, reason: "Unknown /api/x route" } }, 404));
    await screen.findByText("This proxy cannot check the other services.");
    expect(row("Data proxy")).toHaveTextContent("Running");
  });
});
