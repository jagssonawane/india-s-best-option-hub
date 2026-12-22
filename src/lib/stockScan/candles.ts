/**
 * Candles for a whole list of stocks, from the same `/api/yahoo-chart` route the charts use, in the
 * proxy's background lane. Daily candles are kept in this browser's candle store until the next session,
 * so opening a scanner again does not download two years of prices again.
 */
import { proxyFetchJSON, SAMPLE_DATA_MODE, shouldTryProxy } from "@/lib/api/proxyClient";
import { parseColumnarCandles } from "@/hooks/useChartData";
import { getCandleHistory, saveCandleHistory } from "@/lib/localDatabase";
import {
  addCalendarDays,
  getMarketSession,
  isTradingDay,
  istDateString,
  previousTradingDay,
  toISTDate,
} from "@/lib/options";
import { seededRandom } from "@/lib/screener/sample";
import type { ColumnarCandlesDTO } from "@/lib/types/market";
import { barDay, barMinute, type Bar } from "./indicators";

export type ScanInterval = "D" | "5" | "15";
export type SeriesMap = Map<string, Bar[]>;

export interface SeriesResult {
  series: SeriesMap;
  /** Symbols without usable candles. */
  failed: string[];
  source: "yahoo" | "sample";
  asOf: number;
}

export interface LoadOptions {
  symbols: readonly string[];
  interval: ScanInterval;
  from: string;
  to?: string;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** Two years and a bit: enough for the 200-day average and the "record high" of every scanner. */
export const DAILY_LOOKBACK_DAYS = 800;
/** Yahoo serves intraday candles for the last 60 days only. */
export const INTRADAY_LOOKBACK_DAYS = 58;
const CONCURRENCY = 6;
/** Per worker: 20 requests a second in all, under the proxy's limit of 25 when it answers from its cache. */
const MIN_REQUEST_MS = 300;
const LIVE_CACHE_MS = 15 * 60_000;

/** One candle per IST day: Yahoo can add a second, live one for today. */
export function oneBarPerDay(bars: readonly Bar[]): Bar[] {
  const out: Bar[] = [];
  for (const b of bars) {
    if (out.length && barDay(out[out.length - 1]) === barDay(b)) out[out.length - 1] = b;
    else out.push(b);
  }
  return out;
}

/** The last trading day whose session has finished (15:30, plus time for the closing prices). */
export function lastFinishedDay(now = new Date()): string {
  const today = istDateString(now);
  return isTradingDay(today) && now.getTime() >= toISTDate(today, "15:45").getTime()
    ? today
    : previousTradingDay(today);
}

/** A saved daily series is good for 15 minutes in market hours, else until the next session opens. */
export function isFresh(savedAt: number, now = new Date()): boolean {
  if (savedAt > now.getTime()) return false;
  const session = getMarketSession(now);
  if (session === "open" || session === "closing") return now.getTime() - savedAt < LIVE_CACHE_MS;
  return savedAt >= toISTDate(lastFinishedDay(now), "15:45").getTime();
}

const cacheId = (symbol: string) => `scan:${symbol}`;

async function readDaily(symbol: string, from: string): Promise<Bar[] | null> {
  try {
    const hit = await getCandleHistory(cacheId(symbol), "D");
    if (!hit || !isFresh(hit.lastUpdated)) return null;
    const bars = hit.candles.map((c) => ({
      time: c.timestamp / 1000,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
    }));
    // A listing younger than `from` is complete as saved; the look-back never grows within a session.
    return bars.length ? bars.filter((b) => barDay(b) >= from) : null;
  } catch {
    return null;
  }
}

function writeDaily(symbol: string, bars: readonly Bar[]): void {
  saveCandleHistory({
    securityId: cacheId(symbol),
    symbol,
    exchangeSegment: "NSE_EQ",
    interval: "D",
    lastUpdated: Date.now(),
    candles: bars.map((b) => ({
      timestamp: b.time * 1000,
      open: b.open,
      high: b.high,
      low: b.low,
      close: b.close,
      volume: b.volume ?? 0,
    })),
  }).catch(() => undefined); // no storage: the next visit downloads again
}

async function fetchOne(symbol: string, o: LoadOptions): Promise<Bar[]> {
  const daily = o.interval === "D";
  if (daily) {
    const saved = await readDaily(symbol, o.from);
    if (saved) return saved;
  }
  const pace = new Promise((r) => setTimeout(r, MIN_REQUEST_MS));
  const json = await proxyFetchJSON<{ data?: ColumnarCandlesDTO }>(
    "/api/yahoo-chart",
    { symbol, interval: o.interval, fromDate: o.from, toDate: o.to ?? istDateString(), priority: "background" },
    { withDhan: false, signal: o.signal, timeoutMs: 60_000 },
  );
  if (o.symbols.length > CONCURRENCY) await pace;
  const bars = parseColumnarCandles(json?.data).filter((b) => b.close > 0);
  if (!daily) return bars.filter((b) => barMinute(b) < 930); // Yahoo adds the closing print as a 15:30 candle

  const days = oneBarPerDay(bars);
  if (days.length) writeDaily(symbol, days);
  return days;
}

/** Load every symbol. Sample candles when the proxy is off; a symbol that fails is listed, not faked. */
export async function loadSeries(o: LoadOptions): Promise<SeriesResult> {
  const sample = (): SeriesResult => ({ series: sampleSeries(o), failed: [], source: "sample", asOf: Date.now() });
  if (SAMPLE_DATA_MODE || !shouldTryProxy()) return sample();
  const got = new Map<string, Bar[]>();
  const queue = [...o.symbols];
  let done = 0;
  const worker = async () => {
    for (let symbol = queue.shift(); symbol !== undefined; symbol = queue.shift()) {
      o.signal?.throwIfAborted();
      try {
        const bars = await fetchOne(symbol, o);
        if (bars.length) got.set(symbol, bars);
      } catch {
        // Listed in `failed` below.
      }
      done += 1;
      o.onProgress?.(done, o.symbols.length);
      if (got.size === 0 && !shouldTryProxy()) return;
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  o.signal?.throwIfAborted();
  if (got.size === 0) {
    if (!shouldTryProxy()) return sample();
    throw new Error("Yahoo Finance returned no candles. Try again in a minute.");
  }
  // In the list's order, not the order the answers came in.
  const series: SeriesMap = new Map(o.symbols.flatMap((s) => (got.has(s) ? [[s, got.get(s) as Bar[]]] : [])));
  return { series, failed: o.symbols.filter((s) => !series.has(s)), source: "yahoo", asOf: Date.now() };
}

export { adjustGaps } from "../../../server/engine/shared/rotation.mjs";

/** Intraday candles split by IST day, so a scan of one day does not walk through all of them. */
export function splitByDay(series: ReadonlyMap<string, readonly Bar[]>): Map<string, SeriesMap> {
  const out = new Map<string, SeriesMap>();
  for (const [symbol, bars] of series) {
    let day = "";
    let end = 0;
    let slot: Bar[] = [];
    for (const b of bars) {
      if (b.time >= end) {
        day = barDay(b);
        end = toISTDate(addCalendarDays(day, 1), "00:00").getTime() / 1000;
        slot = [];
        if (!out.has(day)) out.set(day, new Map());
        out.get(day)?.set(symbol, slot);
      }
      slot.push(b);
    }
  }
  return out;
}

/** Drop today's candle while the session is still running. */
export function finishedBars(bars: readonly Bar[], now = new Date()): Bar[] {
  const last = lastFinishedDay(now);
  return bars.filter((b) => barDay(b) <= last);
}

// ── Sample candles (always badged "Sample data" by the pages) ──

const hash = (s: string) => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261) >>> 0;

function sampleSeries(o: LoadOptions): SeriesMap {
  const step = o.interval === "D" ? 0 : Number(o.interval);
  const to = o.to ?? lastFinishedDay();
  const days: string[] = [];
  for (let d = o.from; d <= to; d = addCalendarDays(d, 1)) if (isTradingDay(d)) days.push(d);
  return new Map(
    o.symbols.map((symbol) => {
      const rnd = seededRandom(hash(symbol));
      const drift = (rnd() - 0.45) * 0.002;
      const base = 200 + rnd() * 3000;
      // The day's path depends on the symbol and the date only, so daily and intraday samples agree in level.
      let price = base;
      const bars: Bar[] = [];
      for (const day of days) {
        const r = seededRandom(hash(`${symbol}|${day}`));
        const n = step ? Math.floor(375 / step) : 1;
        const open = price * (1 + (r() - 0.5) * 0.02);
        let last = open;
        const vol = 1e5 + r() * 2e6;
        for (let i = 0; i < n; i++) {
          const noise = 0.03 / Math.sqrt(n);
          const close = last * (1 + drift / n + (r() - 0.5) * noise);
          const wick = Math.abs(close - last) + last * noise * 0.4 * r();
          bars.push({
            time: toISTDate(day, "09:15").getTime() / 1000 + i * step * 60,
            open: last,
            close,
            high: Math.max(last, close) + wick * 0.5,
            low: Math.min(last, close) - wick * 0.5,
            volume: Math.round(vol / n),
          });
          last = close;
        }
        price = last;
      }
      return [symbol, bars] as const;
    }),
  );
}
