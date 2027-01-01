/**
 * Matches the trades of a portfolio, first in first out per stock, as a demat account does.
 *
 * Everything is on today's scale: a trade before a 1:2 split counts twice the shares at half the price, like the
 * stored candles and dividends. A bonus is different for tax: the new shares cost nothing and are held from
 * the day they came, and the old ones keep their full cost.
 */
import type { Portfolio } from "./store";

export interface StockInfo {
  symbol: string;
  isin: string;
  name: string;
  sector: string;
  kind: string;
  price: number | null;
  prev: number | null;
  day: string | null;
  /** High of 31 January 2018, on today's scale. */
  high2018: number | null;
  actions: Array<{ day: string; kind: string; value: number }>;
}
export type InfoMap = ReadonlyMap<string, StockInfo>;

export interface Lot {
  symbol: string;
  portfolio: string;
  /** Id of the first trade since the stock was last sold out: one journal entry. */
  trade: string;
  qty: number;
  price: number;
  /** Charges per share. */
  charge: number;
  date: string;
  dateUnknown: boolean;
  bonus: boolean;
  statedOn: string;
}
export type Term = "intraday" | "short" | "long" | "unknown";
export interface Gain {
  symbol: string;
  portfolio: string;
  trade: string;
  qty: number;
  buyDate: string;
  sellDate: string;
  buyPrice: number;
  sellPrice: number;
  charges: number;
  /** What the sale brought after all charges, STT not included. */
  net: number;
  term: Term;
  /** The gain for tax: like `net`, but with the 2018 price as cost where the law allows it. */
  taxable: number;
  /** Gold, bond, liquid and foreign funds have other rates than shares. */
  equity: boolean;
}
export interface Ledger {
  lots: Lot[];
  gains: Gain[];
  /** Sales without shares to sell: the purchase is missing. */
  missing: Array<{ symbol: string; date: string; qty: number }>;
  dividends: Array<{ symbol: string; day: string; qty: number; perShare: number; amount: number }>;
  events: Array<{ symbol: string; day: string; ratio: number; as: "bonus" | "split"; key: string; known: boolean }>;
}

const OTHER_FUND = /gold|silver|liquid|gilt|bond|g-?sec|gsec|overnight|1d rate|money market|sdl|nasdaq|s&p 500|nyse|hang ?seng|msci world/i;
export const isEquity = (i?: StockInfo) => i?.kind !== "fund" || !OTHER_FUND.test(i.name);

