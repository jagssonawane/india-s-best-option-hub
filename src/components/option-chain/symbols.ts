/**
 * F&O symbol catalogue for the chain's symbol picker.
 * The groups are data (symbolCategories.json), the offline seed. Underlyings NSE adds later show under
 * "Other F&O indices" / "Other F&O stocks" when the dashboard's "Refresh F&O list" fetches NSE's file
 * (src/lib/fnoUniverse.ts), and ones NSE has dropped disappear from the picker the same way, so only the
 * grouping needs hand edits. Renamed contracts are
 * mapped below (ADANITRANS → ADANIENSOL, ZOMATO → ETERNAL, TATAMOTORS → TMPV after the 2025 demerger,
 * LTIM → LTM).
 */
import { CONTRACT_SPECS, getContractSpec } from "@/lib/options";
import categories from "./symbolCategories.json";

export interface SymbolOption {
  label: string;
  value: string;
}

export interface SymbolCategory {
  label: string;
  symbols: SymbolOption[];
}

type RawSymbol = string | SymbolOption;

/** Picker groups, shipped as data (symbolCategories.json). A bare string is a symbol whose label is itself. */
export const SYMBOL_CATEGORIES: SymbolCategory[] = (categories as Array<{ label: string; symbols: RawSymbol[] }>).map((c) => ({
  label: c.label,
  symbols: c.symbols.map((s) => (typeof s === "string" ? { label: s, value: s } : s)),
}));

export const ALL_SYMBOLS: SymbolOption[] = (() => {
  const seen = new Set<string>();
  const out: SymbolOption[] = [];
  for (const c of SYMBOL_CATEGORIES) for (const s of c.symbols) if (!seen.has(s.value)) { seen.add(s.value); out.push(s); }
  return out;
})();

/** Accepts old or renamed tickers from links ("ZOMATO" → "ETERNAL"). */
const RENAMES: Record<string, string> = { ZOMATO: "ETERNAL", ADANITRANS: "ADANIENSOL", TATAMOTORS: "TMPV", LTIM: "LTM" };

export function canonicalSymbol(input: string | null | undefined): string {
  const up = (input ?? "").trim().toUpperCase();
  if (!up) return "NIFTY";
  return RENAMES[up] ?? up;
}

/** NSE indices and stocks the latest NSE list no longer has. Hidden and unknown, but their specs stay for old lot-size lookups. */
let delisted: ReadonlySet<string> = new Set();

/**
 * Work out which NSE indices and stocks were dropped, given the symbols in NSE's current lot-size file.
 * BSE indices are never dropped (they are not in NSE's file), and NSE indices only when `judgeIndices` says the
 * file has an index block. A file missing over a quarter of what we know is a partial download: it hides
 * nothing. Replaces the previous result, so a symbol that comes back reappears.
 */
export function setListedFnoSymbols(listed: Set<string>, judgeIndices = true): void {
  const known = new Set<string>();
  for (const c of SYMBOL_CATEGORIES) for (const s of c.symbols) known.add(s.value);
  for (const s of Object.values(CONTRACT_SPECS)) known.add(s.symbol);
  const judged = [...known].filter((sym) => {
    const spec = getContractSpec(sym);
    return spec?.kind === "INDEX" ? judgeIndices && spec.exchange === "NSE" : true;
  });
  const gone = judged.filter((sym) => !listed.has(sym));
  delisted = gone.length <= judged.length / 4 ? new Set(gone) : new Set();
}

/** True for an index or stock in the F&O universe (static catalogue or contract specs loaded from the proxy). */
export function isKnownFnoSymbol(symbol: string): boolean {
  return !delisted.has(symbol) && (ALL_SYMBOLS.some((s) => s.value === symbol) || !!getContractSpec(symbol));
}

/**
 * Resolve a ?symbol= from a link. A known F&O underlying (after renames) is used as is; anything
 * else falls back to NIFTY and is returned as `unknown`, so the page can say so instead of building a
 * convincing sample chain for a symbol that has no options.
 */
export function resolveFnoSymbol(input: string | null | undefined, fallback = "NIFTY"): { symbol: string; unknown: string | null } {
  const raw = (input ?? "").trim();
  if (!raw) return { symbol: fallback, unknown: null };
  const symbol = canonicalSymbol(raw);
  return isKnownFnoSymbol(symbol) ? { symbol, unknown: null } : { symbol: fallback, unknown: symbol.slice(0, 24) };
}

/** Catalogue plus any index or stock registered at runtime (fnoUniverse.ts) that the static list lacks, minus dropped ones. */
export function getSymbolCategories(): SymbolCategory[] {
  const listed = new Set(ALL_SYMBOLS.map((s) => s.value));
  const extra = (kind: "INDEX" | "STOCK", label: string) => {
    const symbols = Object.values(CONTRACT_SPECS)
      .filter((s) => s.kind === kind && !listed.has(s.symbol) && !delisted.has(s.symbol))
      .map((s) => ({ label: s.symbol, value: s.symbol }))
      .sort((a, b) => a.value.localeCompare(b.value));
    return symbols.length ? [{ label, symbols }] : [];
  };
  const base = delisted.size
    ? SYMBOL_CATEGORIES.map((c) => ({ ...c, symbols: c.symbols.filter((s) => !delisted.has(s.value)) })).filter((c) => c.symbols.length)
    : SYMBOL_CATEGORIES;
  return [...base, ...extra("INDEX", "Other F&O indices"), ...extra("STOCK", "Other F&O stocks")];
}

export function filterSymbols(query: string): SymbolCategory[] {
  const all = getSymbolCategories();
  if (!query) return all;
  const q = query.trim().toUpperCase();
  return all.map((c) => ({
    ...c,
    symbols: c.symbols.filter((s) => s.value.includes(q) || s.label.toUpperCase().includes(q)),
  })).filter((c) => c.symbols.length > 0);
}
