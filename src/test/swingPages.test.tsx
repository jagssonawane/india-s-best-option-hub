import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import { TooltipProvider } from "@/components/ui/tooltip";
import SwingIndexTrades from "@/pages/SwingIndexTrades";
import ChartPatterns from "@/pages/ChartPatterns";
import SwingLab from "@/pages/SwingLab";

const strategy = { exit_name: "3R or 40 days", n: 2707, win: 52.1, days: 30.7, net: 3.76, excess: 0.59, OOS_exc: 0.62, years: { "2024": 1.7 } };
const trade = { sym: "NIFTY", side: 1, t_in: 1798000000, p_in: 100, stop: 90, target: 130, t_out: 1798003600, p_out: 130, status: "CLOSED", reason: "target", R: 2.9 };

const metrics = { "CAGR%": 33.2, "maxDD%": -18.8, Sharpe: 1.72, "years%": { "2024": 24.8 } };
const lab = {
  built: "2026-12-03T22:23",
  cost_pct: 0.341,
  stocks: 465,
  trades: 620000,
  strategies: { "VCP tightening break": strategy },
  removed: ["Golden cross"],
  profile: { Sector: [{ k: "Realty", n: 66, avg: 6.95, win: 66.7 }] },
  best_stocks: [],
  candidate: { strat: "VCP tightening break", label: "VCP", rules: ["Longs only"], metrics, nifty: metrics, ew: metrics, curve: [], curve_ew: [], curve_nifty: [], regime: [], skipped: { n: 0, avg: null }, trades: 10, win: 52 },
  robust: [],
  live: null,
  list: ["VCP tightening break", "Golden cross"],
  exits: {},
  meta: { source: "yahoo", asOf: null, state: "eod", stale: false },
};

