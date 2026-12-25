/** The stock journal: one entry per trade, from the first purchase until the last share is sold, with the user's own notes. */
import { summarise, weekdayOf, type Summary } from "@/lib/journal/analytics";
import type { InfoMap, Ledger } from "./ledger";
import { loadSaved } from "./store";

export const STOCK_JOURNAL_KEY = "mc_stock_journal_v1";
export const DEFAULT_RULES = ["The setup is one of my own", "The stop was set before buying", "The loss at the stop is 2% of my money or less", "The target is at least twice the risk", "No results or big news in the next days"];
export const TIMEFRAMES = ["Swing", "Positional", "Long term", "Intraday"] as const;
export const EMOTIONS = ["Calm", "Confident", "Unsure", "Fear of missing out", "Revenge", "Greedy", "Bored"] as const;

export interface Entry {
  setup?: string;
  timeframe?: string;
  emotion?: string;
  /** 1 to 5. */
  confidence?: number;
  /** On the price scale of the purchase. */
  stop?: number;
  target?: number;
  /** The rules that were kept, by their text. */
  kept?: string[];
  mistakes?: string[];
  note?: string;
  review?: string;
}
export interface StockJournal {
  version: 1;
  rules: string[];
  entries: Record<string, Entry>;
}

const str = (v: unknown, max = 200) => (typeof v === "string" && v.trim() ? v.slice(0, max) : undefined);
const pos = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)) : undefined);

export function parseStockJournal(raw: string | null): StockJournal | null {
  try {
    const o = JSON.parse(raw ?? "") as Partial<StockJournal>;
    if (o?.version !== 1 || typeof o.entries !== "object" || !o.entries) return null;
    const entries = Object.fromEntries(Object.entries(o.entries).filter(([, e]) => e && typeof e === "object").map(([id, e]) => [id, {
      setup: str(e.setup), timeframe: str(e.timeframe), emotion: str(e.emotion), confidence: pos(e.confidence), stop: pos(e.stop), target: pos(e.target),
      kept: texts(e.kept), mistakes: texts(e.mistakes), note: str(e.note, 5000), review: str(e.review, 5000),
    }]));
    return { version: 1, rules: texts(o.rules) ?? DEFAULT_RULES, entries };
  } catch {
    return null;
  }
}
export const loadStockJournal = (): StockJournal => loadSaved(STOCK_JOURNAL_KEY, parseStockJournal) ?? { version: 1, rules: DEFAULT_RULES, entries: {} };
export function saveStockJournal(j: StockJournal): boolean {
  try {
    localStorage.setItem(STOCK_JOURNAL_KEY, JSON.stringify(j));
    return true;
  } catch {
    return false;
  }
}

export interface StockTrade {
  /** shortcut: the id is the first purchase, so notes are lost from view when an earlier purchase of the same trade is imported later. */
  id: string;
  symbol: string;
  portfolio: string;
  entryDate: string;
  /** Null while shares are left. */
  exitDate: string | null;
  dateUnknown: boolean;
  bought: number;
  open: number;
  buyPrice: number;
  sellPrice: number | null;
  gross: number;
  charges: number;
  net: number;
  /** Profit of the shares that are left, at today's price. */
  openGain: number | null;
  days: number;
  /** Result in units of the risk that was planned; null without a stop below the purchase. */
  r: number | null;
}

export function stockTrades(ledger: Ledger, info: InfoMap, entries: Record<string, Entry>, today: string): StockTrade[] {
  const by = new Map<string, { symbol: string; portfolio: string; entry: string; exit: string; unknown: boolean; bought: number; cost: number; sold: number; proceeds: number; gross: number; charges: number; net: number; open: number; openGain: number | null }>();
  const at = (x: { trade: string; symbol: string; portfolio: string }, date: string) => {
    const t = by.get(x.trade) ?? by.set(x.trade, { symbol: x.symbol, portfolio: x.portfolio, entry: date, exit: "", unknown: false, bought: 0, cost: 0, sold: 0, proceeds: 0, gross: 0, charges: 0, net: 0, open: 0, openGain: 0 }).get(x.trade)!;
    if (date < t.entry) t.entry = date;
    return t;
  };
  for (const g of ledger.gains) {
    const t = at(g, g.buyDate);
    t.bought += g.qty;
    t.cost += g.qty * g.buyPrice;
    t.sold += g.qty;
    t.proceeds += g.qty * g.sellPrice;
    t.gross += g.net + g.charges;
    t.charges += g.charges;
    t.net += g.net;
    t.unknown ||= g.term === "unknown";
    if (g.sellDate > t.exit) t.exit = g.sellDate;
  }
  for (const l of ledger.lots) {
    const t = at(l, l.date);
    const price = info.get(l.symbol)?.price ?? null;
    t.bought += l.qty;
    t.cost += l.qty * l.price;
    t.open += l.qty;
    t.unknown ||= l.dateUnknown;
    t.openGain = price === null || t.openGain === null ? null : t.openGain + (price - l.price - l.charge) * l.qty;
  }
  return [...by].map(([id, t]) => {
    const exitDate = t.open > 1e-6 ? null : t.exit;
    const buyPrice = t.cost / t.bought;
    const stop = entries[id]?.stop;
    const risk = stop && stop < buyPrice ? (buyPrice - stop) * t.bought : null;
    const result = exitDate ? t.net : t.openGain === null ? null : t.net + t.openGain;
    return {
      id, symbol: t.symbol, portfolio: t.portfolio, entryDate: t.entry, exitDate, dateUnknown: t.unknown, bought: t.bought, open: t.open, buyPrice, sellPrice: t.sold ? t.proceeds / t.sold : null,
      gross: t.gross, charges: t.charges, net: t.net, openGain: exitDate ? null : t.openGain, days: Math.round((Date.parse(exitDate ?? today) - Date.parse(t.entry)) / 86_400_000), r: risk && result !== null ? result / risk : null,
    };
  }).sort((a, b) => (b.exitDate ?? "9999").localeCompare(a.exitDate ?? "9999") || b.entryDate.localeCompare(a.entryDate));
}

