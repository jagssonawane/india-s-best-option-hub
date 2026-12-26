/** What the NK F&O Screener's signals earned with another amount, stop, target or exit time. Pure. */
import { money, sessionBars, type IntradayRow, type ScanCandle } from "../../../server/engine/shared/intradayScan.mjs";

export interface SignalPlan {
  /** Rupees per signal. */
  capital: number;
  /** "rules": the screener's own stop, target and trailing. "own": the figures below. */
  exits: "rules" | "own";
  /** Percent from the entry; null for none. */
  stop: number | null;
  target: number | null;
  /** Minutes since IST midnight at which an open trade is closed. */
  exitAt: number;
  /** First signals of the day only; null for all. */
  perDay: number | null;
}
export interface SignalTrade {
  day: string;
  symbol: string;
  side: "BUY" | "SELL";
  signalAt: number;
  entry: number;
  exit: number;
  why: "stop" | "target" | "time" | "rules";
  net: number;
}
export interface SignalResult {
  trades: SignalTrade[];
  /** Signals without a result: the day is not over, the candles are missing, or a share costs more than the amount. */
  left: number;
  net: number;
  won: number;
  pf: number | null;
  /** Deepest fall of the running total, rupees. */
  fall: number;
  /** Running total after each day. */
  curve: { day: string; value: number }[];
  /** Net of the first half of the days and of the second. */
  halves: [number, number];
}

/** The stop first when one candle holds both; a candle that opens past the stop fills at its open. */
function ownExit(r: IntradayRow, candles: readonly ScanCandle[], p: SignalPlan): Pick<SignalTrade, "exit" | "why"> | null {
  const up = r.side === "BUY" ? 1 : -1;
  const entry = r.entry as number;
  const stop = p.stop === null ? null : entry * (1 - (up * p.stop) / 100);
  const goal = p.target === null ? null : entry * (1 + (up * p.target) / 100);
  let last: { close: number; end: number } | null = null;
  for (const b of sessionBars(candles, r.day)) {
    if (b.start < (r.signalAt as number)) continue;
    if (b.start >= p.exitAt) return { exit: b.open, why: "time" };
    const [worst, best] = up > 0 ? [b.low, b.high] : [b.high, b.low];
    if (stop !== null && (worst - stop) * up <= 0) return { exit: up > 0 ? Math.min(stop, b.open) : Math.max(stop, b.open), why: "stop" };
    if (goal !== null && (best - goal) * up >= 0) return { exit: goal, why: "target" };
    last = b;
  }
  // Candles that end long before the exit time say nothing about it: the day is still running, or a part is missing.
  return last === null || last.end < Math.min(p.exitAt, 900) ? null : { exit: last.close, why: "time" };
}

export function backtestSignals(rows: readonly IntradayRow[], candlesOf: (day: string, symbol: string) => readonly ScanCandle[] | undefined, p: SignalPlan): SignalResult {
  const sorted = rows.filter((r) => r.entry !== null && r.signalAt !== null).sort((a, b) => a.day.localeCompare(b.day) || (a.signalAt as number) - (b.signalAt as number) || a.symbol.localeCompare(b.symbol));
  const taken = new Map<string, number>();
  const days = [...new Set(sorted.map((r) => r.day))];
  const trades: SignalTrade[] = [];
  let left = 0;
  for (const r of sorted) {
    const n = taken.get(r.day) ?? 0;
    if (p.perDay !== null && n >= p.perDay) continue;
    taken.set(r.day, n + 1);
    const entry = r.entry as number;
    // A row that still says "signal" has not ended.
    const out = p.exits === "rules" ? (r.status === "signal" ? null : { exit: r.exit ?? r.last, why: "rules" as const }) : ownExit(r, candlesOf(r.day, r.symbol) ?? [], p);
    const m = out && money(r.side, entry, p.exits === "rules" && r.partial !== null ? [[r.partial, 0.5], [out.exit, 0.5]] : [[out.exit, 1]], p.capital);
    if (!out || !m || m.net === null) left++;
    else trades.push({ day: r.day, symbol: r.symbol, side: r.side, signalAt: r.signalAt as number, entry, ...out, net: m.net });
  }
  let sum = 0;
  let peak = 0;
  let fall = 0;
  const byDay = new Map<string, number>();
  for (const t of trades) {
    sum += t.net;
    peak = Math.max(peak, sum);
    fall = Math.max(fall, peak - sum);
    byDay.set(t.day, sum);
  }
  const lost = -trades.reduce((a, t) => a + Math.min(0, t.net), 0);
  const middle = days[Math.floor(days.length / 2)] ?? "";
  const first = trades.reduce((a, t) => a + (t.day < middle ? t.net : 0), 0);
  return {
    trades,
    left,
    net: sum,
    won: trades.filter((t) => t.net > 0).length,
    pf: lost > 0 ? trades.reduce((a, t) => a + Math.max(0, t.net), 0) / lost : null,
    fall,
    curve: [...byDay].map(([day, value]) => ({ day, value })),
    halves: [first, sum - first],
  };
}
