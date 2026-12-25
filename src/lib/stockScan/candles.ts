/**
 * Candles for a whole list of stocks: from the proxy's database, and for stocks it does not have from the
 * `/api/yahoo-chart` route the charts use, in the proxy's background lane. Daily candles are kept in this browser's
 * candle store until the next session, so opening a scanner again does not download two years of prices again.
 * With `history` (backtests, replays), days missing in the database come from the TradingView scraper first.
 */
import { proxyFetchJSON, SAMPLE_DATA_MODE, shouldTryProxy } from "@/lib/api/proxyClient";
import { parseColumnarCandles } from "@/hooks/useChartData";
import { fetchStoredCandles } from "@/lib/alerts/serverEngine";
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
  source: "stored" | "tradingview" | "yahoo" | "sample";
  asOf: number;
}

export interface LoadOptions {
  symbols: readonly string[];
  interval: ScanInterval;
  from: string;
  to?: string;
  /** Finished days only matter: fill every gap, TradingView (15 minutes late) before Yahoo. */
  history?: boolean;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
}

/** Two years and a bit: enough for the 200-day average and the "record high" of every scanner. */
export const DAILY_LOOKBACK_DAYS = 800;
/** Yahoo serves intraday candles for the last 60 days only. */
export const INTRADAY_LOOKBACK_DAYS = 58;
/** Longest replay of stored 5-minute candles at once: more would not fit in the page's memory. */
export const STORED_SPAN_DAYS = 185;
const CONCURRENCY = 6;
const STORED_BATCH = 15;
/** Per worker: 20 requests a second in all, under the proxy's limit of 25 when it answers from its cache. */
const MIN_REQUEST_MS = 300;
const LIVE_CACHE_MS = 15 * 60_000;
/** How many days back TradingView's 5,000 candles reach. */
const TV_REACH_DAYS: Record<ScanInterval, number> = { D: 5000, "15": 280, "5": 90 };
/** First year of the holiday calendar: before it, a holiday would look like a gap. */
const CALENDAR_FROM = "2025-01-01";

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

/** The days `bars` holds from the open to the close. */
function wholeDays(bars: readonly Bar[], daily: boolean): Set<string> {
  if (daily) return new Set(bars.map(barDay));
  const first = new Map<string, number>();
  const last = new Map<string, number>();
  for (const b of bars) {
    const day = barDay(b);
    if (!first.has(day)) first.set(day, barMinute(b));
    last.set(day, barMinute(b));
  }
  return new Set([...first].filter(([day, m]) => m < 570 && (last.get(day) ?? 0) >= 900).map(([day]) => day));
}

/** True when a finished trading day is missing that TradingView can still give. */
export function hasGaps(bars: readonly Bar[], o: Pick<LoadOptions, "interval" | "from" | "to">, now = new Date()): boolean {
  if (!bars.length) return true;
  const daily = o.interval === "D";
  const whole = wholeDays(bars, daily);
  // Daily candles start at the listing; days before the first one do not exist.
  const start = [o.from, CALENDAR_FROM, addCalendarDays(istDateString(now), -TV_REACH_DAYS[o.interval]), daily ? barDay(bars[0]) : ""].sort().pop() as string;
  const end = [o.to ?? "9999", lastFinishedDay(now)].sort()[0];
  for (let d = start; d <= end; d = addCalendarDays(d, 1)) if (isTradingDay(d) && !whole.has(d)) return true;
  return false;
}

/** `bars` with the days it lacks, or has only a part of, taken from `extra`. */
export function fillDays(bars: readonly Bar[], extra: readonly Bar[], daily: boolean): Bar[] {
  const keep = wholeDays(bars, daily);
  const have = new Set(bars.map(barDay));
  const better = wholeDays(extra, daily);
  const added = extra.filter((b) => !keep.has(barDay(b)) && (better.has(barDay(b)) || !have.has(barDay(b))));
  const replaced = new Set(added.map(barDay));
  return [...bars.filter((b) => !replaced.has(barDay(b))), ...added].sort((a, b) => a.time - b.time);
}

