import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { proxyGet } from "@/lib/api/proxyClient";
import NewsScanner from "@/pages/NewsScanner";

vi.mock("@/lib/api/proxyClient", async (original) => ({ ...(await original<object>()), proxyGet: vi.fn() }));
const meta = { source: "yahoo" as const, asOf: 1, stale: false };
const story = (title: string, effect: string, link: string) => ({ heads: [{ time: "2026-12-29T10:00:00+00:00", title, source: "Mint", link }], effect, weight: "High", kind: "Order", why: "A large order." });
const scan = { sym: "HAL", name: "Hindustan Aeronautics", mood: "Mixed", summary: "Orders lead the news.", items: [story("HAL wins order", "Good", "https://a"), story("HAL plant fined", "Bad", "javascript:alert(1)")], read: 40, price: { day: "2026-12-29", close: 4500, chg: 1.2, m1: -3 }, time: 1798000000 };
const runs = () => vi.mocked(proxyGet).mock.calls.filter(([, p]) => (p as { run?: string } | undefined)?.run);

it("shows a stock's last scan for free, asks the AI only on the button, and filters by effect", async () => {
  vi.mocked(proxyGet).mockImplementation(async (_p, params) => ({ data: (params as { run?: string }).run ? scan : { time: null }, meta }));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter initialEntries={["/news-scanner?symbol=hal"]}>
          <NewsScanner />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/No scan of HAL yet/)).toBeInTheDocument();
  expect(runs()).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Scan HAL news" }));
  expect(await screen.findByText("Orders lead the news.")).toBeInTheDocument();
  expect(runs().map(([, p]) => p)).toEqual([{ sym: "HAL", days: "30", run: "1" }]);
  expect(screen.getByRole("link", { name: "HAL wins order" })).toHaveAttribute("href", "https://a");
  expect(screen.getByText("HAL plant fined")).not.toHaveAttribute("href");
  fireEvent.click(screen.getByRole("radio", { name: "Bad" }));
  expect(screen.queryByText("HAL wins order")).toBeNull();
  expect(screen.getByText("HAL plant fined")).toBeInTheDocument();
});

it("asks for a stock first", () => {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <MemoryRouter>
          <NewsScanner />
        </MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  expect(screen.getByText("Find a stock above to begin.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Scan/ })).toBeNull();
});
