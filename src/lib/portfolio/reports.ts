/** The standard reports of the portfolio as plain tables, so that the page and the CSV file show the same. */
import { financialYear } from "@/lib/journal/turnover";
import { longFrom, type Gain, type InfoMap, type Ledger } from "./ledger";
import type { Txn } from "./store";
import { DEFAULT_SLAB, taxByYear, type YearTax } from "./tax";

export interface Holding {
  symbol: string;
  name: string;
  sector: string;
  qty: number;
  avg: number;
  invested: number;
  price: number | null;
  value: number | null;
  gain: number | null;
  day: number | null;
  /** Shares held for more than 12 months, for 12 months or less, and without a purchase date. */
  long: number;
  short: number;
  unknown: number;
}

export function holdingsOf(ledger: Ledger, info: InfoMap, today: string): Holding[] {
  const by = new Map<string, Holding>();
  for (const l of ledger.lots) {
    const i = info.get(l.symbol);
    const h = by.get(l.symbol) ?? { symbol: l.symbol, name: i?.name ?? "", sector: i?.kind === "fund" ? "Funds" : i?.sector || "Unknown", qty: 0, avg: 0, invested: 0, price: i?.price ?? null, value: null, gain: null, day: null, long: 0, short: 0, unknown: 0 };
    h.qty += l.qty;
    h.invested += (l.price + l.charge) * l.qty;
    h[l.dateUnknown ? "unknown" : today >= longFrom(l.date) ? "long" : "short"] += l.qty;
    by.set(l.symbol, h);
  }
  return [...by.values()].map((h) => {
    const prev = info.get(h.symbol)?.prev;
    const value = h.price === null ? null : h.price * h.qty;
    return { ...h, avg: h.invested / h.qty, value, gain: value === null ? null : value - h.invested, day: value === null || !prev ? null : (h.price! - prev) * h.qty };
  }).sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
}

/** Yearly return that makes all cash flows add up to zero, in percent. Null without a purchase, a value and some days between. */
export function xirr(flows: Array<{ date: string; amount: number }>): number | null {
  if (!flows.some((f) => f.amount < 0) || !flows.some((f) => f.amount > 0)) return null;
  const start = Math.min(...flows.map((f) => Date.parse(f.date)));
  const years = flows.map((f) => (Date.parse(f.date) - start) / (365 * 86_400_000));
  if (Math.max(...years) < 30 / 365) return null; // a few days blown up to a year say nothing
  const npv = (r: number) => flows.reduce((a, f, i) => a + f.amount / (1 + r) ** years[i], 0);
  let [lo, hi] = [-0.9999, 100];
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(lo) * npv(mid) <= 0) hi = mid;
    else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}

export type Format = "text" | "date" | "qty" | "price" | "rupees" | "signed" | "pct";
export type Cell = string | number | null;
export interface Report {
  id: string;
  title: string;
  note: string;
  head: Array<{ label: string; format: Format }>;
  rows: Cell[][];
  total?: Cell[];
}

const TERM = { intraday: "Intraday", short: "Short-term", long: "Long-term", unknown: "No purchase date" } as const;
const sum = <T,>(rows: readonly T[], of: (r: T) => number) => rows.reduce((a, r) => a + of(r), 0);
const h = (label: string, format: Format = "text") => ({ label, format });

export interface ReportInput {
  ledger: Ledger;
  info: InfoMap;
  txns: Txn[];
  today: string;
  /** "FY 2026-27" or "all". */
  year: string;
  /** Income tax slab for dividends, in percent. */
  slab?: number;
}

export function yearsOf(ledger: Ledger, txns: Txn[], today: string): string[] {
  return [...new Set([financialYear(today), ...txns.map((t) => financialYear(t.date)), ...ledger.dividends.map((d) => financialYear(d.day))])].sort().reverse();
}