type Closed = StockTrade & { exitDate: string; exitTs: null };
export const closedTrades = (trades: readonly StockTrade[]): Closed[] => trades.filter((t): t is StockTrade & { exitDate: string } => t.exitDate !== null).map((t) => ({ ...t, exitTs: null }));

export const GROUPS = { setup: "Setup", timeframe: "Kind of trade", emotion: "Feeling", confidence: "Confidence", rules: "Rules", mistake: "Mistake", weekday: "Weekday", held: "Time held", month: "Month", sector: "Sector" } as const;
export type Group = keyof typeof GROUPS;
const heldFor = (d: number) => (d === 0 ? "Same day" : d <= 7 ? "1 to 7 days" : d <= 30 ? "8 to 30 days" : d <= 365 ? "1 to 12 months" : "Over a year");

export interface GroupRow extends Summary {
  key: string;
  avgR: number | null;
}

/** Every rule ticked; null when the checklist was not used. */
export const followed = (e: Entry | undefined, rules: readonly string[]) => (e?.kept ? rules.every((r) => e.kept!.includes(r)) : null);

export function averageR(trades: readonly StockTrade[]): number | null {
  const rs = trades.flatMap((t) => (t.r === null ? [] : [t.r]));
  return rs.length ? rs.reduce((a, r) => a + r, 0) / rs.length : null;
}

export function groupTrades(trades: readonly StockTrade[], by: Group, j: StockJournal, info: InfoMap): GroupRow[] {
  const groups = new Map<string, Closed[]>();
  for (const t of closedTrades(trades)) {
    const e = j.entries[t.id];
    const kept = followed(e, j.rules);
    const keys: Record<Group, () => string[]> = {
      setup: () => [e?.setup ?? "Not noted"], timeframe: () => [e?.timeframe ?? "Not noted"], emotion: () => [e?.emotion ?? "Not noted"], confidence: () => [e?.confidence ? `${e.confidence} of 5` : "Not noted"],
      rules: () => [kept === null ? "Not noted" : kept ? "All kept" : "One or more broken"], mistake: () => (e?.mistakes?.length ? e.mistakes : ["None noted"]),
      weekday: () => [weekdayOf(t.entryDate)], held: () => [heldFor(t.days)], month: () => [t.exitDate.slice(0, 7)], sector: () => [info.get(t.symbol)?.sector || "Unknown"],
    };
    for (const k of new Set(keys[by]())) (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
  }
  const rows = [...groups].map(([key, list]) => ({ key, ...summarise(list), avgR: averageR(list) }));
  return by === "month" ? rows.sort((a, b) => b.key.localeCompare(a.key)) : rows.sort((a, b) => b.net - a.net);
}

/** Wins (+) or losses (−) in a row up to the last closed trade. */
export function streakOf(trades: readonly StockTrade[]): number {
  const done = closedTrades(trades).sort((a, b) => b.exitDate.localeCompare(a.exitDate));
  if (!done.length) return 0;
  const won = done[0].net > 0;
  const end = done.findIndex((t) => t.net > 0 !== won);
  return (end < 0 ? done.length : end) * (won ? 1 : -1);
}

/** What is lost from today's price if every stop is hit. */
export function openRisk(trades: readonly StockTrade[], entries: Record<string, Entry>, info: InfoMap) {
  let [risk, value] = [0, 0];
  const noStop: string[] = [];
  const high: Array<{ symbol: string; risk: number }> = [];
  for (const t of trades) {
    const price = info.get(t.symbol)?.price;
    if (t.exitDate || !price) continue;
    value += price * t.open;
    const stop = entries[t.id]?.stop;
    if (!stop) {
      noStop.push(t.symbol);
      continue;
    }
    const r = Math.max(0, price - stop) * t.open;
    risk += r;
    high.push({ symbol: t.symbol, risk: r });
  }
  return { risk, value, noStop, high: high.filter((x) => value > 0 && x.risk / value > 0.02) };
}
