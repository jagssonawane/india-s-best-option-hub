import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import { FxMarketPanels } from "@/components/desk/FxMarket";
import { FavStar, matches } from "@/components/desk/FxPick";
import { KeyLevelsTable, named } from "@/components/desk/KeyLevelsTable";
import type { KeyLevels } from "@/lib/desk/api";
import { PairPerformance } from "@/components/desk/PairPerformance";
import { TradeMoney } from "@/components/desk/SizeCells";
import { tradeWords } from "@/lib/desk/lots";
import { PublishButton } from "@/components/desk/PublishButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { engineStore } from "@/lib/alerts/serverEngine";
import { FxTradesDialog } from "@/components/backtest/FxTradesDialog";
import ForexBacktest from "@/pages/ForexBacktest";
import { SmartChart } from "@/components/swing/SmartChart";
import ForexIct from "@/pages/ForexIct";
import ForexPlaybook from "@/pages/ForexPlaybook";
import ForexSmartMoney from "@/pages/ForexSmartMoney";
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

  it("brings favourites from the desk service, and sends this browser's own when none were saved there", async () => {
    const visit = async (mine: string[], theirs: string[] | null) => {
      localStorage.clear();
      if (mine.length) localStorage.setItem("mc_fx_favourites_v1", JSON.stringify(mine));
      const sent: unknown[] = [];
      vi.stubGlobal("fetch", vi.fn(async (_: string, init?: RequestInit) => {
        if (init?.method === "POST") sent.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ data: { list: theirs }, meta: { source: "cache", asOf: 1, stale: false } }), { headers: { "Content-Type": "application/json" } });
      }));
      vi.resetModules();
      const { FavStar: Star } = await import("@/components/desk/FxPick");
      const { unmount } = render(<Star sym="XAUUSD" />);
      await vi.waitFor(() => expect(localStorage.getItem("mc_fx_favourites_v1")).toBe('["XAUUSD"]'));
      await vi.waitFor(() => expect(sent).toEqual(theirs ? [] : [{ list: ["XAUUSD"] }]));
      unmount();
      vi.unstubAllGlobals();
    };
    await visit(["EURUSD"], ["XAUUSD"]);
    await visit(["XAUUSD"], null);
  });

  it("shows the last signals in dollars and pips for the chosen lots", async () => {
    const signal = { strat: "BOS", side: 1, status: "CLOSED", t_in: 1798000000, p_in: 1.1, stop: 1.09, target: 1.12, R: 1.9, pips: 190, usd: 1900 };
    open(<PairPerformance sym="EURUSD" tf="60m" strat="" onPick={() => undefined} />, {
      "desk/fx/pair": { sym: "EURUSD", digits: 5, from: 1790000000, strategies: [{ strat: "BOS", summary: { n: 40, win: 45, avgR: 0.1, totR: 4, pf: 1.2, dd: 3 }, usd: 4000, pips: 400, curve: [0, 4000] }], signals: [signal, { ...signal, t_in: 1, status: "OPEN", R: -0.4, pips: -40, usd: -400 }], rules: { target_r: 2, hold: 48 } },
    });
    expect(await screen.findAllByText("+$19.00")).toHaveLength(2); // 0.01 lots: the trade, and the sum of the closed ones
    expect(screen.getByText(/\+190\.0 pips/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Lots"), { target: { value: "0.1" } });
    expect(screen.getAllByText("+$190.00")).toHaveLength(2);
    expect(screen.getByText("+$400.00")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Lots"), { target: { value: "0" } });
    expect(screen.getByText("+$400.00")).toBeInTheDocument(); // not a size a broker takes: the last one stays
  });

  it("calls a sale's target a gain and its stop a loss", () => {
    const gold = { side: -1, status: "OPEN", t_in: 1, p_in: 3592.93, stop: 3664.01, target: 3450.77, R: 0.4 } as const;
    const words = tradeWords({ pip: 0.01, pip_usd: 1 }, 0.01);
    expect([words.level(gold, gold.target), words.level(gold, gold.stop)]).toEqual(["+14,216 pips", "−7,108 pips"]);
    expect(words.result({ ...gold, status: "CLOSED", R: -1 })).toBe("−$71.08");
    render(<TradeMoney t={gold} v={{ pip: 0.01, pip_usd: 1 }} digits={2} />);
    expect(screen.getByText("−7,108 pips, −1.98%, −$71.08")).toBeInTheDocument();
    expect(screen.getByText("+14,216 pips, +3.96%, +$142.16")).toBeInTheDocument();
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
  fireEvent.click(await screen.findByText("One strategy"));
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

it("asks for a playbook setup without a candle length, stop or target of its own", async () => {
  open(<ForexBacktest />, { "desk/strategies": { strategies: [{ id: null, name: "Unicorn", market: "fx", logic: "Gap in a breaker.", code: "", playbook: true }], fields: {}, ops: {}, stop_bars: [], notes: {} } });
  fireEvent.click(await screen.findByText("One strategy"));
  fireEvent.change(await screen.findByLabelText("Lots"), { target: { value: "0.5" } });
  expect(screen.queryByLabelText("Stop, pips")).toBeNull();
  fireEvent.click(screen.getByText("1H trend only"));
  fireEvent.click(screen.getByRole("button", { name: "Run backtest" }));
  await vi.waitFor(() => expect(calls.some((c) => c.url.includes("desk/backtest"))).toBe(true));
  expect(Object.fromEntries(new URL(calls.find((c) => c.url.includes("desk/backtest"))!.url).searchParams)).toEqual({ market: "fx", strat: "Unicorn", sym: "EURUSD", side: "both", lots: "0.5", checks: "trend" });
});

it("tests every strategy on each timeframe, the traded one first, with the reader's maximum loss and trailing stop", async () => {
  const row = (strat: string, usd: number, more = {}) => ({ strat, n: 10, won: 4, lost: 6, open: 0, usd, pips: usd, avgR: 0, pf: 1, dd: 5, worst: -2, ...more });
  open(<ForexBacktest />, {
    "desk/fx/pairs": [{ sym: "EURUSD", group: "Major" }, { sym: "XAUUSD", group: "Metal" }],
    "tf=15m": { sym: "EURUSD", tf: "15m", rows: [row("BOS", -12.5), row("FVG retest", 40, { n: 25, won: 15, lost: 10 })], from: 1735600000, to: 1798700000, problem: null },
    "tf=5m": { sym: "EURUSD", tf: "5m", rows: [row("BOS", 7), row("Unicorn", 1500)], from: 1735600000, to: 1798700000, problem: null },
    "desk/backtest/compare": { sym: "EURUSD", tf: "1d", rows: [row("BOS", 0, { n: 0, won: 0, lost: 0 })], from: 1735600000, to: 1798700000, problem: null },
    "desk/backtest/chart": null,
  });
  const loss = await screen.findByLabelText("Maximum loss per trade (stop loss)");
  expect(loss).toHaveValue(0);
  expect(screen.getByText("0: each strategy uses its own stop.")).toBeInTheDocument();
  expect(screen.queryByLabelText(/Target|Longest hold/)).toBeNull();
  const go = screen.getByRole("button", { name: "Test every strategy" });
  fireEvent.change(loss, { target: { value: "-1" } });
  expect(go).toBeDisabled();
  fireEvent.change(loss, { target: { value: "25" } });
  fireEvent.click(screen.getByRole("radio", { name: "$" }));
  fireEvent.click(go);
  const best = (await screen.findByRole("button", { name: "FVG retest" })).closest("tr")!;
  expect(within(best).getAllByRole("cell").slice(1, 4).map((c) => c.textContent)).toEqual(["25", "15 (60%)", "10"]);
  await vi.waitFor(() => expect(calls.filter((c) => c.url.includes("backtest/compare"))).toHaveLength(7));
  const asked = calls.filter((c) => c.url.includes("backtest/compare")).map((c) => Object.fromEntries(new URL(c.url).searchParams));
  expect(asked.map((a) => a.tf)).toEqual(["15m", "1d", "4h", "60m", "30m", "5m", "1m"]);
  expect(asked[0]).toEqual({ sym: "EURUSD", tf: "15m", sl: "25", unit: "usd", trail: "none", side: "both", lots: "0.01" });
  expect(screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("button")[0].textContent)).toEqual(["FVG retest", "BOS", "Unicorn"]);
  // A setup that only knows 5-minute candles opens there, though 15 minutes is chosen.
  fireEvent.click(screen.getByRole("button", { name: "Unicorn" }));
  await vi.waitFor(() => expect(calls.some((c) => c.url.includes("backtest/chart"))).toBe(true));
  const chart = Object.fromEntries(new URL(calls.find((c) => c.url.includes("backtest/chart"))!.url).searchParams);
  expect(chart).toMatchObject({ strat: "Unicorn", tf: "5m", view: "1d", sl: "25", unit: "usd" });
});

it("puts the trades of a strategy on daily candles, and shows one on its own candles when it is chosen", async () => {
  const trades = [{ side: 1, status: "CLOSED", t_in: 1790001000, t_out: 1790090000, p_in: 1.1, stop: 1.09, target: 1.12, p_out: 1.12, R: 2, usd: 20, pips: 200 }, { side: -1, status: "CLOSED", t_in: 1790100000, t_out: 1790101000, p_in: 1.1, stop: 1.11, target: 1.08, p_out: 1.11, R: -1, usd: -10, pips: -100 }];
  const answer = (view: string, times: number[]) => ({ sym: "EURUSD", tf: "5m", view, strat: "BOS", digits: 5, pip: 0.0001, from: 1735600000, to: 1790101000, row: { strat: "BOS", n: 2, won: 1, lost: 1, open: 0, usd: 10, pips: 100, avgR: null, pf: 2, dd: 10, worst: -10 }, trades, candles: times.map((t) => [t, 1.1, 1.12, 1.09, 1.1]) });
  open(<FxTradesDialog sym="EURUSD" tf="5m" strat="BOS" exits={{ lots: "0.01" }} onClose={() => undefined} />, { "view=1d": answer("1d", [1789992000, 1790078400]), "view=5m": answer("5m", [1790000700, 1790001000, 1790001300]), "desk/strategies": { strategies: [] } });
  await screen.findByTestId("chart");
  const last = () => vi.mocked(SmartChart).mock.lastCall![0];
  expect(last().trades!.trades.map((t) => [t.t_in, t.t_out])).toEqual([[1789992000, 1790078400], [1790078400, 1790078400]]);
  expect(last()).toMatchObject({ fit: true, goTo: null });
  fireEvent.click(screen.getByRole("button", { name: /Buy/ }));
  await vi.waitFor(() => expect(last().goTo).toMatchObject({ t_in: 1790001000 }));
  expect(last()).toMatchObject({ fit: false, data: { tf: "5m" } });
  expect(new URL(calls.at(-1)!.url).searchParams.get("at")).toBe("1790001000");
});

it("shows a playbook idea with its order, lots and news, and calls luck luck", async () => {
  const past = { n: 35, win: 37.1, avgR: 0.27, totR: 9.4, pf: 1.4, dd: 6 };
  const idea = { sym: "EURUSD", strat: "Unicorn", side: -1, status: "PENDING", at: 1798100000, order: "limit", entry: 1.1, stop: 1.101, tp1: 1.099, tp2: 1.097, rr: 3, pips: 10, strength: { word: "Medium", h1: -1, h4: 1, n: 35, avgR: 0.27 }, pip_usd: 10, ends: 1798107200, why: "gap in a breaker", half: false, R: null, digits: 5, past: null, news: { at: 1798103600000, title: "CPI m/m" } };
  open(<ForexPlaybook />, {
    "desk/playbook/table": { pairs: 30, from: 1788000000, rows: [{ strat: "Unicorn", logic: "Gap in a breaker.", summary: past, first: 5, second: 4.4, err: 0.3 }, { strat: "CRT Turtle Soup", logic: "Range.", summary: { ...past, avgR: -0.9 }, first: -9, second: -9, err: 0.2 }] },
    "desk/playbook": { busy: false, done: 0, of: 30, problem: "mt5-closed", checked: 30, last: 1798100000, ready: [idea], forming: [{ sym: "GBPUSD", strat: "Judas Swing", side: 1, at: 1798100000, ends: 1798107200, what: "Low swept, waiting for the shift" }], states: { EURUSD: "Downtrend" } },
  });
  const ideas = await screen.findByRole("region", { name: "Trade suggestions" });
  for (const text of ["1.10000", "1.10100", "1.09900", "1.09700"]) expect(within(ideas).getByText(text)).toBeInTheDocument();
  expect(within(ideas).getByText(/Stand aside: US news/)).toBeInTheDocument();
  expect(within(ideas).getByText("Medium")).toBeInTheDocument();
  expect(within(ideas).getByText("−$1.00 or +$3.00")).toBeInTheDocument();
  expect(screen.getByText(/MetaTrader 5 is closed/)).toBeInTheDocument();
  expect(screen.getByText(/waiting for the shift/)).toBeInTheDocument();
  expect(await screen.findByText("Could be luck")).toBeInTheDocument();
  expect(screen.getByText("Lost money")).toBeInTheDocument();
});

// jsdom has no canvas: what the page hands to the chart is what counts here.
vi.mock("@/components/swing/SmartChart", () => ({ SmartChart: vi.fn(() => <div data-testid="chart" />) }));

it("keeps the larger timeframe's levels while the candles change, and follows the running signal", async () => {
  const signal = { sym: "EURUSD", digits: 5, side: -1, status: "OPEN", concepts: ["Order block"], session: "London", at: 1798100000, t_in: 1798100000, p_in: 1.1, stop: 1.101, tp1: 1.099, target: 1.097, rr: 3, pips: 10, strength: { word: "Strong", h1: -1, h4: -1, n: 944, avgR: -0.31 }, pip_usd: 10, half: false, R: 0.4 };
  const read = { price: 1.0996, bias: -1, range: { lo: 1.09, hi: 1.11 }, liquidity: { levels: [{ label: "4H low", price: 1.09 }] }, chart: { obs: [{ dir: -1, lo: 1.1, hi: 1.1008, time: 1798000000, dist_pct: 0.03 }], fvgs: [], events: [] } };
  const row = (sym: string, more: object) => ({ sym, group: "Major", digits: 5, price: 1.0996, bias: -1, event: null, zone: null, wait: null, signal: null, ...more });
  const record = { name: "All signals", summary: { n: 400, win: 19, avgR: -0.2, totR: -80, pf: 0.7, dd: 98 }, first: -50, second: -30, err: 0.05 };
  const candles = [{ time: 1798099000, open: 1.1, high: 1.1, low: 1.1, close: 1.1, volume: 1 }];
  open(<ForexIct />, {
    "desk/fx/htf/plot": { sym: "EURUSD", tf: "4h", last: 1798101000, h1: 1, h4: -1, read, trades: [signal] },
    "desk/fx/pair": { sym: "EURUSD", digits: 5, from: 1790000000, strategies: [{ strat: "BOS", summary: { n: 40, win: 45, avgR: 0.1, totR: 4, pf: 1.2, dd: 3 }, usd: 4000, pips: 400, curve: [0, 4000] }], signals: [], rules: { target_r: 2, hold: 48 } },
    "desk/fx/trades": { sym: "EURUSD", strat: "BOS", trades: [], summary: {}, cash: null, from: 0 },
    "desk/fx/htf": { tf: "4h", confirm: 15, busy: false, done: 0, of: 30, problem: null, last: 1798101000, from: 1756000000, rows: [row("AUDCAD", {}), row("GBPUSD", { wait: { kind: "Fair value gap", at: 1798100000, ends: 1798128000 } }), row("EURUSD", { signal })], signals: [signal], record: [record] },
    "desk/fx/chart": { sym: "EURUSD", tf: "15m", digits: 5, pip: 0.0001, pip_usd: 10, ltp: 1.1, prev: 1.1, candles, read: { chart: { obs: ["the chart's own"] } }, meta: { asOf: 1798101000, reason: null } },
    "desk/fx/live": { reason: null, at: Math.floor(Date.now() / 1000), bid: 1.0987, ask: 1.0988, candles },
  });
  expect(await screen.findByText(/Price is at the first exit/)).toBeInTheDocument(); // a sale is closed at the buyer's price
  expect(screen.getByText("+1.20R")).toBeInTheDocument();
  expect(screen.getByText(/Strong: 1H down, 4H down at the signal/)).toBeInTheDocument();
  expect(screen.getByText("+30.0 pips, +0.27%, +$3.00")).toBeInTheDocument();
  expect(screen.getByText("1H up, 4H down")).toBeInTheDocument();
  const pairs = screen.getByRole("region", { name: "Pairs" });
  expect(within(pairs).getAllByRole("button", { name: /^[A-Z]{6}$/ }).map((x) => x.textContent)).toEqual(["EURUSD", "GBPUSD", "AUDCAD"]);
  expect(screen.getByText("Lost money")).toBeInTheDocument();
  const drawn = () => vi.mocked(SmartChart).mock.lastCall![0];
  expect(drawn().trades?.trades).toEqual([signal]);
  const bos = await screen.findByRole("button", { name: /^BOS ?45%/ });
  fireEvent.click(bos);
  await vi.waitFor(() => expect(drawn().trades?.trades).toEqual([]));
  fireEvent.click(screen.getByRole("button", { name: /BOS trades/ }));
  expect(drawn().trades?.trades).toEqual([signal]);
  const before = drawn();
  expect(before.data.read).toEqual(read);
  expect(before.plot).toEqual({ label: "4H", bias: -1, range: read.range, fit: true, digits: 5 });
  expect(screen.getByText(/4H trend is down\. Price is in the lower half \(discount\) of its swing from 1\.09000 to 1\.11000\. Sells fit in the upper half, best from 1\.10240 to 1\.10580/)).toBeInTheDocument();
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Candles on the chart" })).getByText("5m"));
  await vi.waitFor(() => expect(calls.some((c) => c.url.includes("fx/chart") && c.url.includes("tf=5m"))).toBe(true));
  await vi.waitFor(() => expect(drawn().data).not.toBe(before.data));
  expect(drawn().data.read).toBe(before.data.read); // the very same levels
  expect(drawn().plot).toBe(before.plot);
  expect(calls.filter((c) => c.url.includes("fx/htf/plot")).every((c) => c.url.includes("tf=4h"))).toBe(true);
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "Larger timeframe" })).getByText("1H"));
  await vi.waitFor(() => expect(calls.some((c) => c.url.includes("fx/htf/plot") && c.url.includes("tf=60m"))).toBe(true));
});

