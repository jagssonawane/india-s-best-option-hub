/**
 * The value of a portfolio on every trading day, worked out from its trades and the daily closes. Every parcel of shares
 * of the ledger lived from its purchase to its sale, so nothing has to be recorded day by day.
 *
 * Only shares are counted: the cash of the broker account is not known. Returns are time-weighted, so money that is
 * put in or taken out moves the value but not the return, and portfolios can be compared with each other and with NIFTY.
 */
import { addDays, type InfoMap, type Ledger } from "./ledger";

export interface Closes {
  days: string[];
  nifty: Array<number | null>;
  closes: Record<string, Array<number | null>>;
}
export interface Track {
  id: string;
  name: string;
  /** Per trading day: worth of the shares, what they cost, the day's gain with dividends, and the money put in. */
  value: number[];
  cost: number[];
  gain: number[];
  put: number[];
  bySymbol: Map<string, number[]>;
  /** Stocks without prices: in no figure. */
  unpriced: string[];
}
interface Parcel {
  symbol: string;
  qty: number;
  cost: number;
  from: string;
  /** False when the cost is not the price of that day: gains count from the first close. */
  dated: boolean;
  to?: string;
  /** What the sale brought after charges. */
  brought?: number;
}

/** Position of the first trading day on or after `day`. */
function at(days: readonly string[], day: string): number {
  let [lo, hi] = [0, days.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (days[mid] < day) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const zeros = (n: number) => new Array<number>(n).fill(0);

function build(id: string, name: string, parcels: Parcel[], dividends: Ledger["dividends"], bonuses: Ledger["events"], c: Closes): Track {
  const n = c.days.length;
  const t: Track = { id, name, value: zeros(n), cost: zeros(n), gain: zeros(n), put: zeros(n), bySymbol: new Map(), unpriced: [] };
  /** Prices on the ledger's scale: shares from before a bonus count at the full price until it comes. */
  const prices = new Map<string, { px: number[]; first: number } | null>();
  const priceOf = (symbol: string) => {
    const known = prices.get(symbol);
    if (known !== undefined) return known;
    const raw = c.closes[symbol] ?? [];
    const first = raw.findIndex((p) => p !== null && p > 0);
    const steps = bonuses.filter((e) => e.symbol === symbol && e.as === "bonus");
    let last = 0;
    const out = first < 0 ? null : { first, px: raw.map((p, d) => (last = p && p > 0 ? p : last) * steps.reduce((f, e) => (e.day > c.days[d] ? f * e.ratio : f), 1)) };
    if (!out) t.unpriced.push(symbol);
    prices.set(symbol, out);
    return out;
  };
  const add = (symbol: string, d: number, v: number) => {
    t.gain[d] += v;
    (t.bySymbol.get(symbol) ?? t.bySymbol.set(symbol, zeros(n)).get(symbol)!)[d] += v;
  };
  for (const p of parcels) {
    const price = priceOf(p.symbol);
    if (!price) continue;
    const wanted = at(c.days, p.from);
    const start = Math.max(wanted, price.first);
    const end = p.to ? at(c.days, p.to) : n;
    const exact = p.dated && start === wanted && p.from >= c.days[0];
    if (start >= end) {
      // Bought and sold within a day, or sold before the first price.
      if (p.dated && end < n && p.brought !== undefined) add(p.symbol, end, p.brought - p.cost);
      continue;
    }
    let before = exact ? p.cost : price.px[start] * p.qty;
    t.put[start] += before;
    for (let d = start; d < end; d++) {
      const v = price.px[d] * p.qty;
      t.value[d] += v;
      t.cost[d] += p.cost;
      add(p.symbol, d, v - before);
      before = v;
    }
    if (end < n && p.brought !== undefined) add(p.symbol, end, p.brought - before);
  }
  for (const x of dividends) {
    const d = at(c.days, x.day);
    if (d < n && x.day >= c.days[0] && prices.get(x.symbol)) add(x.symbol, d, x.amount);
  }
  return t;
}

/** What really happened, from the ledger of one portfolio. */
export function trackOf(p: { id: string; name: string }, ledger: Ledger, c: Closes): Track {
  const parcels: Parcel[] = [
    ...ledger.gains.map((g) => ({ symbol: g.symbol, qty: g.qty, cost: g.buyPrice * g.qty, from: g.buyDate, dated: g.term !== "unknown", to: g.sellDate, brought: g.net + g.buyPrice * g.qty })),
    ...ledger.lots.map((l) => ({ symbol: l.symbol, qty: l.qty, cost: (l.price + l.charge) * l.qty, from: l.date, dated: !l.dateUnknown })),
  ];
  return build(p.id, p.name, parcels, ledger.dividends, ledger.events, c);
}

/** Today's shares as if they had been held since `from`, or since their first price. */
export function lookBack(p: { id: string; name: string }, ledger: Ledger, info: InfoMap, c: Closes, from: string): Track {
  const qty = new Map<string, number>();
  for (const l of ledger.lots) qty.set(l.symbol, (qty.get(l.symbol) ?? 0) + l.qty);
  const parcels = [...qty].map(([symbol, q]) => ({ symbol, qty: q, cost: 0, from, dated: false }));
  const dividends = [...qty].flatMap(([symbol, q]) => (info.get(symbol)?.actions ?? []).filter((a) => a.kind === "dividend" && a.day > from).map((a) => ({ symbol, day: a.day, qty: q, perShare: a.value, amount: a.value * q })));
  return build(p.id, p.name, parcels, dividends, [], c);
}

export function together(tracks: readonly Track[]): Track {
  if (tracks.length === 1) return tracks[0];
  const add = (key: "value" | "cost" | "gain" | "put") => (tracks[0]?.[key] ?? []).map((_, d) => tracks.reduce((a, t) => a + t[key][d], 0));
  const bySymbol = new Map<string, number[]>();
  for (const t of tracks) for (const [s, g] of t.bySymbol) bySymbol.set(s, bySymbol.has(s) ? bySymbol.get(s)!.map((v, d) => v + g[d]) : g);
  return { id: "all", name: "Together", value: add("value"), cost: add("cost"), gain: add("gain"), put: add("put"), bySymbol, unpriced: [...new Set(tracks.flatMap((t) => t.unpriced))] };
}

/** First day with shares or a result, -1 when there is none. */
export const startOf = (t: Track) => t.value.findIndex((v, d) => v > 0 || t.gain[d] !== 0);

/** The day's return: its gain on what was there the evening before and what was put in. */
export const dayReturn = (t: Track, d: number) => {
  const base = (t.value[d - 1] ?? 0) + t.put[d];
  return base > 0 ? Math.max(-1, t.gain[d] / base) : 0;
};

/** Growth in percent from the evening before `from` to each day. */
export function growth(t: Track, from: number): number[] {
  let g = 1;
  return t.value.slice(from).map((_, i) => ((g *= 1 + dayReturn(t, from + i)) - 1) * 100);
}
export function niftyGrowth(c: Closes, from: number): number[] {
  const base = c.nifty[from - 1] ?? c.nifty[from];
  let last = base;
  return c.nifty.slice(from).map((p) => ((last = p ?? last) && base ? (last / base - 1) * 100 : 0));
}
/** How far each point is below the highest one before it, in percent. */
export function falls(grown: readonly number[]): number[] {
  let top = 1;
  return grown.map((g) => {
    top = Math.max(top, 1 + g / 100);
    return ((1 + g / 100) / top - 1) * 100;
  });
}

export interface Summary {
  before: number;
  value: number;
  gain: number;
  /** Money put in minus money taken out. */
  net: number;
  pct: number;
  fall: number;
  /** Usual swing of the return in a year. Null under 20 days. */
  swing: number | null;
  best: { day: string; gain: number } | null;
  worst: { day: string; gain: number } | null;
  up: number;
  days: number;
}
export function summary(t: Track, c: Closes, from: number): Summary {
  const grown = growth(t, from);
  const days = c.days.map((day, d) => ({ day, d, gain: t.gain[d] })).slice(from).filter(({ d }) => (t.value[d - 1] ?? 0) > 0 || t.put[d] > 0);
  const r = days.map(({ d }) => dayReturn(t, d));
  const mean = r.reduce((a, x) => a + x, 0) / (r.length || 1);
  const before = t.value[from - 1] ?? 0;
  const value = t.value.at(-1) ?? 0;
  const gain = t.gain.slice(from).reduce((a, x) => a + x, 0);
  const sorted = [...days].sort((a, b) => a.gain - b.gain);
  return {
    before, value, gain, net: value - before - gain,
    pct: grown.at(-1) ?? 0,
    fall: Math.min(0, ...falls(grown)),
    swing: r.length < 20 ? null : Math.sqrt((r.reduce((a, x) => a + (x - mean) ** 2, 0) / (r.length - 1)) * 252) * 100,
    best: sorted.at(-1) ?? null, worst: sorted[0] ?? null,
    up: days.filter((x) => x.gain > 0).length, days: days.length,
  };
}

export type Step = "day" | "week" | "month";
const stepKey = (day: string, step: Step) => (step === "day" ? day : step === "month" ? day.slice(0, 7) : addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7)));

/** Gain and return of each day, week or month. `key` is the day, the Monday or the month. */
export function steps(t: Track, c: Closes, from: number, step: Step): Array<{ key: string; gain: number; pct: number }> {
  const out: Array<{ key: string; gain: number; pct: number }> = [];
  for (let d = from; d < c.days.length; d++) {
    const key = stepKey(c.days[d], step);
    if (out.at(-1)?.key !== key) out.push({ key, gain: 0, pct: 0 });
    const s = out.at(-1)!;
    s.gain += t.gain[d];
    s.pct = ((1 + s.pct / 100) * (1 + dayReturn(t, d)) - 1) * 100;
  }
  return out;
}

export function byStock(t: Track, from: number): Array<{ symbol: string; gain: number }> {
  return [...t.bySymbol].map(([symbol, g]) => ({ symbol, gain: g.slice(from).reduce((a, x) => a + x, 0) })).filter((x) => Math.abs(x.gain) >= 0.5).sort((a, b) => b.gain - a.gain);
}
