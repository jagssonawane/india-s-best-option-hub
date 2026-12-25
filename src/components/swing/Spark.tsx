import { cn } from "@/lib/utils";

/** The last 60 closes as a bare line, coloured by where they ended. */
export function Spark({ values, label }: { values: readonly number[]; label: string }) {
  if (values.length < 2) return null;
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 78 + 1).toFixed(1)},${(22 - ((v - lo) / (hi - lo || 1)) * 20).toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 80 24" className={cn("h-6 w-20", values[values.length - 1] >= values[0] ? "text-bullish" : "text-bearish")} role="img" aria-label={label}>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
