/** Equity trades and holdings from broker CSV files and broker connections. */
import { parseInstrument } from "@/lib/journal/parsers";
import { parseDateTime } from "@/lib/journal/parsers/contract";
import { findColumn, normHeader, parseCsv, parseNum } from "@/lib/journal/parsers/csv";
import { parseSide } from "@/lib/journal/parsers/engine";
import { buildLedger, type InfoMap } from "./ledger";
import { mergeTxns, type NewTxn, type Portfolio } from "./store";

export interface TradeRow extends NewTxn {
  isin: string;
}
export interface HoldingRow {
  symbol: string;
  isin: string;
  qty: number;
  price: number;
}
export interface Read {
  trades: TradeRow[];
  holdings: HoldingRow[];
  /** Rows of futures, options, currencies or commodities. */
  derivatives: number;
  issues: string[];
}

const COL = {
  symbol: ["symbol", "tradingsymbol", "trading symbol", "scrip symbol", "instrument", "scrip", "scrip name", "script name", "security", "security name", "stock symbol", "stock name", "name", "company", "company name", "stock"],
  isin: ["isin", "isin code", "isin no"],
  date: ["trade date", "tradedate", "date", "order execution time", "execution date and time", "trade time", "transaction date", "order date", "date time"],
  time: ["trade time", "order execution time", "execution time", "time"],
  side: ["trade type", "side", "buy/sell", "buysell", "type", "transaction type", "action", "transaction", "b/s"],
  qty: ["quantity", "qty", "traded qty", "trade qty", "quantity/lot", "filled qty", "executed qty", "shares"],
  price: ["price", "trade price", "avg price", "average price", "rate", "executed price", "traded price", "price per share"],
  value: ["value", "trade value", "amount", "traded value", "net amount"],
  segment: ["segment", "instrument type", "exchange", "product segment"],
  status: ["order status", "status", "trade status"],
  held: ["quantity available", "total quantity", "net qty", "quantity", "qty", "holding qty", "available qty", "shares"],
  average: ["average price", "avg cost", "average cost", "avg price", "average buy price", "buy average", "avg buy price", "buy price", "average cost price"],
};
const FEES = ["brokerage", "brokerage charges", "gst", "service tax", "exchange charges", "exchange transaction charges", "transaction charges", "sebi charges", "sebi tax", "sebi fee", "stamp duty", "other charges", "charges", "total charges"];
const DERIVATIVE = /fo\b|f&o|fno|deriv|optidx|optstk|futidx|futstk|mcx|cds|curr|comm/i;

/** "NSE:RELIANCE-EQ" → RELIANCE. */
export const cleanSymbol = (s: string) => s.trim().toUpperCase().replace(/^(NSE|BSE)[:_]/, "").replace(/\.(NS|BO)$/, "").replace(/-(EQ|BE|BZ|SM|ST|BL|E)$/, "");
const isDerivative = (symbol: string, segment: string) => DERIVATIVE.test(segment) || parseInstrument(symbol) !== null;

