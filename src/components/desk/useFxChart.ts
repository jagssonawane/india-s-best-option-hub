import { useEffect } from "react";
import { useDesk, type FxChart, type FxChartTf, type FxLive } from "@/lib/desk/api";

export const CHART_TFS = [{ value: "1m", label: "1m" }, { value: "5m", label: "5m" }, { value: "15m", label: "15m" }, { value: "60m", label: "1H" }, { value: "4h", label: "4H" }, { value: "1d", label: "1D" }] as const;
export const clock = (t: number | string) => new Date(Number(t) * 1000).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
export const OLD: Record<string, string> = {
  "mt5-bridge-off": "the MetaTrader daemon is not running, so they are not refreshing",
  "mt5-closed": "MetaTrader is closed, so they are not refreshing",
  "mt5-not-set-up": "the MetaTrader reader is not installed, so they are not refreshing",
  "mt5-no-answer": "MetaTrader is not answering, trying again",
};
export const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

/** Candles of the pair on screen with the newest price from MetaTrader. */
export function useFxChart(sym: string | undefined, tf: FxChartTf | "1d") {
  // Each refresh copies this pair's candles again and reads its order blocks, gaps and structure from them.
  const every = tf === "1m" ? 10_000 : 30_000;
  const q = useDesk<FxChart>("fx/chart", { sym, tf }, { enabled: !!sym, every });
  const d = q.data;
  // The price itself comes from MetaTrader's memory, so it can be asked for every 2 seconds while the chart is open.
  const l = useDesk<FxLive>("fx/live", { sym, tf }, { enabled: !!sym && !!d, every: (x) => (!x || x.reason ? 30_000 : 2000) });
  const tick = l.data && !l.data.reason && l.data.bid !== null && l.data.ask !== null ? { ...l.data, bid: l.data.bid, ask: l.data.ask } : null;
  const bar = tick?.candles[tick.candles.length - 1] ?? null;
  const newest = d?.candles[d.candles.length - 1]?.time ?? 0;
  const { refetch } = q;
  // A new candle began: read the finished one and its levels again now.
  useEffect(() => {
    if (newest && bar && bar.time > newest) void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bar?.time]);
  return { q, d, tick, bar, price: tick?.bid ?? d?.ltp, moving: !!tick?.at && Date.now() / 1000 - tick.at < 120, every };
}
