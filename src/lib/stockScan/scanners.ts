/** Daily stock scanners: conditions over the snapshot fields, the built-in set, and saved custom ones. */
import type { FlagKey, NumberKey, StockSnapshot } from "./snapshot";

export interface FieldDef<K extends string> {
  key: K;
  label: string;
  unit?: string;
}

export const NUMBER_FIELDS: ReadonlyArray<FieldDef<NumberKey>> = [
  { key: "price", label: "Price", unit: "₹" },
  { key: "change_pct", label: "Change", unit: "%" },
  { key: "gap_pct", label: "Opening gap", unit: "%" },
  { key: "volume", label: "Volume" },
  { key: "rel_volume", label: "Relative volume (10-day)", unit: "×" },
  { key: "traded_cr", label: "Traded value", unit: "Cr" },
  { key: "range_atr", label: "Day's range ÷ ATR 14", unit: "×" },
  { key: "rsi14", label: "RSI 14" },
  { key: "strength", label: "Strength" },
  { key: "rating", label: "Rating" },
  { key: "below_52w_pct", label: "From 52W high", unit: "%" },
  { key: "above_sma200_pct", label: "From 200-day average", unit: "%" },
];
export const FLAG_FIELDS: ReadonlyArray<FieldDef<FlagKey>> = [
  { key: "closed_up", label: "Closed up" },
  { key: "new_record_high", label: "Record high (stored history)" },
  { key: "new_52w_high", label: "52W high" },
  { key: "new_6m_high", label: "6M high" },
  { key: "new_3m_high", label: "3M high" },
  { key: "coiled", label: "Coiled under a high" },
  { key: "failed_breakout", label: "Failed breakout" },
  { key: "uptrend", label: "Uptrend (close > EMA 20 > EMA 50)" },
  { key: "downtrend", label: "Downtrend (close < EMA 20 < EMA 50)" },
  { key: "ema_cross_up", label: "EMA 9/21 cross up" },
  { key: "ema_cross_down", label: "EMA 9/21 cross down" },
  { key: "macd_bullish", label: "MACD bullish" },
  { key: "macd_cross_up", label: "MACD cross up" },
  { key: "inside_bar", label: "Inside bar" },
  { key: "doji", label: "Doji" },
];
const NUMBER_KEYS = new Set<string>(NUMBER_FIELDS.map((f) => f.key));
const FLAG_KEYS = new Set<string>(FLAG_FIELDS.map((f) => f.key));
export const isFlag = (key: string): key is FlagKey => FLAG_KEYS.has(key);

export interface Condition {
  field: NumberKey | FlagKey;
  min?: number;
  max?: number;
}

export interface StockScanner {
  id: string;
  name: string;
  description: string;
  conditions: Condition[];
  match: "all" | "any";
  sort: NumberKey;
  desc: boolean;
}

const built = (
  id: string,
  name: string,
  description: string,
  conditions: Condition[],
  sort: NumberKey = "change_pct",
  desc = true,
): StockScanner => ({
  id,
  name,
  description,
  conditions,
  match: "all",
  sort,
  desc,
});

export const BUILT_IN_SCANNERS: readonly StockScanner[] = [
  built(
    "volume-surge",
    "Volume surge",
    "Volume at least 2× its 10-day average",
    [{ field: "rel_volume", min: 2 }],
    "rel_volume",
  ),
  built("gap-up", "Gap up", "Opened at least 2% above the previous close", [{ field: "gap_pct", min: 2 }], "gap_pct"),
  built(
    "gap-down",
    "Gap down",
    "Opened at least 2% below the previous close",
    [{ field: "gap_pct", max: -2 }],
    "gap_pct",
    false,
  ),
  built(
    "range-expansion",
    "Range expansion",
    "Day's range at least 1.5× the 14-day ATR",
    [{ field: "range_atr", min: 1.5 }],
    "range_atr",
  ),
  built(
    "record-high",
    "Record high",
    "Highest in the stored two years or more, closed up",
    [{ field: "new_record_high" }],
    "strength",
  ),
  built("52w-high", "52W high", "New 52-week high, closed up", [{ field: "new_52w_high" }], "strength"),
  built("6m-high", "6M high", "New 6-month high, closed up", [{ field: "new_6m_high" }], "strength"),
  built("coiled-spring", "Coiled spring", "Quiet days within 3% of a high", [{ field: "coiled" }], "rating"),
  built(
    "failed-breakout",
    "Failed breakout",
    "Touched a high and fell back",
    [{ field: "failed_breakout" }],
    "change_pct",
    false,
  ),
  built(
    "momentum-leaders",
    "Momentum leaders",
    "Uptrend, RSI 55 or more, rating 75 or more",
    [{ field: "uptrend" }, { field: "rsi14", min: 55 }, { field: "rating", min: 75 }],
    "rating",
  ),
  built(
    "ema-cross",
    "EMA 9/21 cross up",
    "Fast average crossed above the slow one on daily candles",
    [{ field: "ema_cross_up" }],
    "strength",
  ),
  built("rsi-overbought", "RSI overbought", "RSI 14 at 70 or more", [{ field: "rsi14", min: 70 }], "rsi14"),
  built("rsi-oversold", "RSI oversold", "RSI 14 at 30 or less", [{ field: "rsi14", max: 30 }], "rsi14", false),
];

