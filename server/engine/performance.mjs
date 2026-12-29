/**
 * How the trade alerts ended. The trigger log is the list of what was sent: every message that names an entry becomes a row
 * in trades.json, which outlives the log. Price alerts, lists and updates name no trade, so they have no row.
 *
 * Forex and swing alerts are followed by the desk service (services/desk/track.py), the NK F&O Screener's by its own record.
 */
import { istDateOf } from "./store.mjs";

export const KEEP_DAYS = 365;
const DAY_MS = 86_400_000;
const EVERY_MS = 15 * 60_000;
const RETRY_MS = 2 * 60_000;
/** Without candles for this long, an alert's end will not be found any more. */
const GIVE_UP_MS = 10 * DAY_MS;
const FINAL = new Set(["target", "stop", "closed", "missed", "cancelled"]);
const TYPES = ["scan_ict_fx", "scan_ict_swing", "scan_playbook", "scan_fvg", "scan_signals", "scan_r1r3_signals", "scan_fire_signals"];

const N = "(\\d[\\d,]*(?:\\.\\d+)?)";
const BREAKOUT = new RegExp(`^(\\S+) ${N} at \\d\\d:\\d\\d, stop ${N}, R3 ${N}`);
const FIRE = new RegExp(`^(\\S+) ${N} at \\d\\d:\\d\\d, S2 ${N}, S3 ${N}`);
const ICT = new RegExp(`^([A-Z0-9&-]+): (.+)\\nBuy ${N}, stop ${N}, target ${N}`, "gm");
const IDEA = /:([A-Z]{6}):([^:]+):(-?1):(\d+)$/;
const num = (s) => Number(s.replaceAll(",", ""));

/** The trades one message told about. Stop is null for Fire and Forget, which has none. */
export function tradesOf(e) {
  const row = (kind, symbol, strat, side, entry, stop, target, more) => ({
    kind, symbol, strat, side, ts: e.ts, entry: num(entry), stop: stop && num(stop), target: num(target), digits: entry.split(".")[1]?.length ?? 0, ...more,
  });
  const rows = [];
  if (e.type === "scan_playbook" || e.type === "scan_fvg") {
    const id = IDEA.exec(e.id);
    const [entry, stop, target] = [`^(?:Buy|Sell) (?:limit|now, near) ${N}`, `^Stop ${N}`, `the rest at ${N}`].map((re) => new RegExp(re, "m").exec(e.message)?.[1]);
    if (id && entry && stop && target) rows.push(row("playbook", id[1], id[2], Number(id[3]), entry, stop, target, { at: Number(id[4]) }));
  } else if (/^scan_ict_/.test(e.type)) {
    for (const m of e.message.matchAll(ICT)) rows.push(row(e.type.slice(5), m[1], m[2], 1, m[3], m[4], m[5]));
  } else {
    for (const line of e.message.split("\n")) {
      const up = BREAKOUT.exec(line);
      const down = up ? null : FIRE.exec(line);
      if (up) rows.push(row("r1r3", up[1], null, 1, up[2], up[3], up[4]));
      // S2 is the goal unless the price had already passed it.
      if (down) rows.push(row("fire", down[1], null, -1, down[2], null, num(down[2]) > num(down[3]) ? down[3] : down[4]));
    }
  }
  return rows.map((r, i) => ({ id: `${e.seq}:${i}`, ...r, status: "unknown", fill: null, r: null, exit: null, endedAt: null, note: "" }));
}

const SCAN_STATUS = { signal: "active", target: "target", stopped: "stop", closed: "closed", invalid: "closed" };

/** The screener's own result of a stock in R. Fire and Forget names no stop: its R is the distance to its first goal. */
export function scanResult(t, rec) {
  const status = SCAN_STATUS[rec?.status];
  if (!status || !Number.isFinite(rec.resultPct)) return { status: "unknown" };
  const risk = Math.abs(t.entry - (t.stop ?? t.target));
  const fire = t.kind === "fire";
  return {
    // Its rule holds until 15:15 whatever was reached on the way, so that is where the result comes from.
    status: fire && status === "target" ? "closed" : status,
    r: risk > 0 ? ((rec.resultPct / 100) * rec.entry) / risk : null,
    exit: rec.exit,
    endedAt: rec.endedAt === null ? null : Date.parse(`${istDateOf(t.ts)}T00:00:00+05:30`) / 1000 + rec.endedAt * 60,
    note: fire && rec.status === "target" ? `${rec.note} on the way, result at 15:15` : (rec.note ?? ""),
  };
}

