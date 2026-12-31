import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { Holding } from "@/lib/portfolio/reports";
import { HoldingsTable } from "./HoldingsTable";

afterEach(() => vi.unstubAllGlobals());

const bar = (day: string, close: number) => [day, close, close + 1, close - 1, close, 100];

it("shows each stock's trend for the chosen period in the table, and candle charts in the chart view", async () => {
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.hasPointerCapture = vi.fn(() => false);
  const candles = { TCS: [bar("2026-01-05", 200), bar("2026-08-15", 100), bar("2026-12-31", 120)], INFY: [bar("2026-01-05", 50), bar("2026-08-15", 100), bar("2026-12-31", 90)] };
  const fetch = vi.fn(async () => new Response(JSON.stringify({ data: { candles } }), { status: 200 }));
  vi.stubGlobal("fetch", fetch);
  const holdings = ["NEW", "INFY", "TCS"].map((symbol, i) => ({ symbol, name: symbol, qty: 1, avg: 1, invested: 1, price: 1, value: 10 - i, gain: 0, day: 0, long: 1, short: 0, unknown: 0 }) as unknown as Holding);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <HoldingsTable holdings={holdings} lots={[]} today="2026-12-31" onAlert={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("img", { name: "TCS, 6M: +20.0%. Open the chart" })).toBeInTheDocument();
  expect(screen.queryByRole("img", { name: /^NEW/ })).toBeNull();
  const order = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("link")[0].textContent);
  fireEvent.click(screen.getByRole("button", { name: /Trend, 6M/ }));
  expect(order()).toEqual(["TCS", "INFY", "NEW"]);
  fireEvent.keyDown(screen.getByRole("combobox", { name: "Duration of the charts" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("option", { name: "1 year" }));
  expect(order()).toEqual(["INFY", "TCS", "NEW"]);

  fireEvent.click(screen.getByRole("radio", { name: "Chart view" }));
  const cards = screen.getAllByRole("listitem").filter((c) => within(c).queryByRole("link"));
  expect(cards.map((c) => within(c).getByRole("link").textContent)).toEqual(["INFY", "TCS", "NEW"]);
  expect(cards[1]).toHaveTextContent("+20.00 (+20.00%)");
  expect(cards[1].querySelectorAll("path").length).toBeGreaterThan(0);
  expect(cards[2]).toHaveTextContent("No daily candles saved");
  expect(fetch).toHaveBeenCalledTimes(1); // another duration or view reads nothing again
});
