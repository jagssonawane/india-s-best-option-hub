/**
 * Backtest of any daily scanner. For every past day each stock's snapshot is rebuilt from the candles
 * up to that day only, and a match is a signal. Entered at the next open (or that close), held for a
 * number of sessions, closed at that close. Returns are in % before charges. `marketAvg` is the same
 * entry and hold on every stock on every day, so `edge` is what the scanner did better than that.
 */
import { barDay, type Bar } from "./indicators";
import { matches, type StockScanner } from "./scanners";
import { snapshot } from "./snapshot";

export const HOLDS = [1, 2, 3, 5, 10, 20] as const;
const WARM_UP = 60;

export interface ScanBacktestParams {
  from: string;
  to: string;
  hold: number;
  side: "long" | "short";
  entry: "next_open" | "close";
}

export interface ScanTrade {
  symbol: string;
  signalDay: string;
  exitDay: string;
  entry: number;
  exit: number;
  ret: number;
}

export interface ScanBacktestResult {
  trades: ScanTrade[];
  winRate: number | null;
  avg: number | null;
  median: number | null;
  profitFactor: number | null;
  marketAvg: number | null;
  edge: number | null;
  /** Signals too recent to have closed their hold. */
  stillOpen: number;
  curve: Array<{ day: string; value: number }>;
}

const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** `onProgress` is awaited between stocks so the page stays responsive. */
export async function runScanBacktest(
  scanner: StockScanner,
  series: ReadonlyMap<string, readonly Bar[]>,
  p: ScanBacktestParams,
  onProgress?: (done: number, total: number) => Promise<void> | void,
): Promise<ScanBacktestResult> {
  const trades: ScanTrade[] = [];
  const market: number[] = [];
  let stillOpen = 0;
  let done = 0;
  for (const [symbol, bars] of series) {
    let busyUntil = 0;
    for (let i = WARM_UP; i < bars.length; i++) {
      const day = barDay(bars[i]);
      if (day < p.from || day > p.to) continue;
      const first = p.entry === "next_open" ? i + 1 : i;
      const last = i + p.hold;
      // The full history, not a window: "record high" means the same here as on the scanner page.
      const isSignal = () => {
        if (i < busyUntil) return false;
        const s = snapshot(symbol, bars.slice(0, i + 1));
        return s !== null && matches(scanner, s);
      };
      if (last >= bars.length) {
        if (isSignal()) stillOpen += 1;
        continue;
      }
      const entry = p.entry === "next_open" ? bars[first].open : bars[i].close;
      const exit = bars[last].close;
      if (!(entry > 0)) continue;
      const ret = (p.side === "long" ? exit / entry - 1 : 1 - exit / entry) * 100;
      market.push(ret);
      if (!isSignal()) continue;
      busyUntil = last;
      trades.push({ symbol, signalDay: day, exitDay: barDay(bars[last]), entry, exit, ret });
    }
    done += 1;
    if (onProgress) await onProgress(done, series.size);
  }
  trades.sort((a, b) => a.exitDay.localeCompare(b.exitDay) || a.symbol.localeCompare(b.symbol));
  const rets = trades.map((t) => t.ret);
  const sorted = [...rets].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  const won = rets.filter((r) => r > 0).reduce((a, b) => a + b, 0);
  const lost = -rets.filter((r) => r < 0).reduce((a, b) => a + b, 0);
  const avg = mean(rets);
  const marketAvg = mean(market);
  const curve: ScanBacktestResult["curve"] = [];
  let total = 0;
  for (const t of trades) {
    total += t.ret;
    if (curve[curve.length - 1]?.day === t.exitDay) curve[curve.length - 1].value = total;
    else curve.push({ day: t.exitDay, value: total });
  }
  return {
    trades,
    winRate: rets.length ? (rets.filter((r) => r > 0).length / rets.length) * 100 : null,
    avg,
    median: rets.length ? (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) : null,
    profitFactor: won > 0 && lost > 0 ? won / lost : null,
    marketAvg,
    edge: avg === null || marketAvg === null ? null : avg - marketAvg,
    stillOpen,
    curve,
  };
}
