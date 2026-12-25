import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { addCalendarDays, istDateString } from "@/lib/options";
import { DAILY_LOOKBACK_DAYS, loadSeries, type ScanInterval } from "./candles";

export interface SeriesRequest {
  symbols: readonly string[];
  interval: ScanInterval;
  from: string;
  to?: string;
  /** Backtest or replay of finished days (see LoadOptions). */
  history?: boolean;
  enabled?: boolean;
  /** Refresh while the market is open (ms). */
  refetchMs?: number | false;
}

/** Candles for a list of symbols, with progress. */
export function useSeries({ symbols, interval, from, to, history = false, enabled = true, refetchMs = false }: SeriesRequest) {
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const query = useQuery({
    queryKey: ["stock-series", interval, from, to ?? "now", history, symbols.join()],
    queryFn: ({ signal }) =>
      loadSeries({ symbols, interval, from, to, history, signal, onProgress: (done, total) => setProgress({ done, total }) }),
    enabled: enabled && symbols.length > 0,
    staleTime: refetchMs ? refetchMs / 2 : 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchInterval: refetchMs,
    refetchOnWindowFocus: false,
    retry: 0,
  });
  return { ...query, progress };
}

/** Two years of daily candles, or more when `since` needs them. */
export function useDailySeries(symbols: readonly string[], since?: string, history = false) {
  const usual = addCalendarDays(istDateString(), -DAILY_LOOKBACK_DAYS);
  return useSeries({ symbols, interval: "D", from: since && since < usual ? since : usual, history });
}
