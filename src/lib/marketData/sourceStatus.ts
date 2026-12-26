/** State of Zerodha and TradingView for the two "Data sources" lists (dashboard and Broker settings). */
import { formatTimeIST } from "@/lib/options";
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

export function kiteCliStatus(o: { feedConnected: boolean; upstream?: HealthSourceDTO }): NamedSourceStatus {
  if (lastCallWorked(o.upstream) || o.feedConnected) return { state: "live", detail: `Your live source${o.feedConnected ? " · index ticks flowing" : ""}` };
  if (o.upstream?.lastFailure) return { state: "offline", detail: o.upstream.lastError || "Kite refused the last request" };
  return { state: "idle", detail: "Your live source · no requests yet" };
}

export function tradingViewStatus(upstream?: HealthSourceDTO): NamedSourceStatus {
  if (lastCallWorked(upstream)) return { state: "live", detail: "Scraper running · backup candles, about 15 min late" };
  if (upstream?.lastFailure) return { state: "offline", detail: "The tradingview-scraper container is not answering" };
  return { state: "idle", detail: "Not checked yet" };
}

/** Answer of the proxy's /api/kitecli/status. */
export interface KiteCliStatus {
  running: boolean;
  version: string | null;
  session: { state: "unknown" | "ready" | "signed-out"; reason: string | null };
  /** Requests to Kite since midnight; null from an older service. */
  usage?: { today: number; limit: number; restingUntil: number | null } | null;
}

/** What the user has to do, or null when the service can be used. */
export function kiteCliHelp(s: KiteCliStatus): { text: string; command?: string } | null {
  if (!s.running) return { text: "The Kite service is not running. Start it in the app's folder:", command: "npm run kite" };
  if (s.session.state === "signed-out") return { text: "Signed out. Kite ends every session at about 6:00 in the morning. Sign in again in a terminal:", command: "kite auth login" };
  if (s.usage?.restingUntil) return { text: `Kite is left alone until ${formatTimeIST(s.usage.restingUntil)} because it refused or failed a request. Other sources are used.` };
  if (s.session.state !== "ready") return { text: s.session.reason ?? "Kite is not answering." };
  return null;
}