/** The header is looked for in the first 40 rows: many files start with the account and the period. */
export function readBrokerCsv(text: string): Read {
  const out: Read = { trades: [], holdings: [], derivatives: 0, issues: [] };
  const rows = parseCsv(text);
  const has = (h: string[], a: string[]) => findColumn(h, a) >= 0;
  const named = (h: string[]) => has(h, COL.symbol) || has(h, COL.isin);
  const isTrades = (h: string[]) => named(h) && has(h, COL.side) && has(h, COL.qty) && has(h, COL.date) && (has(h, COL.price) || has(h, COL.value));
  const isHoldings = (h: string[]) => named(h) && has(h, COL.held) && has(h, COL.average);
  const at = rows.slice(0, 40).findIndex((r) => isTrades(r.cells) || isHoldings(r.cells));
  if (at < 0) {
    out.issues.push("No table of trades (stock, buy or sell, quantity, price, date) or holdings (stock, quantity, average price) was found. Excel files must be saved as CSV first.");
    return out;
  }
  const head = rows[at].cells;
  const trades = isTrades(head);
  const col = Object.fromEntries(Object.entries(COL).map(([k, a]) => [k, findColumn(head, a)])) as Record<keyof typeof COL, number>;
  const fees = head.map((h, i) => (FEES.includes(normHeader(h)) || FEES.some((f) => normHeader(f) === normHeader(h)) ? i : -1)).filter((i) => i >= 0);
  // A total next to its parts would count them twice.
  const total = fees.filter((i) => ["charges", "totalcharges"].includes(normHeader(head[i])));
  const stt = findColumn(head, ["stt", "securities transaction tax", "stt/ctt"]);
  for (const { line, cells } of rows.slice(at + 1)) {
    const cell = (i: number) => (i >= 0 ? (cells[i] ?? "").trim() : "");
    const symbol = cleanSymbol(cell(col.symbol));
    const isin = cell(col.isin).toUpperCase();
    if (!symbol && !isin) continue;
    if (isDerivative(cell(col.symbol), cell(col.segment))) {
      out.derivatives++;
      continue;
    }
    if (!trades) {
      const [qty, price] = [parseNum(cell(col.held)), parseNum(cell(col.average))];
      if (qty > 0 && price >= 0) out.holdings.push({ symbol, isin, qty, price });
      else if (Number.isFinite(qty) && qty !== 0) out.issues.push(`Line ${line}: no average price for ${symbol || isin}.`);
      continue;
    }
    if (/reject|cancel|pending|fail/i.test(cell(col.status))) continue;
    const side = parseSide(cell(col.side));
    const qty = Math.abs(parseNum(cell(col.qty)));
    const listed = parseNum(cell(col.price));
    const price = listed >= 0 ? listed : Math.abs(parseNum(cell(col.value))) / qty;
    const when = parseDateTime(cell(col.date), cell(col.time));
    if (!side || !(qty > 0) || !(price >= 0) || !when) {
      out.issues.push(`Line ${line}: ${!side ? "not a buy or a sale" : !when ? "the date is not readable" : "quantity or price is missing"}.`);
      continue;
    }
    const charges = (total.length ? total.slice(0, 1) : fees).reduce((a, i) => a + Math.abs(parseNum(cell(i)) || 0), 0);
    out.trades.push({ symbol, isin, side, qty, price, date: when.date, charges, stt: Math.abs(parseNum(cell(stt)) || 0), source: "file" });
  }
  return out;
}

type Raw = Record<string, unknown>;
const list = (raw: unknown): Raw[] => {
  const arr = Array.isArray(raw) ? raw : (raw as { data?: unknown } | null)?.data;
  return Array.isArray(arr) ? arr.filter((x): x is Raw => !!x && typeof x === "object") : [];
};
const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Past fills of Dhan (/v2/trades/{from}/{to}/{page}). */
export function fromDhanHistory(raw: unknown): Read {
  const out: Read = { trades: [], holdings: [], derivatives: 0, issues: [] };
  for (const t of list(raw)) {
    if (!/_EQ$/.test(text(t.exchangeSegment))) {
      out.derivatives++;
      continue;
    }
    const side = parseSide(text(t.transactionType));
    const [qty, price] = [Number(t.tradedQuantity), Number(t.tradedPrice)];
    const when = parseDateTime(text(t.exchangeTime) || text(t.updateTime) || text(t.createTime));
    if (!side || !(qty > 0) || !(price >= 0) || !when) {
      out.issues.push(`A trade of ${text(t.customSymbol) || "an unnamed stock"} is not readable.`);
      continue;
    }
    const charges = ["brokerageCharges", "serviceTax", "exchangeTransactionCharges", "stampDuty", "sebiTax"].reduce((a, k) => a + (Number(t[k]) || 0), 0);
    out.trades.push({ symbol: cleanSymbol(text(t.tradingSymbol) || text(t.customSymbol)), isin: text(t.isin), side, qty, price, date: when.date, charges, stt: Number(t.stt) || 0, source: "dhan" });
  }
  return out;
}

/** Holdings and today's trades in the common shape of server/brokers/contract.mjs; Dhan's own names are read too. */
export function fromBroker(source: string, trades: unknown, holdings: unknown, today: string): Read {
  const out: Read = { trades: [], holdings: [], derivatives: 0, issues: [] };
  for (const t of list(trades)) {
    const symbol = text(t.tradingSymbol);
    if (!/^(NSE|BSE)$/.test(text(t.exchange)) || parseInstrument(symbol)) {
      out.derivatives++;
      continue;
    }
    const side = parseSide(text(t.side));
    const [qty, price] = [Number(t.qty), Number(t.price)];
    if (side && qty > 0 && price > 0) out.trades.push({ symbol: cleanSymbol(symbol), isin: "", side, qty, price, date: parseDateTime(text(t.tradedAt))?.date ?? today, charges: 0, stt: 0, source });
  }
  for (const h of list(holdings)) {
    const [qty, price] = [Number(h.qty ?? h.totalQty), Number(h.avgPrice ?? h.avgCostPrice)];
    if (qty > 0 && price >= 0) out.holdings.push({ symbol: cleanSymbol(text(h.tradingSymbol)), isin: text(h.isin), qty, price });
  }
  return out;
}

