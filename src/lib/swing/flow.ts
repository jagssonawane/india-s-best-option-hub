/** Volume of the Smart money stage: how much was traded in each candle, and which way the price went with it. */
import type { ScanCandle } from "../../../server/engine/shared/intradayScan.mjs";
import type { SmLive, SmStock } from "./api";

export interface SmFlow {
  /** [minute of the session at the candle's end, amount traded, 1 when it closed at or above its open, else -1], oldest first. */
  bars: [number, number, 1 | -1][];
  total: number;
  /** Amount in rising candles minus amount in falling ones. Candles cannot show who bought. */
  net: number;
  /** Volume so far ÷ a normal whole day's; null without earlier days. */
  rel: number | null;
}

const IST_OPEN_SEC = 9 * 3600 + 15 * 60 - 19_800; // 09:15 IST in seconds after UTC midnight
const CRORE = 1e7;
const NORMAL_DAYS = 20;
const dayOf = (t: number) => Math.floor((t + 19_800) / 86_400);

/** Money traded per 5-minute candle in ₹ crore, on the last day `candles` holds. `daily` gives the usual volume. */
export function stockFlow(candles: readonly ScanCandle[], daily: readonly ScanCandle[] = []): SmFlow | null {
  if (!candles.length) return null;
  const day = dayOf(candles[candles.length - 1].time);
  const today = candles.filter((c) => dayOf(c.time) === day && (c.volume ?? 0) > 0);
  if (!today.length) return null;
  const bars = today.map((c): [number, number, 1 | -1] => [Math.round(((c.time % 86_400) - IST_OPEN_SEC) / 60) + 5, ((c.volume ?? 0) * c.close) / CRORE, c.close >= c.open ? 1 : -1]);
  const past = daily.filter((c) => dayOf(c.time) < day && (c.volume ?? 0) > 0).slice(-NORMAL_DAYS);
  const usual = past.length >= NORMAL_DAYS / 2 ? past.reduce((a, c) => a + (c.volume ?? 0), 0) / past.length : null;
  return {
    bars,
    total: bars.reduce((a, b) => a + b[1], 0),
    net: bars.reduce((a, b) => a + b[1] * b[2], 0),
    rel: usual ? today.reduce((a, c) => a + (c.volume ?? 0), 0) / usual : null,
  };
}

/** The board with each stock's volume; a stock without candles keeps none. */
export function withFlow(d: SmLive, candles: ReadonlyMap<string, readonly ScanCandle[]>, daily?: ReadonlyMap<string, readonly ScanCandle[]>): SmLive {
  return { ...d, stocks: d.stocks.map((s) => ({ ...s, flow: stockFlow(candles.get(s.sym) ?? [], daily?.get(s.sym)) })) };
}

/** All given stocks together: [minute, amount in rising candles, amount in falling candles]. */
export function sumFlow(stocks: readonly SmStock[]): [number, number, number][] {
  const at = new Map<number, [number, number]>();
  for (const s of stocks)
    for (const [m, v, dir] of s.flow?.bars ?? []) {
      const x = at.get(m) ?? [0, 0];
      x[dir > 0 ? 0 : 1] += v;
      at.set(m, x);
    }
  return [...at].map(([m, [up, down]]): [number, number, number] => [m, up, down]).sort((a, b) => a[0] - b[0]);
}
