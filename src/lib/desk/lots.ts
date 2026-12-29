/** Forex money: the user's lot size, and any price move of a trade in pips and dollars, positive when the trade gains. */
import { useSyncExternalStore } from "react";
import { MINUS } from "@/lib/options";
import type { Trade } from "@/lib/swing/api";

const KEY = "mc_fx_lots_v1";
export const DEFAULT_LOTS = 0.01;
const listeners = new Set<() => void>();
/** For a browser that blocks storage. */
let memory = DEFAULT_LOTS;
export const validLots = (v: number) => v >= 0.01 && v <= 100 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw !== null && validLots(Number(raw)) ? Number(raw) : raw === null ? memory : DEFAULT_LOTS;
  } catch {
    return memory;
  }
}
export function setLots(v: number) {
  try {
    localStorage.setItem(KEY, String(v));
  } catch {
    memory = v;
  }
  for (const l of listeners) l();
}
/** One lot size for all forex pages, kept in this browser. */
export const useLots = () =>
  useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, read);

/** What a pair's prices are worth: the size of a pip, and its dollars on one lot (null while that currency's rate is unknown). */
export interface PipValue {
  pip: number;
  pip_usd: number | null;
}
type Entry = Pick<Trade, "side" | "p_in" | "stop">;

const signed = (v: number, text: string) => `${v < 0 ? MINUS : v > 0 ? "+" : ""}${text}`;
const plain = (v: number, decimals: number) => Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
export const dollars = (v: number) => signed(v, `$${plain(v, 2)}`);
export const pipText = (v: number) => signed(v, `${plain(v, Math.abs(v) < 1000 ? 1 : 0)} pips`);

/** Pips the trade gains when it is closed at `price`: a sale gains when the price falls. */
export const pipsAt = (t: Entry, price: number, pip: number) => ((price - t.p_in) * t.side) / pip;
export const usdOf = (pips: number, pip_usd: number | null | undefined, lots: number) => (pip_usd ? pips * pip_usd * lots : null);
/** The same as a share of the entry price. */
export const pctAt = (t: Entry, price: number) => (price / t.p_in - 1) * 100 * t.side;

/** Words for a trade on the chart. */
export const tradeWords = (v: PipValue, lots: number) => ({
  level: (t: Trade, price: number) => pipText(pipsAt(t, price, v.pip)),
  result: (t: Trade) => {
    const pips = ((t.R ?? 0) * Math.abs(t.p_in - t.stop)) / v.pip;
    const usd = t.usd !== undefined ? t.usd * lots : usdOf(pips, v.pip_usd, lots);
    return usd === null ? pipText(pips) : dollars(usd);
  },
});
