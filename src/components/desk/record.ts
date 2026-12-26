/** Words shared by the pages that test ICT and SMC rules on the 5-minute candles. */
import type { FxPast, HtfSignal } from "@/lib/desk/api";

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
