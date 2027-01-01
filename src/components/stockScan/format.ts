/** Formatting, sorting and CSV helpers of the scanner and rotation pages. */
import { MINUS, formatNumberIN, formatPct } from "@/lib/options";
import type { IntradayStatus } from "../../../server/engine/shared/intradayScan.mjs";

export const PANEL = "rounded-tile border border-separator bg-card shadow-card";

/** What the intraday scans call each state. */
export const SCAN_STATUS: Record<
  IntradayStatus,
  { label: string; variant: "bullish" | "bearish" | "info" | "warning" | "neutral" }
> = {
  candidate: { label: "Candidate", variant: "neutral" },
  watching: { label: "Watching", variant: "info" },
  signal: { label: "Signal", variant: "warning" },
  target: { label: "Target reached", variant: "bullish" },
  stopped: { label: "Stopped", variant: "bearish" },
  skipped: { label: "Skipped", variant: "neutral" },
  closed: { label: "Closed 15:15", variant: "neutral" },
  invalid: { label: "Invalid", variant: "neutral" },
  no_signal: { label: "No signal", variant: "neutral" },
};

export const toneOf = (v: number | null | undefined) =>
  !v ? "text-muted-foreground" : v > 0 ? "text-bullish" : "text-bearish";
export const pct = (v: number | null | undefined, decimals = 2) => formatPct(v ?? NaN, { decimals, signed: true });
export const num = (v: number | null | undefined, decimals = 2) => formatNumberIN(v ?? NaN, decimals);
export const rupees = (v: number) => `${v < 0 ? MINUS : "+"}₹${formatNumberIN(Math.abs(v), 0)}`;

export interface Sort<K extends string> {
  key: K;
  desc: boolean;
}

/** Nulls always last, whichever way the column is sorted. */
export function sortRows<T, K extends string>(
  rows: readonly T[],
  sort: Sort<K>,
  value: (row: T, key: K) => number | string | null,
): T[] {
  return [...rows].sort((a, b) => {
    const x = value(a, sort.key);
    const y = value(b, sort.key);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x < y ? -1 : x > y ? 1 : 0) * (sort.desc ? -1 : 1);
  });
}

const cell = (v: string | number | null | undefined) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const toCsv = (
  head: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
) => [head, ...rows].map((r) => r.map(cell).join(",")).join("\n");
