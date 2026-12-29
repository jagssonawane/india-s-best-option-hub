import type { AlertTrade, AlertTradeKind } from "@/lib/alerts/serverEngine";
import { istDateString } from "@/lib/options";

export const KIND_NAMES: Record<AlertTradeKind, string> = {
  ict_fx: "Forex ICT/SMC",
  playbook: "Forex playbook",
  ict_swing: "Swing stocks ICT/SMC",
  r1r3: "R1 to R3 breakout",
  fire: "Fire and Forget",
};

const ENDED = ["target", "stop", "closed"];

export interface Tally {
  sent: number;
  active: number;
  /** Not open yet. */
  waiting: number;
  won: number;
  lost: number;
  /** Sum and average of the ended trades. Active ones are not in it. */
  total: number;
  average: number | null;
}

export function tally(rows: readonly AlertTrade[]): Tally {
  const ended = rows.filter((r) => ENDED.includes(r.status) && r.r !== null).map((r) => r.r as number);
  const total = ended.reduce((a, b) => a + b, 0);
  const count = (s: AlertTrade["status"]) => rows.filter((r) => r.status === s).length;
  return { sent: rows.length, active: count("active"), waiting: count("waiting"), won: ended.filter((r) => r > 0).length, lost: ended.filter((r) => r <= 0).length, total, average: ended.length ? total / ended.length : null };
}

/** Rows by the IST day they were sent, in the order given. */
export function byDay(rows: readonly AlertTrade[]): [string, AlertTrade[]][] {
  const days = new Map<string, AlertTrade[]>();
  for (const r of rows) {
    const day = istDateString(new Date(r.ts));
    days.set(day, [...(days.get(day) ?? []), r]);
  }
  return [...days];
}

export const inR = (r: number | null) => (r === null ? "–" : `${r > 0.004 ? "+" : r < -0.004 ? "−" : ""}${Math.abs(r).toFixed(2)}R`);
