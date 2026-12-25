import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import { FxMarketPanels } from "@/components/desk/FxMarket";
import { FavStar, matches } from "@/components/desk/FxPick";
import { PairPerformance } from "@/components/desk/PairPerformance";
import { PublishButton } from "@/components/desk/PublishButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { engineStore } from "@/lib/alerts/serverEngine";
import ForexBacktest from "@/pages/ForexBacktest";
import SectorPerformance from "@/pages/SectorPerformance";

const calls: { url: string; body: unknown }[] = [];
function open(page: JSX.Element, answers: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body ? JSON.parse(String(init.body)) : null });
    const hit = Object.entries(answers).find(([route]) => String(url).includes(route));
    return new Response(JSON.stringify({ data: hit?.[1] ?? null, meta: { source: "yahoo", asOf: Date.now(), stale: !hit, reason: hit ? undefined : "off" } }), { status: hit ? 200 : 503, headers: { "content-type": "application/json" } });
  }));
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter>{page}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
beforeAll(installResizeObserver);
beforeEach(() => {
  localStorage.clear();
  engineStore.resetForTests();
  calls.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

const PERIODS = ["m15", "h1", "h4", "d1", "w1", "m1"];
const every = <T,>(v: T) => Object.fromEntries(PERIODS.map((p) => [p, v]));
const pair = (base: string, quote: string, chg: number) => ({ sym: base + quote, base, quote, group: "Major", digits: 5, price: 1.1, moves: every({ chg, z: 2.4, pips: chg * 100 }), rsi: 61, vol: 7.2, pos20: 88, spread_pips: 1.1 });

describe("forex market panels", () => {
  it("ranks the movers and shows a currency against another from both sides", async () => {
    const onOpen = vi.fn();
    open(<FxMarketPanels onOpen={onOpen} />, {
      "desk/fx/market": { periods: PERIODS.map((key) => ({ key, label: key })), strength: every({ EUR: 1, USD: -0.5 }), meter: [{ ccy: "EUR", score: 7.5, turn: 1 }, { ccy: "USD", score: 3, turn: -1 }], rows: [pair("EUR", "USD", 1), pair("GBP", "USD", 2), pair("USD", "JPY", -3)], meta: {} },
    });
    const gain = await screen.findByRole("region", { name: "Top gainers" });
    expect(within(gain).getAllByRole("button").map((b) => b.textContent)).toEqual(["GBPUSD", "EURUSD"]);
    expect(within(screen.getByRole("region", { name: "Top losers" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["USDJPY"]);
    expect(screen.getByRole("img", { name: "EUR strength 7.5 of 10, rising" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "USD against EUR −0.99%, open EURUSD" }));
    expect(onOpen).toHaveBeenCalledWith("EURUSD");
  });

  it("finds pairs by code, slash, metal name and group, and keeps favourites", () => {
    const gold = { sym: "XAUUSD", group: "Metal" };
    for (const text of ["xau", "gold", "XAU/USD", "usd metal"]) expect(matches(gold, { text, only: "all" }, [])).toBe(true);
    expect(matches(gold, { text: "eur", only: "all" }, [])).toBe(false);
    expect(matches(gold, { text: "", only: "fav" }, [])).toBe(false);
    render(<FavStar sym="XAUUSD" />);
    const star = screen.getByRole("button", { name: "XAUUSD favourite" });
    fireEvent.click(star);
    expect(star).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("mc_fx_favourites_v1")).toBe('["XAUUSD"]');
  });

  it("turns the last signals into rupees at the chosen risk", async () => {
    const signal = { strat: "BOS", side: 1, status: "CLOSED", t_in: 1798000000, p_in: 1.1, stop: 1.09, target: 1.12, R: 1.9 };
    open(<PairPerformance sym="EURUSD" tf="60m" strat="" onPick={() => undefined} />, {
      "desk/fx/pair": { sym: "EURUSD", digits: 5, from: 1790000000, strategies: [{ strat: "BOS", summary: { n: 40, win: 45, avgR: 0.1, totR: 4, pf: 1.2, dd: 3 }, curve: [0, 4] }], signals: [signal, { ...signal, t_in: 1, status: "OPEN", R: -0.4 }], rules: { target_r: 2, hold: 48 } },
    });
    expect(await screen.findAllByText("+₹1,900")).toHaveLength(2); // the trade, and the sum of the closed ones
    fireEvent.change(screen.getByLabelText("Risk per trade ₹"), { target: { value: "500" } });
    expect(screen.getAllByText("+₹950")).toHaveLength(2);
    expect(screen.getByText("+₹2,000")).toBeInTheDocument();
  });
});

it("publishes the edited text to the chosen bot only after Send", async () => {
  const bots = [{ id: "main", name: "Main bot", botId: "1", chats: [] }];
  open(<PublishButton title="EURUSD buy" text="Entry 1.1" />, { "engine/status": { telegram: { configured: true, bots } }, "telegram/publish": { ok: true } });
  fireEvent.click(screen.getByRole("button", { name: "Publish EURUSD buy" }));
  fireEvent.change(await screen.findByLabelText("Message"), { target: { value: "Entry 1.2" } });
  expect(calls.some((c) => c.url.includes("publish"))).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  await vi.waitFor(() => expect(calls.find((c) => c.url.includes("publish"))?.body).toEqual({ bot: "main", title: "EURUSD buy", text: "Entry 1.2" }));
});

it("shows sectors by themselves and against NIFTY, and their companies", async () => {
  const r = (d1: number, y1: number) => ({ d1, y1, high: -5 });
  open(<SectorPerformance />, {
    "desk/sectors": {
      day: "2026-12-24", periods: [{ key: "d1", label: "1D", yearly: false }, { key: "y1", label: "1Y", yearly: true }], absent: 0, meta: {}, nifty: r(1, 10), all: { n: 2, equal: r(1, 1), cap: r(1, 1) },
      groups: [{ level: "sector", name: "Metals", parent: "Metals", n: 1, equal: r(9, 9), cap: r(3, 4), members: ["VEDL"] }], stocks: { VEDL: { name: "Vedanta", mcap_cr: 100, ...r(3, 4) } },
    },
  });
  const row = (await screen.findByRole("button", { name: /Metals/ })).closest("tr")!;
  expect(within(row).getByText("+3.00%")).toBeInTheDocument();
  fireEvent.click(within(row).getByRole("button"));
  expect(screen.getByRole("link", { name: "VEDL" })).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Against NIFTY" }), { button: 0 });
  const against = (await screen.findByText("1/2", { selector: "tr:nth-child(3) td" })).closest("tr")!;
  expect(within(against).getByText("+2.00%")).toBeInTheDocument();
  expect(within(against).getByText("−6.00%")).toBeInTheDocument();
});

it("runs a forex backtest with lots, spread, stop and side, and answers in dollars and pips", async () => {
  const past = { n: 30, win: 40, avgR: 0.1, totR: 3, pf: 1.1, dd: 4 };
  const trade = { sym: "EURUSD", side: -1, status: "CLOSED", t_in: 1798000000, t_out: 1798010000, p_in: 1.1, stop: 1.102, target: 1.096, p_out: 1.096, R: 1.9, pips: 38, usd: 95 };
  open(<ForexBacktest />, {
    "desk/strategies": { strategies: [{ id: null, name: "BOS", market: "fx", logic: "Break of structure.", code: "" }], fields: {}, ops: {}, stop_bars: [], notes: {} },
    "desk/backtest": {
      summary: past, curve: [], months: [], years: [], sides: { "1": past, "-1": past }, by: [{ ...past, sym: "EURUSD" }], tested: 1, from: 1790000000, to: 1798000000, trades: [trade], cost_pct: null,
      cash: { net: 300, pips: 120, won: 12, pf: 1.25, best: 95, worst: -52.5, dd: 210, curve: [[1790000000, -50], [1798000000, 300]], months: [["2026-10", -50], ["2026-12", 350]], by: { EURUSD: { n: 30, usd: 300, pips: 120 } }, sides: { "-1": { n: 30, usd: 300, pips: 120 } } },
    },
  });
  fireEvent.change(await screen.findByLabelText("Lots"), { target: { value: "0.25" } });
  fireEvent.change(screen.getByLabelText("Spread, pips"), { target: { value: "1.5" } });
  fireEvent.change(screen.getByLabelText("Stop, pips"), { target: { value: "0.2" } });
  const go = screen.getByRole("button", { name: "Run backtest" });
  expect(go).toBeDisabled(); // a stop under one pip
  fireEvent.change(screen.getByLabelText("Stop, pips"), { target: { value: "20" } });
  fireEvent.click(screen.getByText("Sell only"));
  fireEvent.click(go);
  expect(await screen.findByText("+120.0 pips")).toBeInTheDocument();
  const asked = new URL(calls.find((c) => c.url.includes("desk/backtest"))!.url).searchParams;
  expect(Object.fromEntries(asked)).toEqual({ market: "fx", strat: "BOS", tf: "60m", sym: "EURUSD", rr: "2", hold: "48", side: "sell", lots: "0.25", spread: "1.5", sl: "20" });
  expect(screen.getByText("First half of the time −$50.00, second half +$350.00")).toBeInTheDocument();
  expect(screen.getByText("Buy $0.00 in 0 trades, sell +$300.00 in 30")).toBeInTheDocument();
  expect(screen.getByText("+38.0 pips")).toBeInTheDocument();
});