export function addDays(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
/** The first day on which a sale is long-term: held for more than 12 months. */
export function longFrom(bought: string): string {
  const [y, m, d] = bought.split("-").map(Number);
  const same = new Date(Date.UTC(y + 1, m - 1, d));
  if (same.getUTCMonth() !== m - 1) same.setUTCDate(0); // 29 February
  return addDays(same.toISOString().slice(0, 10), 1);
}

/** The source does not tell a split from a bonus. Funds give no bonus and a bonus is rarely 4:1 or more; 1:2 is usually a 1:1 bonus. */
const guess = (ratio: number, kind?: string): "bonus" | "split" => (kind === "fund" || ratio >= 5 || ratio < 1 ? "split" : "bonus");
const later = (a: string, b: string) => (a > b ? a : b);
const LAW_2018 = "2018-02-01";
const EPS = 1e-6;

export function buildLedger(portfolios: readonly Portfolio[], info: InfoMap, today: string): Ledger {
  const out: Ledger = { lots: [], gains: [], missing: [], dividends: [], events: [] };
  for (const p of portfolios) {
    const bySymbol = new Map<string, Portfolio["txns"]>();
    for (const t of p.txns) (bySymbol.get(t.symbol) ?? bySymbol.set(t.symbol, []).get(t.symbol)!).push(t);
    for (const [symbol, txns] of bySymbol) one(p, symbol, txns, info.get(symbol), today, out);
  }
  out.gains.sort((a, b) => a.sellDate.localeCompare(b.sellDate) || a.symbol.localeCompare(b.symbol));
  out.dividends.sort((a, b) => a.day.localeCompare(b.day));
  return out;
}

function one(p: Portfolio, symbol: string, txns: Portfolio["txns"], info: StockInfo | undefined, today: string, out: Ledger) {
  const first = txns.reduce((a, t) => (t.date < a ? t.date : a), today);
  const actions = info?.actions ?? [];
  // A bonus is only named when a split came on the same day; then neither is a guess.
  const events = actions.filter((a) => (a.kind === "split" || a.kind === "bonus") && a.value > 0 && a.day > first && a.day <= today).map((a) => {
    const known = a.kind === "bonus" ? "bonus" : actions.some((b) => b.kind === "bonus" && b.day === a.day) ? "split" : null;
    const key = `${symbol}|${a.day}`;
    return { day: a.day, ratio: a.value, key, known: known !== null, as: known ?? p.events[key] ?? guess(a.value, info?.kind) };
  });
  out.events.push(...events.map((e) => ({ symbol, ...e })));
  const product = (as: "bonus" | "split", after: string) => events.reduce((f, e) => (e.as === as && e.day > after ? f * e.ratio : f), 1);
  const equity = isEquity(info);

  const lots: Lot[] = [];
  const held = () => lots.reduce((a, l) => a + l.qty, 0);
  let trade = "";

  const sell = (lot: Lot, qty: number, s: { price: number; charge: number; date: string }, intraday: boolean) => {
    const charges = (lot.charge + s.charge) * qty;
    const net = (s.price - lot.price) * qty - charges;
    const term: Term = intraday ? "intraday" : lot.dateUnknown ? "unknown" : s.date >= longFrom(lot.date) ? "long" : "short";
    // Bought before February 2018: the cost is at least the high of 31 January 2018, but not more than the sale price.
    // The stored high has every split-like event in it; for a bonus the old shares keep their own scale.
    const old = term === "long" && equity && lot.date < LAW_2018 && info?.high2018 ? info.high2018 * product("bonus", later("2018-01-31", lot.statedOn)) : 0;
    const cost = Math.min(old, s.price);
    const taxable = cost > lot.price ? (s.price - cost - s.charge) * qty : net;
    out.gains.push({ symbol, portfolio: p.id, trade: lot.trade, qty, buyDate: lot.date, sellDate: s.date, buyPrice: lot.price, sellPrice: s.price, charges, net, term, taxable, equity });
    lot.qty -= qty;
  };

  const days = [...new Set([...txns.map((t) => t.date), ...events.filter((e) => e.as === "bonus").map((e) => e.day), ...(info?.actions ?? []).filter((a) => a.kind === "dividend" && a.day > first && a.day <= today).map((a) => a.day)])].sort();
  for (const day of days) {
    for (const a of info?.actions ?? []) {
      if (a.kind !== "dividend" || a.day !== day || !(held() > EPS)) continue;
      const qty = held();
      const amount = lots.reduce((sum, l) => sum + l.qty * a.value * product("bonus", later(addDays(day, -1), l.statedOn)), 0);
      out.dividends.push({ symbol, day, qty, perShare: amount / qty, amount });
    }
    for (const e of events) {
      if (e.as !== "bonus" || e.day !== day) continue;
      const from = lots.filter((l) => l.statedOn < day && l.qty > EPS);
      const extra = Math.floor(from.reduce((a, l) => a + l.qty, 0) * (e.ratio - 1) + EPS);
      if (extra > 0) lots.push({ symbol, portfolio: p.id, trade, qty: extra, price: 0, charge: 0, date: day, dateUnknown: false, bonus: true, statedOn: day });
    }
    const scaled = txns.filter((t) => t.date === day).map((t) => {
      const statedOn = t.statedOn && t.statedOn > t.date ? t.statedOn : t.date;
      const f = product("split", statedOn);
      return { id: t.id, side: t.side, qty: t.qty * f, price: t.price / f, charge: t.charges / (t.qty * f), date: t.date, statedOn, dateUnknown: !!t.dateUnknown };
    });
    const buys: Lot[] = [];
    for (const t of scaled.filter((x) => x.side === "BUY")) {
      if (held() <= EPS && !buys.length) trade = `${p.id}:${t.id}`;
      buys.push({ symbol, portfolio: p.id, trade, qty: t.qty, price: t.price, charge: t.charge, date: day, dateUnknown: t.dateUnknown, bonus: false, statedOn: t.statedOn });
    }
    for (const s of scaled.filter((x) => x.side === "SELL")) {
      let left = s.qty;
      // Bought and sold on one day never reaches the demat account: matched first.
      for (const [list, intraday] of [[buys.filter((b) => !b.dateUnknown), true], [lots, false], [buys.filter((b) => b.dateUnknown), false]] as const)
        for (const lot of list) {
          const q = Math.min(lot.qty, left);
          if (q <= EPS) continue;
          sell(lot, q, s, intraday);
          left -= q;
        }
      if (left > EPS) out.missing.push({ symbol, date: day, qty: left });
    }
    const open = [...lots, ...buys].filter((l) => l.qty > EPS);
    lots.splice(0, lots.length, ...open);
  }
  out.lots.push(...lots);
}
