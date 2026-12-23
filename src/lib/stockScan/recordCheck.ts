/** Checks a replay against what the NK F&O Screener recorded live. */
import type { ScanRecords } from "@/lib/alerts/serverEngine";
import type { IntradayRow } from "../../../server/engine/shared/intradayScan.mjs";

export interface RecordCheck {
  /** Days recorded to the end; only these are compared. */
  days: number;
  same: number;
  /** Signalled both times, at another candle or price. */
  changed: IntradayRow[];
  onlyLive: IntradayRow[];
  onlyReplay: IntradayRow[];
  liveNet: number;
  replayNet: number;
  /** Median minutes between a signal's candle and the scan that first showed it. */
  delay: number | null;
}

const IST_MIN = 330;
const key = (r: IntradayRow) => `${r.day}:${r.symbol}`;
const netOf = (rows: readonly IntradayRow[]) => rows.reduce((a, r) => a + (r.money?.net ?? 0), 0);

export function checkAgainstRecord(records: ScanRecords, replay: readonly IntradayRow[]): RecordCheck {
  const days = new Set(records.days.filter((d) => d.complete).map((d) => d.day));
  const live = records.rows.filter((r) => r.first && days.has(r.row.day));
  const again = new Map(replay.filter((r) => r.entry !== null && days.has(r.day)).map((r) => [key(r), r]));
  const out: RecordCheck = {
    days: days.size,
    same: 0,
    changed: [],
    onlyLive: [],
    onlyReplay: [],
    liveNet: netOf(live.map((r) => r.row)),
    replayNet: netOf([...again.values()]),
    delay: null,
  };
  const delays: number[] = [];
  for (const { first, seenAt } of live) {
    if (!first || first.entry === null || first.signalAt === null) continue;
    if (seenAt !== null) delays.push((Math.floor(seenAt / 60_000 + IST_MIN) % 1440) - first.signalAt);
    const twin = again.get(key(first));
    again.delete(key(first));
    if (!twin?.entry) out.onlyLive.push(first);
    // The feed corrects candles a little after the fact: 0.1% is still the same signal.
    else if (twin.signalAt === first.signalAt && Math.abs(twin.entry / first.entry - 1) <= 0.001) out.same++;
    else out.changed.push(first);
  }
  out.onlyReplay = [...again.values()];
  delays.sort((a, b) => a - b);
  if (delays.length) out.delay = delays[Math.floor(delays.length / 2)];
  return out;
}
