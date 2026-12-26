/** Words shared by the pages that test ICT and SMC rules on the 5-minute candles. */
import type { FxPast, HtfPlot, HtfSignal } from "@/lib/desk/api";

export const PROBLEMS: Record<string, string> = {
  "mt5-bridge-off": "The MetaTrader daemon does not answer, so nothing new is found. Run “npm run desk:bridge” once on this computer.",
  "mt5-closed": "MetaTrader 5 is closed, so nothing new is found. Open it and log in.",
  "mt5-not-set-up": "The MetaTrader reader is not installed on this computer.",
  "mt5-no-answer": "MetaTrader did not answer for some pairs. It is asked again after the next candle.",
  "not-synced": "Some pairs were never copied. Press Sync on the Forex pairs page once.",
};

/** Two standard errors on either side of the average: inside them, luck explains the result. */
export function verdict({ summary: s, err }: { summary: FxPast; err: number | null }): [string, "neutral" | "bearish" | "bullish" | "warning"] {
  if (s.avgR === null || err === null) return ["Too few trades", "neutral"];
  if (s.avgR + 2 * err < 0) return ["Lost money", "bearish"];
  return s.avgR - 2 * err > 0 ? ["Earned so far", "bullish"] : ["Could be luck", "warning"];
}

const RESULT = { stop: "Stopped", target: "Target reached", time: "Closed after 120 candles" } as const;
export function stateOf(s: HtfSignal): string {
  if (s.status === "SIGNAL") return "New: enter at market";
  if (s.status === "OPEN") return s.half ? "Running, half out" : "Running";
  // A stop alone costs 1R; anything better means half had been sold at the first exit.
  return s.how === "stop" && (s.R ?? 0) > -0.5 ? "Stopped, half was out" : RESULT[s.how ?? "stop"];
}

/** Where the newest price stands on a running signal. The seller's price closes a purchase, the buyer's a sale. */
export function liveNote(s: HtfSignal, tick: { bid: number; ask: number }): { r: number; note: string | null } {
  const out = s.side > 0 ? tick.bid : tick.ask;
  const r = ((out - s.p_in) * s.side) / Math.abs(s.p_in - s.stop);
  const past = (level: number) => (out - level) * s.side >= 0;
  return { r, note: !((out - s.stop) * s.side > 0) ? "Price is at the stop" : past(s.target) ? "Price is at the last exit" : past(s.tp1) && !s.half ? "Price is at the first exit" : null };
}

/** The levels of the larger timeframe in words: its trend, where the price stands in its swing, and where the better entries are. */
export function reading(read: HtfPlot["read"], label: string, price: number, digits: number, when: (t: number) => string): string {
  if (!read.bias) return `${label} has no trend yet.`;
  const up = read.bias > 0;
  const last = read.chart.events?.at(-1);
  const trend = `${label} trend is ${up ? "up" : "down"}${last ? `: the last break was a ${last.dir === "bull" ? "bullish" : "bearish"} ${last.type} of ${last.level.toFixed(digits)} on ${when(last.time)}` : ""}.`;
  if (!read.range) return trend;
  const { lo, hi } = read.range;
  const part = (p: number) => (up ? hi - p * (hi - lo) : lo + p * (hi - lo)).toFixed(digits);
  const place = price > hi ? "above" : price < lo ? "below" : price > (lo + hi) / 2 ? "in the upper half (premium) of" : "in the lower half (discount) of";
  const ote = up ? `${part(0.79)} to ${part(0.62)}` : `${part(0.62)} to ${part(0.79)}`;
  return `${trend} Price is ${place} its swing from ${lo.toFixed(digits)} to ${hi.toFixed(digits)}. ${up ? "Buys fit in the lower" : "Sells fit in the upper"} half, best from ${ote} (OTE).`;
}
