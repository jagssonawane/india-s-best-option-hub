/** Stock facts from the proxy's database, and holdings and trades from the connected broker. */
import { useQuery } from "@tanstack/react-query";
import { PROXY_BASE, SAMPLE_DATA_MODE } from "@/lib/api/proxyClient";
import { DhanProxyError, getDhanEndpoint } from "@/lib/dhanProxyClient";
import { getActiveBroker, getBrokerInfo } from "@/lib/brokerConfig";
import { getPreferences } from "@/lib/preferences";
import { fetchBrokerProxy } from "@/lib/marketApi";
import { fromBroker, fromDhanHistory, type Read } from "./import";
import type { Closes } from "./history";
import type { InfoMap, StockInfo } from "./ledger";

async function post<T>(q: { symbols?: string[]; isins?: string[]; figures?: true; closesFrom?: string; candlesFrom?: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${PROXY_BASE}/api/x/engine/holdings`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q) });
  } catch {
    throw new Error("The proxy is not running, so prices, splits and dividends are missing.");
  }
  const body = (await res.json().catch(() => null)) as { data?: T; meta?: { reason?: string } } | null;
  if (res.status === 404) throw new Error("Restart the app: the running proxy is older than this page, so prices, splits and dividends are missing.");
  if (!res.ok || !body?.data) throw new Error(body?.meta?.reason ?? "Prices, splits and dividends could not be read.");
  return body.data;
}
/** One row a stock: its facts, or with `figures` its price changes and ratios (company.ts). */
export const postStocks = async <T>(q: { symbols?: string[]; isins?: string[]; figures?: true }): Promise<T[]> => (SAMPLE_DATA_MODE ? [] : (await post<{ stocks: T[] }>(q)).stocks);

/** Daily closes for the trend charts (history.ts). */
export const useCloses = (symbols: string[], from: string, live: boolean) =>
  useQuery({ queryKey: ["portfolio-closes", symbols, from], queryFn: () => post<Closes>({ symbols, closesFrom: from }), enabled: symbols.length > 0 && !SAMPLE_DATA_MODE, staleTime: 240_000, refetchInterval: live ? 300_000 : false, placeholderData: (d) => d, retry: false });
/** Day, open, high, low, close, volume. */
export type DayCandle = [day: string, open: number, high: number, low: number, close: number, volume: number];
/** Saved daily candles, oldest first. They change once a day, so nothing asks again while the page is open. */
export const useCandles = (symbols: string[], from: string) =>
  useQuery({ queryKey: ["portfolio-candles", symbols, from], queryFn: async () => (await post<{ candles: Record<string, DayCandle[]> }>({ symbols, candlesFrom: from })).candles, enabled: symbols.length > 0 && !SAMPLE_DATA_MODE, staleTime: 3_600_000, placeholderData: (d) => d, retry: false });
export const fetchStocks = async (q: { symbols?: string[]; isins?: string[] }): Promise<InfoMap> => new Map((await postStocks<StockInfo>(q)).map((s) => [s.symbol, s]));

/** Refreshed every 5 minutes in the trading hours of NSE, as often as the database gets new candles. */
export const useStocks = (symbols: string[], live: boolean) =>
  useQuery({ queryKey: ["portfolio-stocks", symbols], queryFn: () => fetchStocks({ symbols }), enabled: symbols.length > 0, staleTime: 60_000, refetchInterval: live ? 300_000 : false, placeholderData: (d) => d, retry: false });

export function syncBroker(): { id: string; name: string; history: boolean } | null {
  const id = getActiveBroker()?.brokerId;
  if (!id && getPreferences().sources.live === "kitecli") return { id: "zerodha", name: "Zerodha", history: false };
  const info = id ? getBrokerInfo(id) : null;
  return id && info?.integrated ? { id, name: info.name, history: id === "dhan" } : null;
}

const MAX_PAGES = 200;
/** Dhan gives past trades with their charges; other brokers give the holdings and the trades of today. */
export async function readBroker(from: string, today: string): Promise<Read> {
  const broker = syncBroker();
  if (!broker) throw new Error("Connect a broker in Broker settings first.");
  if (!broker.history) {
    const active = getActiveBroker() ?? { brokerId: "kitecli", values: {} };
    const [trades, holdings] = await Promise.all([fetchBrokerProxy(active, "trade-book", {}).catch(() => null), fetchBrokerProxy(active, "holdings", {})]);
    const read = fromBroker(broker.id, trades, holdings, today);
    if (trades === null) read.issues.push(`${broker.name} did not send today's trades.`);
    return read;
  }
  try {
    const holdings = await getDhanEndpoint<unknown>("holdings");
    const all: unknown[] = [];
    let page = 0;
    for (; page < MAX_PAGES; page++) {
      const rows = await getDhanEndpoint<unknown>("trade-history", { from, to: today, page: String(page) });
      if (!Array.isArray(rows) || !rows.length) break;
      all.push(...rows);
      await new Promise((r) => setTimeout(r, 300)); // well under Dhan's request limit
    }
    const read = fromDhanHistory(all);
    if (page === MAX_PAGES) read.issues.push("Only the first part of a very long history was read. Sync a shorter period.");
    return { ...read, holdings: fromBroker("dhan", [], holdings, today).holdings };
  } catch (e) {
    if (e instanceof DhanProxyError && e.status === 401) throw new Error("Connect Dhan in Broker settings first, or renew its token.");
    throw e;
  }
}
