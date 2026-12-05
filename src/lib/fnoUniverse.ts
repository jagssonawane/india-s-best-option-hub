/**
 * The live F&O universe. The built-in specs (options/data/contractSpecs.json) and picker groups
 * (option-chain/symbolCategories.json) are the offline seed. NSE's lot-size file lists every F&O index and
 * stock; the proxy serves it at /api/x/fno-universe. It changes a few times a year, so nothing polls it: the
 * list loads once per page load, and the dashboard's "Refresh F&O list" button fetches NSE's file again
 * (refreshFnoList). This applies it on top of the seed:
 *   - an index or stock the seed lacks is added (under "Other F&O indices" / "Other F&O stocks");
 *   - a lot size that differs from what the seed resolves for that month is registered with the month it
 *     starts in, so older expiries keep their old lot (registerContractSpecs keeps the history);
 *   - an NSE index or stock the file no longer lists is hidden from the picker and treated as unknown
 *     (symbols.ts keeps its spec, so old lot sizes still resolve).
 */
import { useEffect, useSyncExternalStore } from "react";
import { getContractSpec, getLotSize, registerContractSpecs } from "@/lib/options";
import { proxyGet } from "@/lib/api/proxyClient";
import { setListedFnoSymbols } from "@/components/option-chain/symbols";

export interface UniverseRow {
  symbol: string;
  underlying?: string;
  /** From the block of NSE's file the row sits in. Absent if the file's layout was not recognised. */
  kind?: "INDEX" | "STOCK";
  /** One lot size per listed expiry month, nearest first ("DEC-26"). */
  byMonth: Array<{ month: string; lotSize: number }>;
}

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/** "DEC-26" → "2026-12". */
function monthKey(label: string): string | null {
  const m = /^([A-Z]{3})-(\d{2})$/.exec(label.trim().toUpperCase());
  const i = m ? MONTHS.indexOf(m[1]) : -1;
  return m && i >= 0 ? `20${m[2]}-${String(i + 1).padStart(2, "0")}` : null;
}

/** Add new underlyings, register lot-size revisions and hide dropped ones. Safe to repeat. */
export function applyFnoUniverse(rows: UniverseRow[]): void {
  for (const r of rows) {
    const symbol = r?.symbol;
    if (!symbol || !Array.isArray(r.byMonth)) continue;
    for (const { month, lotSize } of r.byMonth) {
      const ym = monthKey(month);
      if (!ym || !(lotSize > 0)) continue;
      const known = getContractSpec(symbol);
      // The 15th sits inside the month's expiry window, whichever weekday NSE picks.
      if (known && getLotSize(symbol, `${ym}-15`) === lotSize) continue;
      registerContractSpecs([{ symbol, lotSize, effectiveFrom: `${ym}-01`, ...(known ? {} : { kind: r.kind ?? ("STOCK" as const), name: r.underlying }) }]);
    }
  }
  // Indices are only judged when the file said which rows are indices; otherwise a layout change could hide them all.
  setListedFnoSymbols(new Set(rows.map((r) => r?.symbol)), rows.some((r) => r?.kind === "INDEX"));
}

async function fetchUniverse(refresh: boolean): Promise<{ rows: UniverseRow[]; asOf: number }> {
  // A refresh makes the proxy download NSE's file, which can take its full 30 s.
  const env = await proxyGet<UniverseRow[]>("/api/x/fno-universe", refresh ? { refresh: "1" } : undefined, { timeoutMs: refresh ? 45000 : 20000 });
  if (!Array.isArray(env.data) || env.data.length === 0) throw new Error(env.meta.reason ? `No F&O list from the proxy (${env.meta.reason})` : "No F&O list from the proxy");
  return { rows: env.data, asOf: env.meta.asOf };
}

interface UniverseState {
  /** The first load finished, successfully or not. */
  settled: boolean;
  /** When the saved list was fetched from NSE (ms), 0 until one has loaded. */
  asOf: number;
}

let state: UniverseState = { settled: false, asOf: 0 };
let symbols = new Set<string>(); // what the last applied list contained
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();
const publish = (next: UniverseState) => {
  state = next;
  listeners.forEach((l) => l());
};

function apply(rows: UniverseRow[], asOf: number): void {
  applyFnoUniverse(rows);
  symbols = new Set(rows.map((r) => r.symbol));
  publish({ settled: true, asOf });
}

export async function loadFnoUniverse(): Promise<void> {
  const { rows, asOf } = await fetchUniverse(false);
  apply(rows, asOf);
}

export interface RefreshResult {
  total: number;
  /** Symbols in NSE's file that the page had not loaded before (empty when nothing was loaded before). */
  added: string[];
  /** Symbols that were loaded and are no longer in NSE's file. */
  removed: string[];
  asOf: number;
}

/** Fetch NSE's file again and apply it. Throws when the proxy or NSE cannot be reached; the list on screen stays as it was. */
export async function refreshFnoList(): Promise<RefreshResult> {
  const { rows, asOf } = await fetchUniverse(true);
  const before = symbols;
  const now = new Set(rows.map((r) => r.symbol));
  apply(rows, asOf);
  return {
    total: now.size,
    added: before.size ? [...now].filter((s) => !before.has(s)) : [],
    removed: [...before].filter((s) => !now.has(s)),
    asOf,
  };
}

function ensureLoaded(): void {
  if (state.settled || inflight) return;
  inflight = loadFnoUniverse()
    .catch(() => undefined) // offline or blocked: the built-in seed still works
    .then(() => {
      inflight = null;
      if (!state.settled) publish({ ...state, settled: true });
    });
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const snapshot = () => state;

/**
 * Starts the load (once) and re-renders the caller when it ends or the list is refreshed. `settled` is false
 * until the first load ends: pages use it to avoid calling a symbol unknown while the list is on its way.
 */
export function useFnoUniverse(): UniverseState {
  useEffect(ensureLoaded, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
