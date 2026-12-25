/** State of Zerodha and TradingView for the two "Data sources" lists (dashboard and Broker settings). */
import type { HealthSourceDTO } from "@/lib/types/market";

export interface NamedSourceStatus {
  state: "live" | "idle" | "offline";
  detail: string;
}

const lastCallWorked = (u?: HealthSourceDTO) => !!u?.lastSuccess && u.lastSuccess >= (u.lastFailure ?? 0);

export function zerodhaStatus(o: { hasKeys: boolean; feedConnected: boolean; feedMessage?: string | null; upstream?: HealthSourceDTO }): NamedSourceStatus {
  if (!o.hasKeys) return { state: "offline", detail: "Primary · add Kite API key and access token in Broker settings" };
  if (lastCallWorked(o.upstream) || o.feedConnected)
    return { state: "live", detail: `Primary source${o.feedConnected ? " · index ticks flowing" : ""}` };
  if (o.upstream?.lastFailure) return { state: "offline", detail: o.upstream.lastError || "Zerodha refused the last request" };
  if (o.feedMessage) return { state: "offline", detail: o.feedMessage };
  return { state: "idle", detail: "Primary source · keys saved, no requests yet" };
}

export function tradingViewStatus(upstream?: HealthSourceDTO): NamedSourceStatus {
  if (lastCallWorked(upstream)) return { state: "live", detail: "Scraper running · backup candles, about 15 min late" };
  if (upstream?.lastFailure) return { state: "offline", detail: "The tradingview-scraper container is not answering" };
  return { state: "idle", detail: "Not checked yet" };
}
