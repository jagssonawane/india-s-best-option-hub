/** The moving averages a strategy's rule reads, so the chart can draw those. */
import { useMemo } from "react";
import { useDesk, type StrategyBook } from "@/lib/desk/api";
import table from "@/lib/chart/strategyAverages.json";

const NONE: string[] = [];
const AVERAGE = /^(ema|sma)(\d+)$/;

/** Such as ["EMA 40", "EMA 75"]. For a strategy of the reader's own they come from its conditions. */
export function useAverages(market: keyof typeof table, name: string | undefined): readonly string[] {
  const known = name ? (table[market] as Record<string, string[]>)[name] : NONE;
  const book = useDesk<StrategyBook>("strategies", undefined, { enabled: !known }).data;
  const own = useMemo(() => {
    const conditions = book?.strategies.find((s) => s.id && s.name === name && s.market === (market === "swing" ? "swing" : "fx"))?.conditions ?? [];
    const found = conditions.flatMap((c) => [c.left, c.right]).flatMap((k) => (typeof k === "string" ? [AVERAGE.exec(k)] : [])).filter((m) => m !== null);
    return [...new Set(found.sort((a, b) => Number(a[2]) - Number(b[2])).map((m) => `${m[1].toUpperCase()} ${m[2]}`))];
  }, [book, name, market]);
  return known ?? own;
}
