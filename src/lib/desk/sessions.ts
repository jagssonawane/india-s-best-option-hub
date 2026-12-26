/** The ICT session windows on a forex chart, in New York time. The playbook (WINDOWS in lab/playbook.py) uses the same for its signals. */
import { useState } from "react";
import { candleAt } from "@/components/swing/chartLevels";
import type { Candle } from "@/lib/swing/api";

/** Minutes of the New York day. */
export const SESSIONS = [
  { name: "Asia", short: "A", token: "muted", from: 1200, to: 1440 },
  { name: "London", short: "L", token: "blue", from: 120, to: 300 },
  { name: "New York", short: "NY", token: "gold", from: 420, to: 600 },
  { name: "Silver Bullet", short: "SB", token: "zone", from: 600, to: 660 },
  { name: "Silver Bullet", short: "SB", token: "zone", from: 840, to: 900 },
] as const;

/** `from` and `to`: the first and last candle inside the window. */
export interface SessionSpan {
  name: string;
  short: string;
  token: string;
  from: number;
  to: number;
}

const DAY = 86_400;
const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" });
/** Seconds at which a New York day (given as its UTC midnight) begins. The clock changes on Sundays, while the market is closed, so noon speaks for the day. */
const nyMidnight = (day: number) => day + (12 - Number(hour.format((day + DAY / 2) * 1000))) * 3600;

/** Candles of four hours or a day are longer than the windows. */
export const hasSessions = (tf: string) => tf !== "4h" && tf !== "1d";

export function sessionSpans(candles: readonly Pick<Candle, "time">[]): SessionSpan[] {
  if (!candles.length) return [];
  const out: SessionSpan[] = [];
  const end = candles[candles.length - 1].time;
  for (let day = Math.floor(candles[0].time / DAY) * DAY - DAY; day <= end; day += DAY) {
    const start = nyMidnight(day);
    for (const { name, short, token, from: a, to: b } of SESSIONS) {
      const to = candleAt(candles, start + b * 60 - 1);
      const before = candleAt(candles, start + a * 60 - 1);
      const from = candles[before].time >= start + a * 60 ? before : before + 1;
      if (from <= to && candles[to].time >= start + a * 60 && candles[to].time < start + b * 60) out.push({ name, short, token, from, to });
    }
  }
  return out;
}

/** "London 12:30–15:30" for each window, in Indian time on the day of `now`: it moves by an hour with New York's clock. */
export function sessionHours(now: number): string {
  const start = nyMidnight(Math.floor(now / DAY) * DAY);
  const at = (m: number) => new Date((start + m * 60) * 1000).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  return `${SESSIONS.map((s) => `${s.name} ${at(s.from)}–${at(s.to)}`).join(", ")} IST`;
}

const KEY = "mc_fx_sessions_v1";
/** Whether the forex charts shade the sessions; one choice for all of them, kept in this browser. */
export function useSessions(): [boolean, () => void] {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(KEY) !== "off";
    } catch {
      return true; // blocked storage
    }
  });
  const toggle = () => {
    setOn(!on);
    try {
      localStorage.setItem(KEY, on ? "off" : "on");
    } catch {
      /* blocked storage */
    }
  };
  return [on, toggle];
}