function open(page: JSX.Element, answers: Record<string, unknown>, at = "/") {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL) => {
      const hit = Object.entries(answers).find(([route]) => String(url).includes(`/api/swing/${route}`));
      const body = hit ? { data: hit[1], meta: { source: "yahoo", asOf: Date.now(), stale: false } } : { data: null, meta: { source: "cache", asOf: Date.now(), stale: true, reason: "swing-engine-off" } };
      return new Response(JSON.stringify(body), { status: hit ? 200 : 503, headers: { "content-type": "application/json" } });
    }),
  );
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TooltipProvider>
        <MemoryRouter initialEntries={[at]}>{page}</MemoryRouter>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("swing pages", () => {
  beforeAll(installResizeObserver);
  afterEach(() => vi.unstubAllGlobals());

  it("opens the lab at the tab in the address, and a strategy's trades over it", async () => {
    open(<SwingLab />, { "lab/swing": lab }, "/swing-lab#leaderboard");
    expect(await screen.findByRole("tab", { name: "Leaderboard" })).toHaveAttribute("aria-selected", "true");
    for (const name of ["The system's record", "Stocks in radar", "Breakouts", "Monthly momentum", "What it works in"]) expect(screen.getByRole("tab", { name })).toBeInTheDocument();
    const row = (await screen.findByRole("link", { name: "VCP tightening break" })).closest("tr") as HTMLElement;
    for (const text of ["2,707", "52.1%", "+3.76%", "+0.59%", "+0.62%", "+1.70%"]) expect(within(row).getByText(text)).toBeInTheDocument();
    expect(within(row).getByText("★")).toBeInTheDocument();
    fireEvent.click(within(row).getByRole("link"));
    const popup = await screen.findByRole("dialog", { name: "RELIANCE" });
    expect(await within(popup).findByRole("combobox", { name: "Strategy whose trades are drawn" })).toHaveValue("VCP tightening break");
    fireEvent.click(within(popup).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { name: /Swing leaderboard/ })).toBeInTheDocument();
  });

  it("lists stocks near a breakout for the chosen candle length, and the momentum list", async () => {
    const row = { sym: "BHEL", sector: "Capital Goods", close: 454, turnover_cr: 390, pattern: { name: "Hammer", side: 1 }, state: "near", top: 464, dist_pct: 2.2, age: 11, ago: null, atr: 0.4, vol: null };
    const signs = {
      time: 1798000000, day: "2026-12-29", checked: 497, look: {}, mkt_up: true, meta: lab.meta,
      tf: { "1d": [], "1w": [row], "1M": [{ ...row, sym: "SUNPHARMA", state: "above", dist_pct: -5.6 }] },
      momentum: { ranked: "2026-11-30", cash: false, stocks: [{ sym: "HFCL", rise: 229.1, since: -2.75, new: true }], sell: ["TCS"] },
    };
    open(<SwingLab />, { "lab/swing": lab, "lab/signs": signs }, "/swing-lab#breakouts");
    const table = async () => within(await screen.findByRole("region", { name: "Stocks near a breakout" }));
    expect((await table()).getByRole("row", { name: /BHEL.*About to.*2.2% to go.*11 weeks.*Hammer/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "1 month" }));
    expect((await table()).getByRole("row", { name: /SUNPHARMA.*Above, not closed.*5.6% above/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "1 day" }));
    expect(screen.getByText("No stock is near this high now.")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Monthly momentum" }), { button: 0 });
    expect(await screen.findByText("Left the list this month: TCS.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "HFCL" }).closest("li")).toHaveTextContent(/1HFCL.*New.*\+229%.*−2.8% since/);
  });

  it("shows each radar list with its own columns, and says when the filter forbids buying", async () => {
    const held = { side: 1, t_in: 1798000000, p_in: 100, stop: 90, target: 130, status: "OPEN" };
    const live = {
      time: 1798000000, nifty: 24000, nifty_200: 25000, mkt_up: false,
      forming: [{ sym: "LTTS", close: 98, trigger: 100, dist_pct: 2.04, stop: 92, target: 124, risk_pct: 8, rs63: 31 }],
      signals: [{ ...held, sym: "ABB", status: "SIGNAL", now: 101 }], open: [{ ...held, sym: "TCS", now: 110 }, { ...held, sym: "INFY", now: 89 }], recent: [{ ...held, sym: "WIPRO", status: "CLOSED", t_out: 1798100000, p_out: 130, pct: 29.7, R: 2.97 }],
    };
    open(<SwingLab />, { "lab/swing": { ...lab, live } }, "/swing-lab#radar");
    expect(await screen.findByRole("row", { name: /LTTS.*Ready.*98.00.*100.00.*2.04% to go.*92.00.*124.00.*3× the risk.*8.00%/ })).toBeInTheDocument();
    expect(screen.getByText(/buys none of them today/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Open trades 2" }));
    expect(screen.getByRole("row", { name: /TCS.*Open.*\+10.0%/ })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /INFY.*At stop.*−11.0%/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Just closed 1" }));
    expect(screen.getByRole("row", { name: /WIPRO.*130.00.*\+29.70%.*2.97R/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Triggered 1" }));
    expect(screen.getByRole("row", { name: /ABB/ })).toBeInTheDocument();
  });

  it("lists chart patterns by candle length, pattern and state, and waits for the evening", async () => {
    const row = { sym: "BHEL", sector: "Capital Goods", close: 454, kind: "cup", name: "Cup and handle", side: 1, state: "near", ago: null, line: 464, dist_pct: 2.2, atr: 0.4, stop: 430, target: 530, touches: 2, candles: 80, vol: null, points: [], edge: [] };
    const line = { ...row, sym: "TCS", kind: "line", name: "Trend line breakdown", side: -1, state: "broke", ago: 1, dist_pct: -1.5, touches: 4, signal: 460, signal_day: "2026-12-29", signal_days: 1 };
    const { unmount } = open(<ChartPatterns />, { "lab/shapes": { day: "2026-12-30", checked: 499, meta: lab.meta, tf: { "1d": [line, row], "1w": [], "1M": [] }, candles: { "1d": [{ ...row, sym: "INFY", kind: "candle", name: "Bullish harami", state: "forming", ago: 0, target: null }], "1w": [], "1M": [] } } });
    const table = within(await screen.findByRole("region", { name: "Stocks with a chart pattern" }));
    expect(table.getByRole("link", { name: "BHEL" })).toHaveAttribute("href", expect.stringContaining("shape=1d%3Acup%3A1"));
    expect(table.getByRole("row", { name: /TCS.*4 touches.*Broke.*460.00.*1 day ago.*−1.30%.*−6.00.*Signal 460.00/ })).toBeInTheDocument();
    expect(within(table.getByRole("row", { name: /BHEL/ })).getAllByText("-")).toHaveLength(3);
    fireEvent.click(screen.getByRole("radio", { name: "Bearish" }));
    expect(screen.queryByRole("link", { name: "BHEL" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Cup and handle/ })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Bullish" }));
    expect(screen.queryByRole("link", { name: "TCS" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Both" }));
    expect(table.getByRole("link", { name: "TCS" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Cup and handle/ }));
    expect(screen.queryByRole("link", { name: "TCS" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Candlesticks" }));
    expect(screen.getByRole("row", { name: /INFY.*Bullish harami.*Waiting.*last day/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Bullish harami/ }));
    expect(screen.getByText(/seen 10,187 times/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "1 week" }));
    expect(screen.getByText("No stock shows this now.")).toBeInTheDocument();
    unmount();
    open(<ChartPatterns />, { "lab/shapes": { day: null, meta: lab.meta } });
    expect(await screen.findByText(/first scan runs this evening after 18:00/)).toBeInTheDocument();
  });

  it("counts only closed paper trades", async () => {
    open(<SwingIndexTrades />, { "lab/journal": { updated: 1, trades: [trade, { ...trade, t_in: 1798000300, status: "OPEN", R: -0.1, reason: undefined }] } });
    expect(await screen.findByText("1 not closed")).toBeInTheDocument();
    expect(screen.getAllByText("+2.90R")).toHaveLength(3); // total, average and the trade itself
    expect(screen.queryByText("−0.10R")).toBeNull();
  });

  it("says how to start the engine when it is off", async () => {
    open(<SwingLab />, {});
    expect(await screen.findByText(/npm run swing/)).toBeInTheDocument();
  });
});