it("shows the pairs' volume, spread and structure, and filters by currency", async () => {
  const row = (sym: string, pct: number, rank: number) => ({
    sym, name: sym, sector: `${sym.slice(0, 3)}/${sym.slice(3)}`, groups: [sym.slice(0, 3), sym.slice(3)], digits: 5, ltp: 1.07082, pct, from_open: pct, disp: pct, path: [[0, 0], [15, pct]], bars: [[1, 1, 1, 1]], liq: ["PDH"],
    read: { struct: { type: "BOS", dir: "bull", time: "17:30" }, ob: null, fvg: null, liq: { swept: [] }, ev: [] }, trail: null, rank, side: pct > 0 ? "bull" : "bear", flow: { bars: [[15, 2500, 1]], total: 2500, net: 2500, rel: 1.8 }, more: { rsi: 61, vol: 7.2, pos20: 88, spread_pips: 1.1 },
  });
  open(<ForexSmartMoney />, {
    "desk/fx/stage": { begin: 1798063200, minute: 15, late: ["USDTRY"], indices: {}, stocks: [row("EURUSD", 0.4, 1), row("AUDCAD", -0.2, 1)], sectors: [{ name: "EUR", pct: 0.4, up: 1, down: 0, n: 1 }], bull: ["EURUSD"], bear: ["AUDCAD"], meta: { source: "MetaTrader 5", asOf: 1798100000, state: "delayed", stale: false, reason: null } },
  });
  const table = await screen.findByRole("region", { name: "All pairs" });
  expect(within(table).getAllByText("1.8×")).toHaveLength(2);
  expect(within(table).getAllByText("+2.5k ticks")).toHaveLength(2);
  expect(screen.getByText(/The day that began 24 Dec 2026 at 03:30 IST, up to 03:45/)).toHaveTextContent("Without candles for this day: USDTRY.");
  fireEvent.change(screen.getByLabelText("Filter by pair or currency"), { target: { value: "cad" } });
  expect(within(table).queryByText("EURUSD")).toBeNull();
  expect(within(table).getByText("AUDCAD")).toBeInTheDocument();
});