async function fetchTradingview(symbol: string, o: LoadOptions): Promise<Bar[]> {
  const json = await proxyFetchJSON<{ data?: ColumnarCandlesDTO }>(
    "/api/source-candles",
    { source: "tradingview", symbol, interval: o.interval, fromDate: o.from, toDate: o.to ?? istDateString() },
    { withDhan: false, signal: o.signal, timeoutMs: 50_000 },
  );
  const bars = parseColumnarCandles(json?.data).filter((b) => b.close > 0);
  return o.interval === "D" ? oneBarPerDay(bars) : bars.filter((b) => barMinute(b) < 930);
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

/** The part of the list the database holds up to the last session asked for. */
async function loadStored(o: LoadOptions, got: SeriesMap, partial: SeriesMap): Promise<void> {
  const to = o.to ?? istDateString();
  const needed = [to, o.interval === "D" ? lastFinishedDay() : istDateString()].sort()[0];
  const last = isTradingDay(needed) ? needed : previousTradingDay(needed);
  const batches: string[][] = [];
  for (let i = 0; i < o.symbols.length; i += STORED_BATCH) batches.push(o.symbols.slice(i, i + STORED_BATCH));
  let off = false;
  const worker = async () => {
    for (let batch = batches.shift(); batch && !off; batch = batches.shift()) {
      const answer = await fetchStoredCandles({ symbols: batch, interval: o.interval, from: o.from, to }, o.signal);
      off ||= !answer;
      for (const [symbol, columns] of Object.entries(answer ?? {})) {
        const bars = parseColumnarCandles(columns);
        if (o.history ? !hasGaps(bars, o) : bars.length && barDay(bars[bars.length - 1]) >= last) got.set(symbol, bars);
        else partial.set(symbol, bars);
      }
      o.onProgress?.(got.size, o.symbols.length);
    }
  };
  await Promise.all(Array.from({ length: 3 }, worker));
}

/** Load every symbol. Sample candles when the proxy is off; a symbol that fails is listed, not faked. */
export async function loadSeries(o: LoadOptions): Promise<SeriesResult> {
  const sample = (): SeriesResult => ({ series: sampleSeries(o), failed: [], source: "sample", asOf: Date.now() });
  if (SAMPLE_DATA_MODE || !shouldTryProxy()) return sample();
  const got = new Map<string, Bar[]>();
  const partial: SeriesMap = new Map();
  await loadStored(o, got, partial);
  const stored = got.size;
  let fromTv = 0;
  const queue = o.symbols.filter((s) => !got.has(s));
  let done = stored;
  const worker = async () => {
    for (let symbol = queue.shift(); symbol !== undefined; symbol = queue.shift()) {
      o.signal?.throwIfAborted();
      try {
        const tv = o.history ? await fetchTradingview(symbol, o).catch(() => []) : [];
        o.signal?.throwIfAborted();
        const kept = o.history ? (partial.get(symbol) ?? []) : [];
        const extra = tv.length ? tv : await fetchOne(symbol, o).catch(() => []);
        const bars = kept.length ? fillDays(kept, extra, o.interval === "D") : extra;
        if (bars.length) got.set(symbol, bars);
        if (tv.length) fromTv += 1;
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
    throw new Error("No source returned candles. Try again in a minute.");
  }
  // In the list's order, not the order the answers came in.
  const series: SeriesMap = new Map(o.symbols.flatMap((s) => (got.has(s) ? [[s, got.get(s) as Bar[]]] : [])));
  return {
    series,
    failed: o.symbols.filter((s) => !series.has(s)),
    source: stored * 2 >= got.size ? "stored" : fromTv * 2 >= got.size - stored ? "tradingview" : "yahoo",
    asOf: Date.now(),
  };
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