export function createPerformance({ store, log, recorder, trackSignals, scanners, now, logger = () => undefined }) {
  const saved = store.loadTrades();
  let cursor = saved?.cursor ?? 0;
  // shortcut: one file, rewritten when a result changes; move it to the database above some 50,000 rows
  let rows = Array.isArray(saved?.rows) ? saved.rows : [];
  let at = saved?.at ?? null;
  let error = null;
  let nextAt = 0;
  let busy = false;

  /** New messages since the last look. */
  async function collect() {
    for (let more = true; more; ) {
      const page = await log.read({ since: cursor, limit: 500, types: TYPES });
      // An idea can be told twice: as a waiting order, and when its entry is reached.
      const told = (r) => r.at !== undefined && rows.some((o) => o.at === r.at && o.symbol === r.symbol && o.strat === r.strat && o.side === r.side);
      for (const r of page.entries.flatMap(tradesOf)) if (!told(r)) rows.push(r);
      cursor = page.entries.at(-1)?.seq ?? cursor;
      more = page.next !== null;
    }
    rows = rows.filter((r) => r.ts > now() - KEEP_DAYS * DAY_MS);
  }

  async function scanResults(open) {
    const out = {};
    const { level, require } = scanners();
    for (const scanner of ["r1r3", "fire"]) {
      const mine = open.filter((r) => r.kind === scanner);
      if (!mine.length || !recorder) continue;
      const days = mine.map((r) => istDateOf(r.ts)).sort();
      const got = await recorder.read({ scanner, level, require, from: days[0], to: days.at(-1) });
      if (got.error) throw new Error(`the screener's record: ${got.error}`);
      const byKey = new Map(got.rows.map((x) => [`${x.row.day}:${x.row.symbol}`, x.row]));
      for (const t of mine) out[t.id] = scanResult(t, byKey.get(`${istDateOf(t.ts)}:${t.symbol}`));
    }
    return out;
  }

  async function deskResults(open) {
    const mine = open.filter((r) => r.kind !== "r1r3" && r.kind !== "fire").slice(0, 2000);
    if (!mine.length || !trackSignals) return {};
    return trackSignals(mine.map((r) => ({ id: r.id, kind: r.kind, sym: r.symbol, side: r.side, ts: r.ts / 1000, entry: r.entry, stop: r.stop, target: r.target, strat: r.strat?.slice(0, 60), at: r.at })));
  }

  async function tick() {
    const t = now();
    if (busy || t < nextAt) return false;
    busy = true;
    nextAt = t + EVERY_MS;
    try {
      await collect();
      const open = rows.filter((r) => !FINAL.has(r.status) && !(r.status === "unknown" && t - r.ts > GIVE_UP_MS));
      // One source being off does not hold up the other.
      const got = await Promise.allSettled([scanResults(open), deskResults(open)]);
      const found = Object.assign({}, ...got.map((g) => g.value));
      rows = rows.map((r) => (found[r.id] ? { ...r, ...found[r.id], r: found[r.id].r ?? null } : r));
      const failed = got.filter((g) => g.reason).map((g) => String(g.reason?.message || g.reason).slice(0, 160));
      error = failed.join(". ") || null;
      if (failed.length) nextAt = t + RETRY_MS;
      else at = t;
      store.saveTrades({ cursor, at, rows });
      return true;
    } catch (e) {
      error = String(e?.message || e).slice(0, 160);
      logger(`[engine] performance: ${error}`);
      return false;
    } finally {
      busy = false;
    }
  }

  const read = (days) => ({ rows: rows.filter((r) => r.ts > now() - days * DAY_MS).reverse(), at, error });
  return { tick, read };
}