/** The ISIN names the stock for sure; file symbols can be old, or only a company name. */
export function withSymbols<T extends { symbol: string; isin: string }>(rows: T[], info: InfoMap): { rows: T[]; unknown: string[] } {
  const byIsin = new Map([...info.values()].map((s) => [s.isin, s.symbol]));
  const unknown = new Set<string>();
  const named = rows.map((r) => {
    const symbol = byIsin.get(r.isin) ?? r.symbol;
    if (!info.has(symbol)) unknown.add(symbol || r.isin);
    return { ...r, symbol: symbol || r.isin };
  });
  return { rows: named, unknown: [...unknown] };
}

export function heldOn(p: Portfolio, symbol: string, info: InfoMap, day: string): number {
  return buildLedger([{ ...p, txns: p.txns.filter((t) => t.symbol === symbol && t.date <= day) }], info, day).lots.reduce((a, l) => a + l.qty, 0);
}

export interface Added {
  portfolio: Portfolio;
  added: number;
  known: number;
  /** Stocks of which the broker has fewer shares than the portfolio: a sale is missing. */
  fewer: string[];
}

/**
 * Adds trades. Shares that came from a holdings list stand for purchases nobody had a date for; when the real
 * trades arrive, only what they leave unexplained stays.
 */
export function addTrades(p: Portfolio, trades: TradeRow[], info: InfoMap): Added {
  const symbols = new Set(trades.map((t) => t.symbol));
  const open = p.txns.filter((t) => t.dateUnknown && symbols.has(t.symbol)).sort((a, b) => a.date.localeCompare(b.date));
  const { txns, added, known } = mergeTxns(p.txns.filter((t) => !open.includes(t)), trades.map(({ isin: _isin, ...t }) => t));
  const next = { ...p, txns };
  for (const u of open) {
    const missing = heldOn(p, u.symbol, info, u.date) - heldOn(next, u.symbol, info, u.date);
    if (missing > 1e-6) next.txns = [...next.txns, { ...u, qty: Math.min(u.qty, missing) }];
  }
  return { portfolio: next, added, known, fewer: [] };
}

/** Adds what a holdings list has more than the portfolio, as shares with an unknown purchase date. */
export function addHoldings(p: Portfolio, rows: HoldingRow[], info: InfoMap, today: string, source: string): Added {
  const sum = new Map<string, HoldingRow>();
  for (const r of rows) {
    const s = sum.get(r.symbol);
    sum.set(r.symbol, s ? { ...s, qty: s.qty + r.qty, price: (s.price * s.qty + r.price * r.qty) / (s.qty + r.qty) } : r);
  }
  const fewer: string[] = [];
  const fresh: NewTxn[] = [];
  let txns = p.txns;
  for (const r of sum.values()) {
    const lots = buildLedger([{ ...p, txns: p.txns.filter((t) => t.symbol === r.symbol && t.date <= today) }], info, today).lots;
    const more = r.qty - lots.reduce((a, l) => a + l.qty, 0);
    // The list has the average of all shares; what the known trades cost is taken out.
    const paid = (r.qty * r.price - lots.reduce((a, l) => a + l.qty * l.price, 0)) / more;
    if (more > 1e-6) fresh.push({ symbol: r.symbol, side: "BUY", qty: more, price: paid >= 0 ? paid : r.price, date: today, statedOn: today, dateUnknown: true, charges: 0, stt: 0, source });
    else if (more < -1e-6) {
      // Shares without a date were a stopgap: real trades or a bonus now explain a part of them.
      let over = -more;
      txns = txns.flatMap((t) => {
        if (!t.dateUnknown || t.symbol !== r.symbol || over <= 1e-6) return [t];
        const cut = Math.min(over, t.qty);
        over -= cut;
        return t.qty - cut > 1e-6 ? [{ ...t, qty: t.qty - cut }] : [];
      });
      if (over > 1e-6) fewer.push(r.symbol);
    }
  }
  const m = mergeTxns(txns, fresh);
  return { portfolio: { ...p, txns: m.txns }, added: m.added, known: sum.size - fresh.length - fewer.length, fewer };
}
