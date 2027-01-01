/** The words and distance of a radar stock that waits for its trigger. */
import { formatTimeIST } from "@/lib/options";
import type { Forming, SwingLab } from "@/lib/swing/api";

export interface Waiting {
  tag: [string, "info" | "warning" | "neutral"];
  /** What its crossing of the trigger means, when it crossed today. */
  note: string;
  now: number;
  /** Per cent from the price up to the trigger; negative above it. */
  dist: number;
  /** The gain at the target as a multiple of the risk. */
  reward: number;
}

/** A waiting stock at its live price. Above the trigger is not an entry yet: the close and its volume decide. */
export function waiting(x: Forming): Waiting {
  const now = x.now ?? x.close;
  const above = x.now !== undefined && x.now > x.trigger;
  const crossed = x.crossed ? formatTimeIST(x.crossed * 1000).replace(" IST", "") : null;
  return {
    now,
    dist: x.now === undefined ? x.dist_pct : (x.trigger / now - 1) * 100,
    reward: (x.target - x.trigger) / (x.trigger - x.stop),
    tag: above ? ["Above trigger", "warning"] : crossed ? ["Fell back", "neutral"] : ["Ready", "info"],
    note: above ? `${crossed ? `since ${crossed}, ` : ""}needs the close` : crossed ? `was above at ${crossed}` : "",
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
