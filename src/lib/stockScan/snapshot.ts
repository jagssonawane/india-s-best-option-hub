/**
 * One stock's latest completed day, with everything a daily scanner can filter on. Pure.
 *
 * `strength` (0–100) rates the day: close within its range (35), relative volume up to 3× (30), the
 * gain up to 5% (20) and the trend (15). `rating` rates trend and momentum: above EMA 50 (25) and the
 * 200-day average (20), EMA 20 above EMA 50 (15), RSI 50→70 (20) and nearness to the 52-week high (20).
 */
import { atr, barDay, ema, rsi, sma, type Bar } from "./indicators";

export type NumberKey =
  | "price"
  | "change_pct"
  | "gap_pct"
  | "volume"
  | "rel_volume"
  | "traded_cr"
  | "range_atr"
  | "rsi14"
  | "strength"
  | "rating"
  | "below_52w_pct"
  | "above_sma200_pct";
export type FlagKey =
  | "closed_up"
  | "new_record_high"
  | "new_52w_high"
  | "new_6m_high"
  | "new_3m_high"
  | "coiled"
  | "failed_breakout"
  | "uptrend"
  | "downtrend"
  | "ema_cross_up"
  | "ema_cross_down"
  | "macd_bullish"
  | "macd_cross_up"
  | "inside_bar"
  | "doji";

export interface StockSnapshot {
  symbol: string;
  day: string;
  values: Record<NumberKey, number | null>;
  flags: Record<FlagKey, boolean>;
  trend: "Bullish" | "Bearish" | "Neutral";
  note: string;
}

const YEAR = 252;
const LEVELS = [
  ["new_record_high", "record high", 2 * YEAR, Infinity],
  ["new_52w_high", "52W high", YEAR - 1, YEAR - 1],
  ["new_6m_high", "6M high", 125, 125],
  ["new_3m_high", "3M high", 62, 62],
] as const;
const COILED_WITHIN_PCT = 3;

const pct = (v: number, base: number | null) => (base ? (v / base - 1) * 100 : null);
const clip = (v: number) => Math.max(0, Math.min(1, v));
const avgRange = (bars: readonly Bar[]) => bars.reduce((a, b) => a + b.high - b.low, 0) / bars.length;

/** MACD(12,26) minus its 9-period signal at the last two bars. */
function macdGaps(closes: readonly number[]): [number | null, number | null] {
  const slow = ema(closes, 26);
  const fast = ema(closes, 12);
  const line = slow.flatMap((s, i) => (s === null || fast[i] === null ? [] : [(fast[i] as number) - s]));
  const sig = ema(line, 9);
  const at = (i: number) => (i >= 0 && sig[i] !== null ? line[i] - (sig[i] as number) : null);
  return [at(line.length - 2), at(line.length - 1)];
}