export function buildReports({ ledger, info, txns, today, year, slab = DEFAULT_SLAB }: ReportInput): Report[] {
  const inYear = (d: string) => year === "all" || financialYear(d) === year;
  const gains = ledger.gains.filter((g) => inYear(g.sellDate));
  const holdings = holdingsOf(ledger, info, today);
  const value = sum(holdings, (x) => x.value ?? 0);
  const dividends = ledger.dividends.filter((d) => inYear(d.day));
  const taxes: YearTax[] = taxByYear(ledger.gains, financialYear(today), ledger.dividends, slab).filter((y) => year === "all" || y.fy === year).reverse();

  const undated = new Set(txns.filter((t) => t.dateUnknown).map((t) => t.symbol)).size;
  const early = undated ? ` Earlier dividends of ${undated} stock${undated === 1 ? "" : "s"} without a purchase date are missing: add the dates under Transactions.` : "";

  const byStock = new Map<string, { realised: number; open: number; dividends: number }>();
  const stock = (s: string) => byStock.get(s) ?? byStock.set(s, { realised: 0, open: 0, dividends: 0 }).get(s)!;
  for (const g of gains) stock(g.symbol).realised += g.net;
  for (const d of dividends) stock(d.symbol).dividends += d.amount;
  for (const x of holdings) stock(x.symbol).open += x.gain ?? 0;
  const pnl = [...byStock].map(([s, v]) => [s, v.realised, v.dividends, v.open, v.realised + v.dividends + v.open] as const).sort((a, b) => b[4] - a[4]);

  const sectors = new Map<string, { invested: number; value: number }>();
  for (const x of holdings) {
    const s = sectors.get(x.sector) ?? sectors.set(x.sector, { invested: 0, value: 0 }).get(x.sector)!;
    s.invested += x.invested;
    s.value += x.value ?? 0;
  }
  const trades = txns.filter((t) => inYear(t.date)).sort((a, b) => b.date.localeCompare(a.date));
  const months = new Map<string, number>();
  for (const g of gains) months.set(g.sellDate.slice(0, 7), (months.get(g.sellDate.slice(0, 7)) ?? 0) + g.net);

  return [
    {
      id: "capital-gains", title: "Capital gains",
      note: "Every sale matched with its purchase, first in first out. The taxable gain uses the price of 31 January 2018 as cost where the law allows it. STT is not deducted.",
      head: [h("Stock"), h("Type"), h("Shares", "qty"), h("Bought", "date"), h("Sold", "date"), h("Buy price", "price"), h("Sale price", "price"), h("Charges", "rupees"), h("Gain", "signed"), h("Taxable gain", "signed")],
      rows: gains.map((g: Gain) => [g.symbol, TERM[g.term] + (g.equity ? "" : ", other fund"), g.qty, g.term === "unknown" ? null : g.buyDate, g.sellDate, g.buyPrice, g.sellPrice, g.charges, g.net, g.taxable]),
      total: ["Total", "", null, null, null, null, null, sum(gains, (g) => g.charges), sum(gains, (g) => g.net), sum(gains, (g) => g.taxable)],
    },
    {
      id: "tax", title: "Tax by year",
      note: `Estimate for shares and equity funds with STT, after losses are set off, and for dividends at your ${slab}% slab, all with 4% cess. Dividends count in the year of their ex-date, and until March 2020 the companies paid their tax. TDS is not deducted, and payouts of REITs and InvITs are partly taxed differently. Intraday results, other funds and shares without a purchase date are not in it.${early}`,
      head: [h("Year"), h("Short-term", "signed"), h("Long-term", "signed"), h("Old losses used", "rupees"), h("Exempt", "rupees"), h("Taxable short-term", "rupees"), h("Taxable long-term", "rupees"), h("Tax on gains", "rupees"), h("Dividends", "rupees"), h("Tax on dividends", "rupees"), h("Total tax", "rupees"), h("Loss carried on", "rupees")],
      rows: taxes.map((y) => [y.fy, y.short, y.long, y.used, y.exempt, y.taxableShort, y.taxableLong - y.exempt, y.tax, y.dividends, y.dividendTax, y.tax + y.dividendTax, y.carryShort + y.carryLong]),
    },
    {
      id: "pnl", title: "Profit by stock",
      note: "Realised profit and dividends of the chosen period, and the open profit of today.",
      head: [h("Stock"), h("Realised", "signed"), h("Dividends", "rupees"), h("Open", "signed"), h("Together", "signed")],
      rows: pnl.map((r) => [...r]),
      total: ["Total", sum(pnl, (r) => r[1]), sum(pnl, (r) => r[2]), sum(pnl, (r) => r[3]), sum(pnl, (r) => r[4])],
    },
    {
      id: "months", title: "Profit by month", note: "Realised profit by the month of the sale.",
      head: [h("Month"), h("Realised", "signed")],
      rows: [...months].sort().reverse().map(([m, v]) => [m, v]),
      total: ["Total", sum([...months.values()], (v) => v)],
    },
    {
      id: "valuation", title: "Holdings", note: "What you own today, whatever period is chosen.",
      head: [h("Stock"), h("Sector"), h("Shares", "qty"), h("Average cost", "price"), h("Price", "price"), h("Invested", "rupees"), h("Value", "rupees"), h("Gain", "signed"), h("Share of total", "pct"), h("Long-term shares", "qty")],
      rows: holdings.map((x) => [x.symbol, x.sector, x.qty, x.avg, x.price, x.invested, x.value, x.gain, value ? ((x.value ?? 0) / value) * 100 : null, x.long]),
      total: ["Total", "", null, null, null, sum(holdings, (x) => x.invested), value, sum(holdings, (x) => x.gain ?? 0), null, null],
    },
    {
      id: "sectors", title: "Sectors", note: "How today's value is spread.",
      head: [h("Sector"), h("Invested", "rupees"), h("Value", "rupees"), h("Share of total", "pct")],
      rows: [...sectors].sort((a, b) => b[1].value - a[1].value).map(([s, v]) => [s, v.invested, v.value, value ? (v.value / value) * 100 : null]),
    },
    {
      id: "dividends", title: "Dividends",
      note: `Worked out from the shares you held on the ex-date, before TDS. Their tax is in Tax by year.${early}`,
      head: [h("Stock"), h("Ex-date", "date"), h("Shares", "qty"), h("Per share", "price"), h("Amount", "rupees")],
      rows: [...dividends].reverse().map((d) => [d.symbol, d.day, d.qty, d.perShare, d.amount]),
      total: ["Total", null, null, null, sum(dividends, (d) => d.amount)],
    },
    {
      id: "trades", title: "Transactions", note: "As they were traded, before any split.",
      head: [h("Date", "date"), h("Stock"), h("Side"), h("Shares", "qty"), h("Price", "price"), h("Value", "rupees"), h("Charges", "rupees"), h("STT", "rupees"), h("Source")],
      rows: trades.map((t) => [t.dateUnknown ? null : t.date, t.symbol, t.side === "BUY" ? "Buy" : "Sell", t.qty, t.price, t.qty * t.price, t.charges, t.stt, t.source]),
      total: ["", "Total", "", null, null, null, sum(trades, (t) => t.charges), sum(trades, (t) => t.stt), ""],
    },
  ];
}
