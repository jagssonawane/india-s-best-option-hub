/** Equity portfolios, kept in this browser. Quantities and prices are as they were traded; splits are applied when read (ledger.ts). */
import { isValidIsoDate } from "@/lib/options";
import { hashId53 } from "@/lib/journal/parsers/engine";

export const PORTFOLIO_KEY = "mc_portfolios_v1";

export interface Txn {
  id: string;
  symbol: string;
  side: "BUY" | "SELL";
  qty: number;
  price: number;
  /** IST trade date. */
  date: string;
  /** Brokerage and other charges that lower the gain, in rupees. Not STT, which the law does not let you deduct. */
  charges: number;
  stt: number;
  source: string;
  /** From a holdings list: the date is the day it was read, not the day it was bought. */
  dateUnknown?: boolean;
  /** Quantity and price are as of this day, so earlier splits are already in them. */
  statedOn?: string;
}

export interface Portfolio {
  id: string;
  name: string;
  txns: Txn[];
  /** "SYMBOL|day" → how a split-like event is taxed, when it is not the guess of ledger.ts. */
  events: Record<string, "bonus" | "split">;
}

export interface PortfolioState {
  version: 1;
  portfolios: Portfolio[];
  /** A portfolio id, or "all". */
  active: string;
  /** Income tax slab for dividends, in percent. */
  slab?: number;
}

const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
// Not randomUUID: browsers offer it only on localhost and https, not to a phone on the home network.
export const newId = () => crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, "0");
export const emptyPortfolios = (): PortfolioState => ({ version: 1, portfolios: [{ id: "main", name: "My portfolio", txns: [], events: {} }], active: "main" });

function readTxn(x: Partial<Txn> | null): Txn | null {
  if (!x || typeof x.id !== "string" || typeof x.symbol !== "string" || !x.symbol || (x.side !== "BUY" && x.side !== "SELL")) return null;
  if (!isNum(x.qty) || x.qty <= 0 || !isNum(x.price) || x.price < 0 || typeof x.date !== "string" || !isValidIsoDate(x.date)) return null;
  return {
    id: x.id, symbol: x.symbol, side: x.side, qty: x.qty, price: x.price, date: x.date,
    charges: isNum(x.charges) ? x.charges : 0, stt: isNum(x.stt) ? x.stt : 0, source: typeof x.source === "string" ? x.source : "",
    ...(x.dateUnknown ? { dateUnknown: true } : {}), ...(typeof x.statedOn === "string" && isValidIsoDate(x.statedOn) ? { statedOn: x.statedOn } : {}),
  };
}

/** Null when the text is not a saved set of portfolios. */
export function parsePortfolios(raw: string | null): PortfolioState | null {
  try {
    const o = JSON.parse(raw ?? "") as Partial<PortfolioState>;
    if (o?.version !== 1 || !Array.isArray(o.portfolios)) return null;
    const portfolios = o.portfolios.filter((p) => p && typeof p.id === "string" && typeof p.name === "string").map((p) => ({
      id: p.id, name: p.name.slice(0, 60), txns: (Array.isArray(p.txns) ? p.txns : []).map(readTxn).filter((t) => t !== null),
      events: Object.fromEntries(Object.entries(p.events ?? {}).filter(([, v]) => v === "bonus" || v === "split")),
    }));
    if (!portfolios.length) return null;
    return { version: 1, portfolios, active: o.active === "all" || portfolios.some((p) => p.id === o.active) ? (o.active as string) : portfolios[0].id, ...(isNum(o.slab) && o.slab >= 0 && o.slab <= 30 ? { slab: o.slab } : {}) };
  } catch {
    return null;
  }
}

/** Reads a saved value. One that cannot be read is put aside, so that the next save does not destroy it. */
export function loadSaved<T>(key: string, parse: (raw: string | null) => T | null): T | null {
  try {
    const raw = localStorage.getItem(key);
    const value = parse(raw);
    if (raw && !value) localStorage.setItem(`${key}_unreadable`, raw);
    return value;
  } catch {
    return null;
  }
}
export const loadPortfolios = (): PortfolioState => loadSaved(PORTFOLIO_KEY, parsePortfolios) ?? emptyPortfolios();

export function savePortfolios(s: PortfolioState): boolean {
  try {
    localStorage.setItem(PORTFOLIO_KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}

export type NewTxn = Omit<Txn, "id">;
const contentKey = (t: NewTxn) => [t.symbol, t.date, t.side, t.qty, t.price].join("|");

/**
 * Adds what is not there yet. Trades are compared by content, not by the broker's id, so a file and a direct
 * sync of the same trades do not count twice; two equal fills in one file are two trades.
 */
export function mergeTxns(current: Txn[], incoming: NewTxn[]): { txns: Txn[]; added: number; known: number } {
  const have = new Map<string, number>();
  for (const t of current) have.set(contentKey(t), (have.get(contentKey(t)) ?? 0) + 1);
  const ids = new Set(current.map((t) => t.id));
  const seen = new Map<string, number>();
  const txns = [...current];
  for (const t of incoming) {
    const key = contentKey(t);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n <= (have.get(key) ?? 0)) continue;
    let id = hashId53(`${key}#${n}`);
    while (ids.has(id)) id += "x"; // an edited trade kept its first id
    ids.add(id);
    txns.push({ ...t, id });
  }
  const added = txns.length - current.length;
  return { txns, added, known: incoming.length - added };
}