export function matches(scanner: StockScanner, s: StockSnapshot): boolean {
  if (scanner.conditions.length === 0) return true;
  const test = (c: Condition) => {
    if (isFlag(c.field)) return s.flags[c.field];
    const v = s.values[c.field];
    return v !== null && (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max);
  };
  return scanner.match === "any" ? scanner.conditions.some(test) : scanner.conditions.every(test);
}

/** Matching rows in the scanner's order; rows without the sort value go last. */
export function select(scanner: StockScanner, rows: readonly StockSnapshot[]): StockSnapshot[] {
  const dir = scanner.desc ? -1 : 1;
  return rows
    .filter((r) => matches(scanner, r))
    .sort((a, b) => {
      const x = a.values[scanner.sort];
      const y = b.values[scanner.sort];
      if (x === null || y === null) return x === y ? a.symbol.localeCompare(b.symbol) : x === null ? 1 : -1;
      return (x - y) * dir || a.symbol.localeCompare(b.symbol);
    });
}

// ── Saved scanners (this browser) ──

export const MAX_SAVED = 100;
const MAX_CONDITIONS = 25;
const STORAGE_KEY = "mc_stock_scanners_v1";

/** Validate a scanner from the editor or from storage. Returns the clean scanner or a message. */
export function parseScanner(raw: unknown): StockScanner | string {
  if (!raw || typeof raw !== "object") return "The scanner is not valid.";
  const r = raw as Partial<StockScanner>;
  const name = String(r.name ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (!name) return "Give the scanner a name.";
  if (name.length > 60) return "The name can have at most 60 characters.";
  if (!Array.isArray(r.conditions) || r.conditions.length === 0) return "Add at least one filter.";
  if (r.conditions.length > MAX_CONDITIONS) return `A scanner has at most ${MAX_CONDITIONS} filters.`;
  const conditions: Condition[] = [];
  for (const c of r.conditions) {
    const field = String(c?.field ?? "");
    if (conditions.some((x) => x.field === field)) return "Each filter can be used once.";
    if (isFlag(field)) {
      conditions.push({ field });
      continue;
    }
    if (!NUMBER_KEYS.has(field)) return "Unknown filter.";
    const { min, max } = c;
    if ((min !== undefined && !Number.isFinite(min)) || (max !== undefined && !Number.isFinite(max)))
      return "Filter limits must be numbers.";
    if (min === undefined && max === undefined) return "A number filter needs a minimum or a maximum.";
    if (min !== undefined && max !== undefined && min > max) return "A filter's minimum is above its maximum.";
    conditions.push({
      field: field as NumberKey,
      ...(min === undefined ? {} : { min }),
      ...(max === undefined ? {} : { max }),
    });
  }
  return {
    id: String(r.id ?? "") || `custom-${Date.now().toString(36)}`,
    name,
    description: String(r.description ?? "")
      .trim()
      .slice(0, 200),
    conditions,
    match: r.match === "any" ? "any" : "all",
    sort: NUMBER_KEYS.has(String(r.sort)) ? (r.sort as NumberKey) : "change_pct",
    desc: r.desc !== false,
  };
}

export function loadScanners(): StockScanner[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(raw)
      ? raw
          .map(parseScanner)
          .filter((s): s is StockScanner => typeof s !== "string")
          .slice(0, MAX_SAVED)
      : [];
  } catch {
    return [];
  }
}

/** False when the browser refused to store them, so the caller can say so. */
export function saveScanners(list: readonly StockScanner[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, MAX_SAVED)));
    return true;
  } catch {
    return false;
  }
}
