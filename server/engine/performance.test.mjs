import { afterEach, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPerformance, scanResult, tradesOf } from "./performance.mjs";
import { playbookText, signalText } from "./scanReport.mjs";
import { createEngineStore, createTriggerLog } from "./store.mjs";

const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const T = Date.parse("2026-12-29T08:00:00Z"); // 13:30 IST
const L = { r1: 1, r2: 2, r3: 4337.67, s2: 1808.23, s3: 1789.03 };
const signal = (o) => signalText([{ signalAt: 585, levels: L, checks: { a: [true, ""] }, ...o }], new Map());

it("reads the trades back from the texts the scanners write", () => {
  const up = tradesOf({ seq: 1, ts: T, type: "scan_r1r3_signals", message: signal({ scanner: "r1r3", symbol: "M&M", entry: 4334.3, stop: 4308.3 }) });
  expect(up).toMatchObject([{ id: "1:0", kind: "r1r3", symbol: "M&M", side: 1, entry: 4334.3, stop: 4308.3, target: 4337.67, digits: 2 }]);
  // Already below S2 at the signal: S3 is the goal.
  const fire = (entry) => tradesOf({ seq: 1, ts: T, type: "scan_fire_signals", message: signal({ scanner: "fire", symbol: "HYUNDAI", entry }) })[0];
  expect(fire(1802.7)).toMatchObject({ kind: "fire", side: -1, stop: null, target: 1789.03 });
  expect(fire(1812)).toMatchObject({ target: 1808.23 });

  const idea = { digits: 5, side: -1, order: "limit", entry: 1.27972, ends: T / 1000, stop: 1.28065, pips: 9.3, tp1: 1.27853, tp2: 1.27668, rr: 3.3, strength: { word: "Weak", h1: 1, h4: 1 }, pip_usd: 10, why: "x", past: null };
  for (const order of ["limit", "market"])
    expect(tradesOf({ seq: 2, ts: T, id: "hub:playbook:GBPUSD sell, CRT Turtle Soup:GBPUSD:CRT Turtle Soup:-1:1798552800", type: "scan_playbook", message: playbookText({ ...idea, order }) })).toMatchObject([
      { kind: "playbook", symbol: "GBPUSD", strat: "CRT Turtle Soup", side: -1, entry: 1.27972, stop: 1.28065, target: 1.27668, at: 1798552800 },
    ]);

  const ict = tradesOf({ seq: 3, ts: T, type: "scan_ict_swing", message: "360ONE: Order block + 50% pullback after a break\nBuy 1295.00, stop 1222.20, target 1440.61\nABDL: Break of structure\nBuy 854.40, stop 765.08, target 1033.04\nand 3 more" });
  expect(ict.map((r) => [r.id, r.symbol, r.strat, r.entry])).toEqual([["3:0", "360ONE", "Order block + 50% pullback after a break", 1295], ["3:1", "ABDL", "Break of structure", 854.4]]);
});

it("counts the screener's results in R", () => {
  const up = { kind: "r1r3", ts: T, entry: 100, stop: 98, target: 103 };
  expect(scanResult(up, { status: "stopped", entry: 100, resultPct: -2, exit: 98, endedAt: 600 })).toMatchObject({ status: "stop", r: -1, endedAt: Date.parse("2026-12-29T10:00:00+05:30") / 1000 });
  expect(scanResult(up, { status: "signal", entry: 100, resultPct: 1, exit: null, endedAt: null })).toMatchObject({ status: "active", r: 0.5 });
  // Fire and Forget reached its goal, but its rule holds until 15:15, when it was a loss.
  expect(scanResult({ kind: "fire", ts: T, entry: 100, stop: null, target: 99 }, { status: "target", entry: 100, resultPct: -0.5, exit: 100.5, endedAt: 915, note: "Reached S2" })).toMatchObject({ status: "closed", r: -0.5, note: "Reached S2 on the way, result at 15:15" });
  expect(scanResult(up, undefined)).toEqual({ status: "unknown" });
});

it("follows each alert until it ends, keeps it after the log is gone, and survives one source being off", async () => {
  const dir = mkdtempSync(join(tmpdir(), "perf-"));
  dirs.push(dir);
  const clock = { t: T };
  const store = createEngineStore(dir);
  const log = createTriggerLog(store.logDir, { now: () => clock.t });
  await log.append({ ts: T, type: "scan_ict_fx", message: "EURUSD: Order block\nBuy 1.10000, stop 1.09000, target 1.12000\nUSDJPY: Order block\nBuy 150.000, stop 149.000, target 152.000" });
  await log.append({ ts: T, type: "scan_r1r3_signals", message: signal({ scanner: "r1r3", symbol: "TCS", entry: 100, stop: 98 }) });
  await log.append({ ts: T, type: "scan_r1r3_update", message: "TCS 101.00 at 09:45, stop 98.00, R3 103.00" });
  // One idea, told as a waiting order and again when it was filled, is one trade.
  for (const type of ["playbook", "fvg"]) await log.append({ ts: T, id: `hub:${type}:x:GBPUSD:Unicorn:1:1798552800`, type: `scan_${type}`, message: "Buy limit 1.27000\nStop 1.26000 (100 pips)\nHalf out at 1.28000, the rest at 1.29000 (2R)" });
  const asked = [];
  let desk = async (signals) => (asked.push(signals.map((s) => s.sym)), Object.fromEntries(signals.map((s) => [s.id, s.sym === "EURUSD" ? { status: "target", r: 1.9, exit: 1.12, endedAt: 5 } : { status: "active", r: 0.2, exit: null, endedAt: null }])));
  const recorder = { read: async (q) => ({ error: null, days: [], rows: q.level === "r2" ? [{ row: { day: "2026-12-29", symbol: "TCS", status: "signal", entry: 100, resultPct: 1, exit: null, endedAt: null } }] : [] }) };
  const make = () => createPerformance({ store, log, recorder, trackSignals: (s) => desk(s), scanners: () => ({ level: "r2", require: false }), now: () => clock.t });
  const first = make();
  await first.tick();
  expect(first.read(30).rows.map((r) => [r.symbol, r.status, r.r])).toEqual([["GBPUSD", "active", 0.2], ["TCS", "active", 0.5], ["USDJPY", "active", 0.2], ["EURUSD", "target", 1.9]]);
  expect(await first.tick()).toBe(false); // not every 30 seconds

  clock.t += 60 * 86_400_000; // two months later, after a restart
  await log.prune();
  const later = make();
  await later.tick();
  expect(asked).toEqual([["EURUSD", "USDJPY", "GBPUSD"], ["USDJPY", "GBPUSD"]]); // an ended trade is not asked for again
  expect(later.read(90).rows).toHaveLength(4);
  expect(later.read(30).rows).toHaveLength(0);

  desk = async () => { throw new Error("desk-off"); };
  clock.t += 3_600_000;
  await later.tick();
  expect(later.read(90)).toMatchObject({ error: "desk-off", rows: [{ symbol: "GBPUSD" }, { symbol: "TCS" }, { symbol: "USDJPY", status: "active" }, { symbol: "EURUSD", status: "target" }] });
});
