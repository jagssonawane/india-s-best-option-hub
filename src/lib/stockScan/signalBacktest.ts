/** What the NK F&O Screener's signals earned with another amount, stop, target or exit time. Pure. */
import { money, sessionBars, type IntradayRow, type IntradayScanner, type ScanCandle, type SignalFacts } from "../../../server/engine/shared/intradayScan.mjs";

export interface Circumstance {
  id: string;
  label: string;
  test: (f: SignalFacts, r: IntradayRow) => boolean;
  /** Every signal from 3 January 2022 to 24 December 2026 with the screener's own exits, ₹10,000 each; see docs/SCORING.md. */
  since2022: { won: number; avg: number };
}
/** Fixed limits, not fitted to the chosen days: a limit fitted to them would always look good. */
export const CIRCUMSTANCES: Record<IntradayScanner, Circumstance[]> = {
  r1r3: [
    { id: "used", label: "Had already moved over 125% of its usual daily range", test: (f) => (f.used ?? 0) > 125, since2022: { won: 47, avg: -15 } },
    { id: "wide", label: "Stop more than 3% away", test: (f) => (f.risk ?? 0) > 3, since2022: { won: 50, avg: -17 } },
    { id: "tight", label: "Stop less than 0.75% away", test: (f) => f.risk !== null && f.risk < 0.75, since2022: { won: 34, avg: -8 } },
    { id: "late", label: "Signal after 09:45", test: (_f, r) => (r.signalAt as number) > 585, since2022: { won: 37, avg: -10 } },
    { id: "market", label: "NIFTY was down on the day", test: (f) => (f.market ?? 0) < 0, since2022: { won: 49, avg: -11 } },
    { id: "atR3", label: "Already at or above R3", test: (f) => f.goal <= 0, since2022: { won: 32, avg: -11 } },
    { id: "checks", label: "Sector, trend or room check failed", test: (_f, r) => Object.values(r.checks ?? {}).some((c) => c[0] === false), since2022: { won: 49, avg: -9 } },
  ],
  fire: [
    { id: "used", label: "Had already moved over 125% of its usual daily range", test: (f) => (f.used ?? 0) > 125, since2022: { won: 38, avg: -15 } },
    { id: "far", label: "S2 more than 1.3% away", test: (f) => f.goal > 1.3, since2022: { won: 40, avg: -13 } },
    { id: "gap", label: "Opened less than 0.4% up", test: (f) => f.gap < 0.4, since2022: { won: 40, avg: -13 } },
    { id: "late", label: "Signal after 13:30", test: (_f, r) => (r.signalAt as number) > 810, since2022: { won: 36, avg: -9 } },
    { id: "market", label: "NIFTY was up more than 0.4%", test: (f) => (f.market ?? 0) > 0.4, since2022: { won: 41, avg: -6 } },
  ],
};
/** All signals of the same five years, for comparison. */
export const SINCE_2022: Record<IntradayScanner, { n: number; won: number; avg: number }> = { r1r3: { n: 5891, won: 48, avg: -8 }, fire: { n: 2790, won: 42, avg: -6 } };
/** The circumstances of a signal; none for one saved by an older version. */
export const circumstancesOf = (r: IntradayRow): string[] => (r.facts ? CIRCUMSTANCES[r.scanner].filter((c) => c.test(r.facts as SignalFacts, r)).map((c) => c.id) : []);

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
  /** Signals under one of these circumstances are not taken. */
  skip?: readonly string[];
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
  against: string[];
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
    const against = circumstancesOf(r);
    if (p.skip?.some((id) => against.includes(id))) continue;
    const n = taken.get(r.day) ?? 0;
    if (p.perDay !== null && n >= p.perDay) continue;
    taken.set(r.day, n + 1);
    const entry = r.entry as number;
    // A row that still says "signal" has not ended.
    const out = p.exits === "rules" ? (r.status === "signal" ? null : { exit: r.exit ?? r.last, why: "rules" as const }) : ownExit(r, candlesOf(r.day, r.symbol) ?? [], p);
    const m = out && money(r.side, entry, p.exits === "rules" && r.partial !== null ? [[r.partial, 0.5], [out.exit, 0.5]] : [[out.exit, 1]], p.capital);
    if (!out || !m || m.net === null) left++;
    else trades.push({ day: r.day, symbol: r.symbol, side: r.side, signalAt: r.signalAt as number, entry, ...out, net: m.net, against });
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

export interface CircumstanceResult {
  circumstance: Circumstance;
  with: { n: number; won: number; avg: number };
  /** The same for all other trades. */
  without: { n: number; won: number; avg: number };
  /** "worse": under it the trades earned less than the others in both halves of the period, with enough of them to say so. */
  verdict: "worse" | "few" | "unclear";
}
const ENOUGH = 20;

/** What the losing trades had in common: each circumstance against the trades without it. */
export function studyCircumstances(trades: readonly SignalTrade[], scanner: IntradayScanner): CircumstanceResult[] {
  const sum = (ts: readonly SignalTrade[]) => ({ n: ts.length, won: ts.filter((t) => t.net > 0).length, avg: ts.length ? ts.reduce((a, t) => a + t.net, 0) / ts.length : 0 });
  const days = [...new Set(trades.map((t) => t.day))].sort();
  const middle = days[Math.floor(days.length / 2)] ?? "";
  return CIRCUMSTANCES[scanner].map((circumstance) => {
    const under = (t: SignalTrade) => t.against.includes(circumstance.id);
    const all = { with: sum(trades.filter(under)), without: sum(trades.filter((t) => !under(t))) };
    const worse = [true, false].every((first) => {
      const half = trades.filter((t) => t.day < middle === first);
      const [a, b] = [half.filter(under), half.filter((t) => !under(t))];
      return a.length > 0 && b.length > 0 && sum(a).avg < sum(b).avg;
    });
    return { circumstance, ...all, verdict: all.with.n < ENOUGH || all.without.n < ENOUGH ? "few" : worse ? "worse" : "unclear" };
  });
}
