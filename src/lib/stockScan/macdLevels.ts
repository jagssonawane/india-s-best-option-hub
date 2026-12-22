/**
 * Support and resistance from MACD crosses (12, 26, 9) on daily candles. A cross under the signal line
 * makes the highest high of the last 6 bars a resistance; a cross over makes the lowest low a support.
 * A level is dropped once a later bar trades through it; at most 20 are kept. Like the ChartPrime Pine
 * script it follows, the clean-up skips the level after a dropped one until the next bar.
 */
import { barDay, emaFromFirst, type Bar } from "./indicators";

export interface MacdLevel {
  kind: "support" | "resistance";
  price: number;
  since: string;
  index: number;
}

export const MIN_BARS_FOR_LEVELS = 60;
const LOOKBACK = 6;
const KEEP = 20;

export function macdLevels(bars: readonly Bar[]): MacdLevel[] {
  const closes = bars.map((b) => b.close);
  const slow = emaFromFirst(closes, 26);
  const macd = emaFromFirst(closes, 12).map((f, i) => f - slow[i]);
  const signal = emaFromFirst(macd, 9);
  const levels: MacdLevel[] = [];
  for (let i = 1; i < bars.length; i++) {
    const now = macd[i] - signal[i];
    const before = macd[i - 1] - signal[i - 1];
    const under = now < 0 && before >= 0;
    if (under || (now > 0 && before <= 0)) {
      const window = Array.from({ length: Math.min(LOOKBACK, i + 1) }, (_, k) => i - k);
      const price = under ? Math.max(...window.map((j) => bars[j].high)) : Math.min(...window.map((j) => bars[j].low));
      for (const j of window) {
        if ((under ? bars[j].high : bars[j].low) === price)
          levels.push({ kind: under ? "resistance" : "support", price, since: barDay(bars[j]), index: j });
      }
    }
    if (levels.length > KEEP) levels.shift();
    for (let k = 0; k < levels.length; k++) {
      const l = levels[k];
      if (i > l.index && (l.kind === "support" ? bars[i].low < l.price : bars[i].high > l.price)) levels.splice(k, 1);
    }
  }
  return levels;
}

/** The nearest level at or under the price, and the nearest one over it. */
export function nearestLevels(
  levels: readonly MacdLevel[],
  price: number,
): { support: number | null; resistance: number | null } {
  const under = levels.map((l) => l.price).filter((p) => p <= price);
  const over = levels.map((l) => l.price).filter((p) => p > price);
  return { support: under.length ? Math.max(...under) : null, resistance: over.length ? Math.min(...over) : null };
}
