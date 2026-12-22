/** Indicators for the stock scanners. Pure: `null` means "not enough history", never a made-up value. */
import type { OHLCVCandle } from "@/hooks/useChartData";

export type Bar = OHLCVCandle;

const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** EMA, α = 2/(n+1), seeded with the SMA of the first `n` values. */
export function ema(values: readonly number[], n: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < n) return out;
  const a = 2 / (n + 1);
  let cur = mean(values.slice(0, n));
  out[n - 1] = cur;
  for (let i = n; i < values.length; i++) {
    cur = a * values[i] + (1 - a) * cur;
    out[i] = cur;
  }
  return out;
}

/** EMA that starts from the first value (Pine's `ta.ema`, and the RRG formulas). */
export function emaFromFirst(values: readonly number[], n: number): number[] {
  const a = 2 / (n + 1);
  const out: number[] = [];
  for (const v of values) out.push(out.length ? a * v + (1 - a) * out[out.length - 1] : v);
  return out;
}

export function sma(values: readonly number[], n: number): number | null {
  return values.length >= n ? mean(values.slice(-n)) : null;
}

/** Wilder's RSI of the last close. */
export function rsi(closes: readonly number[], n = 14): number | null {
  if (closes.length <= n) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < closes.length; i++) {
    const m = closes[i] - closes[i - 1];
    if (i <= n) {
      gain += Math.max(m, 0) / n;
      loss += Math.max(-m, 0) / n;
    } else {
      gain = (gain * (n - 1) + Math.max(m, 0)) / n;
      loss = (loss * (n - 1) + Math.max(-m, 0)) / n;
    }
  }
  if (gain === 0 && loss === 0) return 50;
  return loss ? 100 - 100 / (1 + gain / loss) : 100;
}

/** Wilder's average true range of the last bar. */
export function atr(bars: readonly Bar[], n = 14): number | null {
  if (bars.length <= n) return null;
  const tr = bars
    .slice(1)
    .map((c, i) => Math.max(c.high - c.low, Math.abs(c.high - bars[i].close), Math.abs(c.low - bars[i].close)));
  let v = mean(tr.slice(0, n));
  for (const r of tr.slice(n)) v = (v * (n - 1) + r) / n;
  return v;
}

const IST_OFFSET_SEC = 19_800;
/** IST calendar day of a bar's start (yyyy-mm-dd). */
export const barDay = (b: Pick<Bar, "time">): string =>
  new Date((b.time + IST_OFFSET_SEC) * 1000).toISOString().slice(0, 10);
/** Minutes since IST midnight of a bar's start (09:15 = 555). */
export const barMinute = (b: Pick<Bar, "time">): number => Math.floor(((b.time + IST_OFFSET_SEC) % 86_400) / 60);
