/** The candlestick patterns of the swing engine (services/market-lab/lab/signs.py): how each is recognised and what stocks did afterwards. */
import type { BreakTf } from "./api";

/** Gain against the average stock in percent, its standard error, and how often it was seen (docs/SCORING.md). */
export type Past = readonly [gain: number, error: number, n: number];
export interface PatternInfo {
  name: string;
  rule: string;
  past: Record<BreakTf, Past>;
}

/** 237 stocks, 2015 to 2026: 10 days, 4 weeks or 3 months after the pattern. */
export const CANDLE_PATTERNS: PatternInfo[] = [
  { name: "Bullish engulfing", rule: "After a fall, a rising body covers the falling one before it.", past: { "1d": [-0.15, 0.07, 8818], "1w": [-0.04, 0.29, 2015], "1M": [-2.16, 1.2, 370] } },
  { name: "Bearish engulfing", rule: "After a rise, a falling body covers the rising one before it.", past: { "1d": [-0.06, 0.06, 15706], "1w": [0.01, 0.19, 3911], "1M": [0.22, 1.06, 1005] } },
  { name: "Hammer", rule: "After a fall, a small body at the top with a lower wick at least twice as long.", past: { "1d": [-0.05, 0.08, 10561], "1w": [-0.87, 0.28, 2482], "1M": [-1.75, 1.37, 419] } },
  { name: "Shooting star", rule: "After a rise, a small body at the bottom with an upper wick at least twice as long.", past: { "1d": [-0.07, 0.07, 15736], "1w": [0.07, 0.23, 4034], "1M": [0.33, 1.04, 1116] } },
  { name: "Morning star", rule: "After a fall: a long falling candle, a small one, then a rise past the middle of the first.", past: { "1d": [-0.1, 0.09, 7399], "1w": [-0.26, 0.38, 1632], "1M": [-1.35, 1.34, 410] } },
  { name: "Evening star", rule: "After a rise: a long rising candle, a small one, then a fall past the middle of the first.", past: { "1d": [0.05, 0.09, 6149], "1w": [0.27, 0.29, 1756], "1M": [0.42, 1.37, 444] } },
  { name: "Piercing line", rule: "After a fall, opens at or under the last close and closes above the middle of that body.", past: { "1d": [-0.05, 0.13, 3382], "1w": [-0.3, 0.49, 779], "1M": [-4.16, 4, 148] } },
  { name: "Dark cloud cover", rule: "After a rise, opens at or over the last close and closes below the middle of that body.", past: { "1d": [-0.07, 0.1, 6499], "1w": [0.14, 0.31, 1891], "1M": [0.58, 1.22, 512] } },
  { name: "Three white soldiers", rule: "After a fall, three strong rising candles in a row.", past: { "1d": [-0.54, 0.37, 511], "1w": [0.15, 1.17, 164], "1M": [4.48, 4.67, 56] } },
  { name: "Three black crows", rule: "After a rise, three strong falling candles in a row.", past: { "1d": [0.13, 0.28, 1244], "1w": [1.36, 0.86, 181], "1M": [4.68, 6.64, 23] } },
  { name: "Rising three methods", rule: "A long rising candle, three small ones inside it, then a close above it.", past: { "1d": [0.42, 0.54, 226], "1w": [-1.3, 1.06, 74], "1M": [-3.78, 3.76, 8] } },
  { name: "Falling three methods", rule: "A long falling candle, three small ones inside it, then a close below it.", past: { "1d": [0.45, 0.53, 244], "1w": [1.35, 1.55, 58], "1M": [1.55, 13.22, 6] } },
  { name: "Three inside up", rule: "A bullish harami, then a close above the first candle's open.", past: { "1d": [-0.31, 0.2, 1445], "1w": [-1.26, 0.81, 206], "1M": [-3.69, 2.23, 32] } },
  { name: "Three inside down", rule: "A bearish harami, then a close below the first candle's open.", past: { "1d": [0.02, 0.33, 659], "1w": [-0.49, 0.91, 99], "1M": [5.23, 6.89, 25] } },
  { name: "Three outside up", rule: "A bullish engulfing, then a higher close.", past: { "1d": [-0.16, 0.13, 3704], "1w": [0.76, 0.59, 1031], "1M": [-0.71, 1.63, 216] } },
  { name: "Three outside down", rule: "A bearish engulfing, then a lower close.", past: { "1d": [0.03, 0.09, 7474], "1w": [-0.05, 0.31, 1791], "1M": [1.09, 1.4, 517] } },
  { name: "Bullish kicker", rule: "A falling candle, then a gap up over its open that keeps rising.", past: { "1d": [-0.33, 0.57, 147], "1w": [0.56, 4.11, 6], "1M": [0, 0, 0] } },
  { name: "Bearish kicker", rule: "A rising candle, then a gap down under its open that keeps falling.", past: { "1d": [-1.33, 0.95, 135], "1w": [-5.83, 2.69, 9], "1M": [0, 0, 0] } },
  { name: "Tweezer bottom", rule: "After a fall, a falling and a rising candle with the same low.", past: { "1d": [-0.03, 0.06, 15284], "1w": [-0.14, 0.2, 4067], "1M": [-2.73, 0.83, 1013] } },
  { name: "Tweezer top", rule: "After a rise, a rising and a falling candle with the same high.", past: { "1d": [-0.07, 0.06, 15835], "1w": [-0.16, 0.23, 3799], "1M": [-0.34, 0.76, 890] } },
  { name: "Bullish harami", rule: "After a fall, a small rising body inside the long falling one before it.", past: { "1d": [0.01, 0.08, 10187], "1w": [-0.5, 0.28, 2004], "1M": [-2.78, 1.2, 375] } },
  { name: "Bearish harami", rule: "After a rise, a small falling body inside the long rising one before it.", past: { "1d": [-0.05, 0.1, 5914], "1w": [0.63, 0.31, 1508], "1M": [2.48, 1.58, 391] } },
  { name: "Dragonfly doji", rule: "After a fall, open and close at the top of a long lower wick.", past: { "1d": [0.13, 0.53, 507], "1w": [-0.74, 0.71, 201], "1M": [0.92, 3.09, 34] } },
  { name: "Gravestone doji", rule: "After a rise, open and close at the bottom of a long upper wick.", past: { "1d": [0.01, 0.41, 738], "1w": [0.2, 0.75, 276], "1M": [7.43, 4.25, 66] } },
  { name: "Inverted hammer", rule: "After a fall, a small body at the bottom with an upper wick at least twice as long.", past: { "1d": [0.04, 0.16, 2906], "1w": [-0.74, 0.44, 676], "1M": [-1.86, 2.25, 126] } },
  { name: "Hanging man", rule: "After a rise, a small body at the top with a lower wick at least twice as long.", past: { "1d": [0.11, 0.16, 2485], "1w": [-0.35, 0.36, 889], "1M": [-0.38, 1.71, 274] } },
  { name: "Doji after a fall", rule: "Open and close almost equal: the fall pauses.", past: { "1d": [-0.02, 0.06, 23508], "1w": [0.17, 0.23, 4422], "1M": [-0.62, 1.04, 745] } },
  { name: "Doji after a rise", rule: "Open and close almost equal: the rise pauses.", past: { "1d": [0.07, 0.05, 27019], "1w": [0.38, 0.16, 6406], "1M": [0.39, 0.68, 1614] } },
  { name: "Bullish marubozu", rule: "A long rising candle with almost no wicks.", past: { "1d": [-0.02, 0.2, 2343], "1w": [2.81, 1.6, 792], "1M": [5.14, 2.95, 299] } },
  { name: "Bearish marubozu", rule: "A long falling candle with almost no wicks.", past: { "1d": [-0.34, 0.19, 2533], "1w": [0.38, 0.54, 554], "1M": [-0.97, 2.77, 66] } },
];
