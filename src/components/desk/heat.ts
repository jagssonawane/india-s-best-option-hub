import type { CSSProperties } from "react";

/** Background of a heatmap cell: green up, red down, at full strength from `most` on. The text keeps the normal ink. */
export function heat(v: number | null | undefined, most: number): CSSProperties | undefined {
  if (v === null || v === undefined || !most) return undefined;
  const share = Math.min(1, Math.abs(v) / most);
  return { backgroundColor: `hsl(var(--${v >= 0 ? "bullish" : "bearish"}) / ${(0.05 + share * 0.33).toFixed(2)})` };
}

/** The scale of a column: its 90th percentile, so that one extreme value does not wash out the rest. */
export function scaleOf(values: readonly (number | null | undefined)[]): number {
  const s = values.filter((v): v is number => typeof v === "number").map(Math.abs).sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) * 0.9)] ?? 0;
}
