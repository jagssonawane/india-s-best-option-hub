import { useMemo } from "react";
import { useSeries } from "@/lib/stockScan/useSeries";
import { STATIC_FNO_STOCKS } from "@/lib/screener/universe";
import { DAILY_LOOKBACK_DAYS } from "@/lib/stockScan/candles";
import { addCalendarDays, getMarketSession, isTradingDay, istDateString, nowIST, tradingDayOnOrBefore } from "@/lib/options";
import type { SmLive } from "@/lib/swing/api";
import { withFlow } from "@/lib/swing/flow";

// The same request as the NK F&O Screener's, so the two pages share one download.
const ALL = ["NIFTY", ...STATIC_FNO_STOCKS];
const REFRESH_MS = 5 * 60_000;

/** Today's session, or before 09:20 and on days without one the last. */
function sessionDay(): string {
  const { date, hh, mm } = nowIST();
  return isTradingDay(date) && hh * 60 + mm >= 560 ? date : tradingDayOnOrBefore(addCalendarDays(date, -1));
}

/** Adds the traded volume of 5-minute candles to the board: the live feed has prices only. */
export function useVolumeFlow(board: SmLive | undefined) {
  const day = sessionDay();
  const live = day === nowIST().date && getMarketSession() === "open";
  const candles = useSeries({ symbols: ALL, interval: "5", from: day, to: day, refetchMs: live ? REFRESH_MS : false });
  // Only for "× a normal day", so it comes second.
  const daily = useSeries({ symbols: ALL, interval: "D", from: addCalendarDays(istDateString(), -DAILY_LOOKBACK_DAYS), enabled: !!candles.data && candles.data.source !== "sample" });
  // Invented sample volume must not be drawn over real prices.
  const real = candles.data && candles.data.source !== "sample" ? candles.data.series : null;
  const usual = daily.data?.source !== "sample" ? daily.data?.series : undefined;
  const data = useMemo(() => (board && real ? withFlow(board, real, usual) : board), [board, real, usual]);
  return { data, day, loading: candles.isPending, progress: candles.progress };
}
