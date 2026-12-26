/**
 * Pure data-freshness policy for the market-data hooks (src/hooks/useMarketData.ts).
 *
 * Everything here is deterministic and React-free so it can be unit tested: how often each query
 * polls in each market session, how saved IndexedDB prices become an index list, and the
 * SourceMeta stamp every hook result carries.
 */
import { getMarketSession, type MarketSession } from "@/lib/options";
import type { IndexData } from "@/lib/mockData";
import type { PriceSnapshot } from "@/lib/localDatabase";
import type { DataSource, SourceMeta } from "@/lib/types/market";

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;

/** True during the pre-open and normal session (live data can change). */
export function isLiveSession(session: MarketSession = getMarketSession()): boolean {
  return session === "open" || session === "pre-open";
}

/**
 * `refetchInterval` for Indian market data: every `ms` in the session, no polling outside it.
 * DashboardLayout refetches what is on screen when the session starts, which starts the polls again.
 */
export const whileTrading = (ms: number) => (): number | false => (isLiveSession() ? ms : false);

/** Build a SourceMeta stamp; `reason` is only included when non-empty. */
export function meta(source: SourceMeta["source"], asOf: number = Date.now(), stale = false, reason?: string): SourceMeta {
  return reason ? { source, asOf, stale, reason } : { source, asOf, stale };
}

/** Minimal shape of a chain result the polling policy needs. */
export interface ChainPollState {
  isLive?: boolean;
  source?: DataSource | string;
}

/**
 * Option chain polling: 3 s while a live chain streams in session (10 s from the Kite CLI), 15 s when the last answer was a
 * cached chain, 20 s while showing sample data (keep trying a live source) and no polling
 * outside the session (the chain will not change).
 */
export function chainRefetchInterval(data: ChainPollState | undefined, live: boolean = isLiveSession()): number | false {
  if (!live) return false;
  if (data?.isLive) return data.source === "kitecli" ? 10 * SECOND : 3 * SECOND; // its service renews an answer every 8 to 15 s
  if (data?.source === "sample") return 20 * SECOND;
  return 15 * SECOND;
}

/**
 * Summary-tile chains (dashboard KeyMetrics): 30 s while live in session, otherwise the normal chain
 * policy (which is already 15 s or slower). The tiles show PCR and max pain, which do not need the
 * 3 s refresh, and every Dhan chain request shares one 1-per-3-s queue with the page in focus.
 */
export function summaryChainRefetchInterval(data: ChainPollState | undefined, live: boolean = isLiveSession()): number | false {
  const every = chainRefetchInterval(data, live);
  return every && Math.max(30 * SECOND, every);
}

/**
 * Index polling: the WebSocket feed makes polling a slow backstop (2 min); outside the session
 * prices are fixed (no polling); in session 15 s with a live source, 60 s while offline.
 */
export function indicesRefetchInterval(opts: { wsConnected: boolean; live?: boolean; isLive?: boolean }): number | false {
  const live = opts.live ?? isLiveSession();
  if (!live) return false;
  if (opts.wsConnected) return 2 * MINUTE;
  return opts.isLive ? 15 * SECOND : MINUTE;
}

/** VIX, sectors and breadth: 30 s live, 2 min offline or when the WebSocket carries VIX, none after hours. */
export function allIndicesRefetchInterval(opts: { wsConnected: boolean; live?: boolean; isLive?: boolean }): number | false {
  const live = opts.live ?? isLiveSession();
  if (!live) return false;
  if (opts.wsConnected) return 2 * MINUTE;
  return opts.isLive ? 30 * SECOND : 2 * MINUTE;
}

/** Market status: 15 s in session with a live answer, otherwise once a minute, none after hours (the IST clock is local). */
export function marketStatusRefetchInterval(isLive: boolean | undefined, live: boolean = isLiveSession()): number | false {
  if (!live) return false;
  return isLive ? 15 * SECOND : MINUTE;
}

/** Multi-expiry chain: 15 s live, 60 s in session without a live answer, none after hours. */
export function chainMultiRefetchInterval(isLive: boolean | undefined, live: boolean = isLiveSession()): number | false {
  if (!live) return false;
  return isLive ? 15 * SECOND : MINUTE;
}

/** F&O movers: 30 s live in session, 2 min in session otherwise, none after hours. */
export function fnoRefetchInterval(isLive: boolean | undefined, live: boolean = isLiveSession()): number | false {
  if (!live) return false;
  return isLive ? 30 * SECOND : 2 * MINUTE;
}

/** NSE index names for the symbols the local price cache stores. */
export const CACHED_INDEX_NAMES: Readonly<Record<string, string>> = {
  NIFTY: "NIFTY 50",
  BANKNIFTY: "NIFTY BANK",
  FINNIFTY: "NIFTY FINANCIAL SERVICES",
  MIDCPNIFTY: "NIFTY MIDCAP SELECT",
};

/**
 * Turn saved price snapshots into the index list the header and dashboard show offline.
 * Order follows CACHED_INDEX_NAMES; asOf is the newest snapshot timestamp (0 when none).
 */
export function buildCachedIndices(prices: readonly PriceSnapshot[]): { data: IndexData[]; asOf: number } {
  let asOf = 0;
  const data: IndexData[] = [];
  for (const [sym, name] of Object.entries(CACHED_INDEX_NAMES)) {
    const p = prices.find((pr) => pr.symbol === sym);
    if (!p || !(p.ltp > 0)) continue;
    asOf = Math.max(asOf, p.timestamp || 0);
    data.push({
      name,
      symbol: sym,
      ltp: p.ltp,
      change: p.change,
      changePercent: p.changePercent,
      high: p.high,
      low: p.low,
      open: p.open,
      prevClose: p.close,
    });
  }
  return { data, asOf };
}

const REASON_COPY: Readonly<Record<string, string>> = {
  offline: "Proxy offline",
  "proxy-offline": "Proxy offline",
  timeout: "Proxy timed out",
  "sample-mode": "Demo mode",
  aborted: "Request cancelled",
};

/** Readable reason for a sample fallback from a proxy error message or machine reason. */
export function fallbackReason(err: unknown, fallback = "Proxy offline"): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (!raw) return fallback;
  if (REASON_COPY[raw]) return REASON_COPY[raw];
  if (/unreachable|failed to fetch|network/i.test(raw)) return "Proxy offline";
  if (/timed out|timeout/i.test(raw)) return "Proxy timed out";
  if (/sample data mode/i.test(raw)) return REASON_COPY["sample-mode"];
  return raw.slice(0, 160);
}
