/**
 * Tax on listed shares and equity funds with STT paid, for a resident individual:
 * short-term 20 % and long-term 12.5 % above ₹1.25 lakh a year for sales from 23 July 2024
 * (15 %, 10 % and ₹1 lakh before), plus 4 % cess. No surcharge, no basic exemption, no rebate.
 * Dividends are taxed at the owner's own slab rate; no loss on shares lowers that tax.
 * shortcut: the rates are the ones of 2026-27; change RATES when a Budget changes them.
 */
import { financialYear } from "@/lib/journal/turnover";
import { longFrom, type Gain, type InfoMap, type Ledger, type Lot } from "./ledger";

const RATES = [
  { from: "2024-07-23", short: 0.2, long: 0.125 },
  { from: "2018-04-01", short: 0.15, long: 0.1 },
  { from: "0000", short: 0.15, long: 0 },
];
export const CESS = 0.04;
/** Slab rates in percent, of the new and the old regime. */
export const SLABS = [0, 5, 10, 15, 20, 25, 30];
export const DEFAULT_SLAB = 30;
const CARRY_YEARS = 8;
export const rateOf = (sold: string) => RATES.find((r) => sold >= r.from)!;
const yearNo = (fy: string) => Number(fy.slice(3, 7)); // "FY 2026-27"
export const exemptionOf = (fy: string) => (yearNo(fy) >= 2024 ? 125_000 : yearNo(fy) >= 2018 ? 100_000 : 0);

export interface YearTax {
  fy: string;
  /** Before any set-off. */
  short: number;
  long: number;
  /** Losses of earlier years used in this one. */
  used: number;
  /** After set-off; `long` still includes the exempt part. */
  taxableShort: number;
  taxableLong: number;
  exempt: number;
  exemptLeft: number;
  /** On the gains only. */
  tax: number;
  dividends: number;
  dividendTax: number;
  /** Losses that go to the next year. */
  carryShort: number;
  carryLong: number;
}
interface Loss {
  year: number;
  term: "short" | "long";
  left: number;
}

/** Takes `loss` out of the amounts, highest rate first. Returns what could not be used. */
function setOff(into: Map<number, number>, loss: number): number {
  for (const rate of [...into.keys()].sort((a, b) => b - a)) {
    const use = Math.min(loss, Math.max(0, into.get(rate)!));
    into.set(rate, into.get(rate)! - use);
    loss -= use;
  }
  return loss;
}
const sum = (m: Map<number, number>) => [...m.values()].reduce((a, v) => a + v, 0);

