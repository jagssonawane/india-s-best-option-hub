/** The words and distance of a radar stock that waits for its trigger. */
import { num } from "@/components/stockScan/format";
import { formatTimeIST } from "@/lib/options";
import type { Forming, SwingLab } from "@/lib/swing/api";

export const signed = (v: number | undefined, unit = "") => (v === undefined ? "–" : `${v > 0 ? "+" : ""}${num(v)}${unit}`);

/** A waiting stock at its live price. Above the trigger is not an entry yet: the close and its volume decide. */
export function waiting(x: Forming): { row: { tag: [string, "info" | "warning" | "neutral"]; detail: string }; dist: number } {
  const now = x.now ?? x.close;
  const dist = x.now === undefined ? x.dist_pct : (x.trigger / now - 1) * 100;
  const above = x.now !== undefined && x.now > x.trigger;
  const crossed = x.crossed ? formatTimeIST(x.crossed * 1000) : null;
  const where = above ? `above the trigger since ${crossed}, needs the close` : `${num(dist)}% to trigger${crossed ? `, was above it at ${crossed}` : ""}`;
  return {
    dist,
    row: {
      tag: above ? ["Above trigger", "warning"] : crossed ? ["Fell back", "neutral"] : ["Ready", "info"],
      detail: `${x.now === undefined ? "close" : "now"} ₹${num(now)} · ${where} · SL ₹${num(x.stop)} · T ₹${num(x.target)} · risk ${num(x.risk_pct)}% · 1:${num((x.target - x.trigger) / (x.trigger - x.stop), 0)} · strength vs NIFTY ${signed(x.rs63)}`,
    },
  };
}

/** The best and worst kind in each group of the profile. A group whose kinds are unknown says nothing. */
export function kindEnds(profile: SwingLab["profile"]) {
  return Object.entries(profile).flatMap(([title, rows]) => {
    const known = rows.filter((r) => r.k !== "Unknown" && r.k !== "Other").sort((a, b) => b.avg - a.avg);
    const worst = known.at(-1);
    return known.length > 1 && worst ? [{ title, best: known[0], worst }] : [];
  });
}