/** Snapshot of the last bar of `bars` (oldest first), or null without a previous day. */
export function snapshot(symbol: string, bars: readonly Bar[]): StockSnapshot | null {
  const today = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  if (!today || !prev || !(prev.close > 0)) return null;
  const before = bars.slice(0, -1);
  const closes = bars.map((b) => b.close);
  const change = (today.close / prev.close - 1) * 100;
  const spread = today.high - today.low;
  const position = spread > 0 ? (today.close - today.low) / spread : 0.5;
  const up = today.close > prev.close;

  const vols = before.slice(-10).map((b) => b.volume ?? 0);
  const avgVol = vols.length === 10 ? vols.reduce((a, b) => a + b, 0) / 10 : 0;
  const volume = today.volume ?? 0;
  const relVol = avgVol > 0 ? volume / avgVol : null;
  const atrBefore = atr(before);
  const rsi14 = rsi(closes);
  const [e9, e21, e20, e50] = [9, 21, 20, 50].map((n) => ema(closes, n));
  const last = (xs: Array<number | null>, back = 1) => xs[xs.length - back] ?? null;
  const l20 = last(e20);
  const l50 = last(e50);
  const sma200 = sma(closes, 200);
  const [gapPrev, gapNow] = macdGaps(closes);

  const highs = before.map((b) => b.high);
  const levels = LEVELS.map(([key, name, need, span]) => ({
    key,
    name,
    level: highs.length >= need ? Math.max(...(span === Infinity ? highs : highs.slice(-span))) : null,
  }));
  const touched = levels.filter((l) => l.level !== null && today.high >= l.level);
  const failed = !up && touched.length > 0 && today.close < (touched[0].level as number) ? touched[0] : null;
  const quiet = bars.length >= 20 && avgRange(bars.slice(-5)) < 0.85 * avgRange(bars.slice(-20));
  const coiled =
    touched.length === 0 && quiet
      ? (levels.find(
          (l) => l.level !== null && l.level > today.close && (l.level / today.close - 1) * 100 <= COILED_WITHIN_PCT,
        ) ?? null)
      : null;

  const uptrend = l20 !== null && l50 !== null && today.close > l20 && l20 > l50;
  const downtrend = l20 !== null && l50 !== null && today.close < l20 && l20 < l50;
  const [f0, f1, s0, s1] = [last(e9, 2), last(e9), last(e21, 2), last(e21)];
  const warm = f0 !== null && f1 !== null && s0 !== null && s1 !== null;
  const hit = (key: string) => up && touched.some((t) => t.key === key);

  const flags: Record<FlagKey, boolean> = {
    closed_up: up,
    new_record_high: hit("new_record_high"),
    new_52w_high: hit("new_52w_high"),
    new_6m_high: hit("new_6m_high"),
    new_3m_high: hit("new_3m_high"),
    coiled: coiled !== null,
    failed_breakout: failed !== null,
    uptrend,
    downtrend,
    ema_cross_up: warm && f0 <= s0 && f1 > s1,
    ema_cross_down: warm && f0 >= s0 && f1 < s1,
    macd_bullish: gapNow !== null && gapNow > 0,
    macd_cross_up: gapNow !== null && gapPrev !== null && gapNow > 0 && gapPrev <= 0,
    inside_bar: today.high <= prev.high && today.low >= prev.low,
    doji: spread > 0 && Math.abs(today.close - today.open) <= spread * 0.1,
  };

  const year = levels[1].level;
  const below = year === null ? null : pct(today.close, Math.max(year, today.high));
  const rating =
    l20 === null || l50 === null || sma200 === null || rsi14 === null || below === null
      ? null
      : Math.round(
          (today.close > l50 ? 25 : 0) +
            (today.close > sma200 ? 20 : 0) +
            (l20 > l50 ? 15 : 0) +
            20 * clip((rsi14 - 50) / 20) +
            20 * clip(1 + below / 25),
        );

  const where = position >= 2 / 3 ? "near the day's high" : position >= 1 / 3 ? "mid-range" : "near the day's low";
  const note =
    up && touched.length
      ? `New ${touched[0].name}, closed ${where}`
      : failed
        ? `Touched its ${failed.name} and fell back`
        : coiled
          ? `Quiet days within ${COILED_WITHIN_PCT}% of its ${coiled.name}`
          : `Closed ${change > 0 ? "up" : change < 0 ? "down" : "flat"}, ${where}`;

  return {
    symbol,
    day: barDay(today),
    values: {
      price: today.close,
      change_pct: change,
      gap_pct: pct(today.open, prev.close),
      volume,
      rel_volume: relVol,
      traded_cr: (today.close * volume) / 1e7,
      range_atr: atrBefore ? spread / atrBefore : null,
      rsi14,
      strength: Math.round(35 * position + 30 * clip((relVol ?? 0) / 3) + 20 * clip(change / 5) + (uptrend ? 15 : 0)),
      rating,
      below_52w_pct: below,
      above_sma200_pct: pct(today.close, sma200),
    },
    flags,
    trend: uptrend ? "Bullish" : downtrend ? "Bearish" : "Neutral",
    note,
  };
}