/** Every financial year from the first sale or dividend to `until`, with losses carried forward for 8 years. */
export function taxByYear(gains: readonly Gain[], until: string, dividends: Ledger["dividends"] = [], slab = DEFAULT_SLAB): YearTax[] {
  const rows = gains.filter((g) => g.equity && (g.term === "short" || g.term === "long"));
  if (!rows.length && !dividends.length) return [];
  const years = new Map<number, Gain[]>();
  for (const g of rows) {
    const y = yearNo(financialYear(g.sellDate));
    (years.get(y) ?? years.set(y, []).get(y)!).push(g);
  }
  const paid = new Map<number, number>();
  for (const d of dividends) {
    const y = yearNo(financialYear(d.day));
    paid.set(y, (paid.get(y) ?? 0) + d.amount);
  }
  const out: YearTax[] = [];
  let carried: Loss[] = [];
  for (let y = Math.min(...years.keys(), ...paid.keys()); y <= yearNo(until); y++) {
    const fy = `FY ${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    const by = { short: new Map<number, number>(), long: new Map<number, number>() };
    const lost = { short: 0, long: 0 };
    for (const g of years.get(y) ?? []) {
      const term = g.term as "short" | "long";
      const rate = rateOf(g.sellDate)[term];
      if (g.taxable < 0) lost[term] -= g.taxable;
      else by[term].set(rate, (by[term].get(rate) ?? 0) + g.taxable);
    }
    const [short, long] = [sum(by.short) - lost.short, sum(by.long) - lost.long];
    // Before April 2018 long-term gains were exempt: they use up no loss and their own losses count for nothing.
    if (y < 2018) {
      by.long.clear();
      lost.long = 0;
    }
    lost.short = setOff(by.long, setOff(by.short, lost.short));
    lost.long = setOff(by.long, lost.long);
    carried = carried.filter((l) => y - l.year <= CARRY_YEARS);
    const before = carried.reduce((a, l) => a + l.left, 0);
    for (const l of carried) l.left = l.term === "short" ? setOff(by.long, setOff(by.short, l.left)) : setOff(by.long, l.left);
    const used = before - carried.reduce((a, l) => a + l.left, 0);
    const [taxableShort, taxableLong] = [sum(by.short), sum(by.long)];
    const exempt = Math.min(taxableLong, exemptionOf(fy));
    setOff(by.long, exempt);
    const due = [...by.short, ...by.long].reduce((a, [rate, v]) => a + rate * v, 0);
    for (const term of ["short", "long"] as const) if (lost[term] > 0) carried.push({ year: y, term, left: lost[term] });
    const carry = (term: string) => carried.filter((l) => l.term === term).reduce((a, l) => a + l.left, 0);
    const got = paid.get(y) ?? 0;
    // Until March 2020 the company paid the tax on dividends.
    const dividendTax = y >= 2020 ? got * (slab / 100) * (1 + CESS) : 0;
    out.push({ fy, dividends: got, dividendTax, short, long, used, taxableShort, taxableLong, exempt, exemptLeft: exemptionOf(fy) - exempt, tax: due * (1 + CESS), carryShort: carry("short"), carryLong: carry("long") });
  }
  return out;
}

export interface Harvest {
  lot: Lot;
  price: number;
  gain: number;
  term: "short" | "long" | "unknown";
  /** First day a sale is long-term. */
  longOn: string;
}
export interface HarvestPlan {
  /**
   * Lots at a loss. The oldest shares are always sold first, so `sell`, `result` and `saves` count every
   * share of the stock up to and with this lot, each row looked at alone.
   */
  losses: Array<Harvest & { sell: number; result: number; saves: number }>;
  /** Long-term gains that fit into the rest of the yearly exemption: sell and buy again to raise the cost. */
  free: Array<{ symbol: string; portfolio: string; sell: number; takes: number }>;
  /** Gains that turn long-term within 90 days, and the tax waiting would save at today's price. */
  waiting: Array<Harvest & { saves: number }>;
}

const saleOf = (h: Harvest, date: string): Gain => ({ symbol: h.lot.symbol, portfolio: h.lot.portfolio, trade: h.lot.trade, qty: h.lot.qty, buyDate: h.lot.date, sellDate: date, buyPrice: h.lot.price, sellPrice: h.price, charges: 0, net: h.gain, term: h.term, taxable: h.gain, equity: true });

export function harvestPlan(lots: readonly Lot[], gains: readonly Gain[], info: InfoMap, isEquitySymbol: (s: string) => boolean, today: string): HarvestPlan {
  const fy = financialYear(today);
  const taxNow = (extra: Gain[]) => taxByYear([...gains, ...extra], fy).at(-1);
  const now = taxNow([]);
  const plan: HarvestPlan = { losses: [], free: [], waiting: [] };
  // Lots of one stock in one account, oldest first, as the ledger keeps them.
  const stocks = new Map<string, Harvest[]>();
  for (const lot of lots) {
    const price = info.get(lot.symbol)?.price;
    if (!price || !isEquitySymbol(lot.symbol)) continue;
    const longOn = longFrom(lot.date);
    const h: Harvest = { lot, price, gain: (price - lot.price - lot.charge) * lot.qty, longOn, term: lot.dateUnknown ? "unknown" : today >= longOn ? "long" : "short" };
    const key = `${lot.portfolio}|${lot.symbol}`;
    (stocks.get(key) ?? stocks.set(key, []).get(key)!).push(h);
  }
  const rate = rateOf(today);
  for (const list of stocks.values())
    list.forEach((h, i) => {
      const upTo = list.slice(0, i + 1);
      const result = upTo.reduce((a, x) => a + x.gain, 0);
      if (h.gain < 0 && result < 0 && upTo.every((x) => x.term !== "unknown"))
        plan.losses.push({ ...h, sell: upTo.reduce((a, x) => a + x.lot.qty, 0), result, saves: (now?.tax ?? 0) - (taxNow(upTo.map((x) => saleOf(x, today)))?.tax ?? 0) });
      if (h.term === "short" && h.gain > 0 && Date.parse(h.longOn) - Date.parse(today) <= 90 * 86_400_000) plan.waiting.push({ ...h, saves: h.gain * (rate.short - rate.long) * (1 + CESS) });
    });
  plan.losses.sort((a, b) => b.saves - a.saves || a.result - b.result);
  plan.waiting.sort((a, b) => a.longOn.localeCompare(b.longOn));

  // New gains would use up open losses first, so nothing is free while there are any.
  let room = now && now.carryShort + now.carryLong > 0 ? 0 : (now?.exemptLeft ?? exemptionOf(fy));
  // Shares bought before February 2018 have a higher cost for tax, so more of them would fit than is counted here.
  const long = [...stocks.values()].map((list) => list.filter((h) => h.term === "long")).sort((a, b) => b.reduce((t, h) => t + h.gain, 0) - a.reduce((t, h) => t + h.gain, 0));
  for (const list of long) {
    let [sell, takes] = [0, 0];
    for (const h of list) {
      const each = h.gain / h.lot.qty;
      const qty = each > 0 ? Math.min(Math.floor(h.lot.qty), Math.floor((room - takes) / each + 1e-9)) : h.lot.qty;
      sell += qty;
      takes += qty * each;
      if (qty < Math.floor(h.lot.qty)) break;
    }
    if (takes <= 0) continue;
    plan.free.push({ symbol: list[0].lot.symbol, portfolio: list[0].lot.portfolio, sell, takes });
    room -= takes;
  }
  return plan;
}