it("lists supports and resistances, marks the entry zone and shows the running entry", () => {
  const zone = { lo: 1.09, hi: 1.091, side: 1, pips: 12, from: ["4H order block", "1H low"], fib: [61.8, 70.5], entry: true } as const;
  const k = { trend: 1, band: [1.0895, 1.0912], zones: [{ ...zone, lo: 1.099, hi: 1.099, side: -1, from: ["1H high"], fib: [], entry: false }, { ...zone, lo: 1.095, hi: 1.096, side: -1, entry: false }, zone], trade: null } as unknown as KeyLevels;
  const show = (levels: KeyLevels) => <KeyLevelsTable sym="EURUSD" k={levels} v={{ pip: 0.0001, pip_usd: 10 }} digits={5} />;
  const { rerender } = render(show(k));
  expect(named(k).map((z) => z.name)).toEqual(["R2", "R1", "S1"]);
  expect(screen.getByRole("status")).toHaveTextContent("wait for price between 1.08950 and 1.09120 (Fib 61.8 to 79%), where S1 is. Then a 15-minute hammer");
  expect(screen.getByRole("row", { name: /S1 Support Entry zone 1\.09000–1\.09100/ })).toHaveTextContent("4H order block, 1H low61.8%, 70.5%");
  rerender(show({ ...k, trade: { side: 1, status: "SIGNAL", at: 1798100000, t_in: 1798100000, p_in: 1.0915, stop: 1.0895, tp1: 1.0935, target: 1.0965, why: "Hammer at 4H order block" } }));
  expect(screen.getByRole("status")).toHaveTextContent(/Enter now: buy 1\.09150.*Hammer at 4H order block.*\+50\.0 pips/);
});
