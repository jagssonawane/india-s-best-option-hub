/** The indicator lines both candle charts can draw. Pure: a line starts where its history is long enough. */
import { floorPivots, type FloorPivots, type SessionHLC } from "@/lib/levels";
import { ema } from "@/lib/stockScan/indicators";

export type Study = "ema50" | "ema200" | "bb" | "vwap" | "pivots";
export type Studies = Record<Study, boolean>;
export const STUDIES: { key: Study; label: string; title: string }[] = [
  { key: "ema50", label: "EMA 50", title: "Exponential average of 50 closes" },
  { key: "ema200", label: "EMA 200", title: "Exponential average of 200 closes" },
  { key: "bb", label: "Bollinger", title: "Bollinger bands: average of 20 closes, plus and minus 2 standard deviations" },
  { key: "vwap", label: "VWAP", title: "Volume-weighted average price, from the start of each day" },
  { key: "pivots", label: "Pivots", title: "Pivot point with R1 to R3 and S1 to S3, from the previous day's high, low and close" },
];
export const DEFAULT_STUDIES: Studies = { ema50: true, ema200: true, bb: false, vwap: false, pivots: false };

export interface StudyCandle {
  time: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}
type Values = (number | null)[];
export interface StudyLine {
  key: "ema50" | "ema200" | "bbu" | "bbm" | "bbl" | "vwap" | `avg${number}`;
  /** `breaks`: a new day starts here, so no line comes in from the left. */
  points: { time: number; value: number; breaks?: boolean }[];
}

export function bollinger(closes: readonly number[], n = 20, k = 2): { up: Values; mid: Values; low: Values } {
  const out = { up: [] as Values, mid: [] as Values, low: [] as Values };
  closes.forEach((_, i) => {
    const w = i + 1 < n ? null : closes.slice(i + 1 - n, i + 1);
    const mean = w && w.reduce((a, b) => a + b, 0) / n;
    const sd = w && Math.sqrt(w.reduce((a, b) => a + (b - mean!) ** 2, 0) / n);
    out.mid.push(mean);
    out.up.push(w && mean! + k * sd!);
    out.low.push(w && mean! - k * sd!);
  });
  return out;
}

/** VWAP that starts again each day. Null until volume has traded: an index has none. */
export function dailyVwap(candles: readonly StudyCandle[], dayOf: (time: number) => string): Values {
  let day = "";
  let pv = 0;
  let vol = 0;
  return candles.map((c) => {
    const d = dayOf(c.time);
    if (d !== day) [day, pv, vol] = [d, 0, 0];
    const v = c.volume && c.volume > 0 ? c.volume : 0;
    pv += ((c.high + c.low + c.close) / 3) * v;
    vol += v;
    return vol > 0 ? pv / vol : null;
  });
}

/** `averages`: those of the chosen strategy, such as "EMA 40". They take the place of EMA 50 and 200. */
export function studyLines(candles: readonly StudyCandle[], on: Studies, dayOf: (time: number) => string, averages: readonly string[] = []): StudyLine[] {
  const closes = candles.map((c) => c.close);
  const line = (key: StudyLine["key"], values: Values): StudyLine => ({ key, points: candles.flatMap((c, i) => (values[i] === null ? [] : [{ time: c.time, value: values[i]! }])) });
  const out: StudyLine[] = [];
  if (on.bb) {
    const b = bollinger(closes);
    out.push(line("bbu", b.up), line("bbm", b.mid), line("bbl", b.low));
  }
  averages.forEach((name, i) => {
    const [kind, n] = name.split(" ");
    out.push(line(`avg${i}`, kind === "SMA" ? bollinger(closes, Number(n)).mid : ema(closes, Number(n))));
  });
  if (on.ema50 && !averages.length) out.push(line("ema50", ema(closes, 50)));
  if (on.ema200 && !averages.length) out.push(line("ema200", ema(closes, 200)));
  if (on.vwap) {
    const v = line("vwap", dailyVwap(candles, dayOf));
    out.push({ ...v, points: v.points.map((p, i) => (i && dayOf(p.time) !== dayOf(v.points[i - 1].time) ? { ...p, breaks: true } : p)) });
  }
  return out.filter((l) => l.points.length);
}

export const pivotLevels = (day: Partial<SessionHLC> | null | undefined): [keyof FloorPivots, number][] => Object.entries(floorPivots(day) ?? {}) as [keyof FloorPivots, number][];
