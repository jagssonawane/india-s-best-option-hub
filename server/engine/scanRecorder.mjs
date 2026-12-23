/**
 * Daily record of the NK F&O Screener in ClickHouse (HTTP interface, no driver).
 *
 * Append-only: every scan adds its rows, nothing is rewritten. The newest row of a stock is its result;
 * its first row with an entry is what the screener showed live, which is what a replay is checked against.
 * `nk_scan_runs` holds one line per scan, so a day without a signal still counts as recorded.
 */
import { EngineInputError } from "./rules.mjs";

const TIMEOUT_MS = 10_000;
const MAX_PENDING = 200; // about a day and a half of scans while the database is down
export const MAX_RECORD_DAYS = 186;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS nk_scans (
    scanned_at DateTime('Asia/Kolkata'), day Date, scanner LowCardinality(String), level LowCardinality(String),
    held_back UInt8, symbol LowCardinality(String), side LowCardinality(String), status LowCardinality(String),
    signal_minute Nullable(UInt16), entry Nullable(Float64), stop Nullable(Float64), exit Nullable(Float64),
    last Float64, result_pct Nullable(Float64), net Nullable(Float64), detail String CODEC(ZSTD)
  ) ENGINE = MergeTree PARTITION BY toYYYYMM(day) ORDER BY (scanner, level, held_back, day, symbol, scanned_at)`,
  `CREATE TABLE IF NOT EXISTS nk_scan_runs (
    scanned_at DateTime('Asia/Kolkata'), day Date, scanner LowCardinality(String), level LowCardinality(String),
    held_back UInt8, checked UInt16, listed UInt16, complete UInt8
  ) ENGINE = MergeTree PARTITION BY toYYYYMM(day) ORDER BY (scanner, level, held_back, day, scanned_at)`,
];

/** The settings a scan ran with. Fire and Forget has none of its own. */
const settings = (scanner, level, require) => (scanner === "fire" ? { level: "", held_back: 0 } : { level, held_back: require ? 1 : 0 });

/** Rows of both tables for one scan. */
export function scanRows({ at, day, scanner, level, require, checked, complete, rows }) {
  const key = { scanned_at: Math.floor(at / 1000), day, scanner, ...settings(scanner, level, require) };
  return {
    runs: [{ ...key, checked, listed: rows.length, complete: complete ? 1 : 0 }],
    scans: rows.map((r) => ({
      ...key, symbol: r.symbol, side: r.side, status: r.status, signal_minute: r.signalAt, entry: r.entry, stop: r.stop,
      exit: r.exit, last: r.last, result_pct: r.resultPct, net: r.money?.net ?? null, detail: JSON.stringify(r),
    })),
  };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (s) => typeof s === "string" && ISO.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.slice(0, 10) === s;

export function parseRecordQuery(params) {
  const q = Object.fromEntries(["scanner", "level", "require", "from", "to"].map((k) => [k, params.get(k)]));
  if (q.scanner !== "r1r3" && q.scanner !== "fire") throw new EngineInputError("scanner must be r1r3 or fire");
  if (q.level !== "r1" && q.level !== "r2") throw new EngineInputError("level must be r1 or r2");
  if (q.require !== "true" && q.require !== "false") throw new EngineInputError("require must be true or false");
  if (!isDay(q.from) || !isDay(q.to) || q.from > q.to) throw new EngineInputError("from and to must be days, oldest first");
  if ((Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 >= MAX_RECORD_DAYS) throw new EngineInputError(`At most ${MAX_RECORD_DAYS} days at once`);
  return { ...q, require: q.require === "true" };
}

export function createScanRecorder({ url, user = "default", password = "", database = "optionhub", fetchImpl = globalThis.fetch, logger = () => undefined }) {
  let ready = false;
  let pending = [];
  let flushing = null;
  let lastSavedAt = null;
  let error = null;

  async function query(sql, { params = {}, body } = {}) {
    const u = new URL(url);
    u.searchParams.set("database", database);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(`param_${k}`, String(v));
    if (body !== undefined) u.searchParams.set("query", sql);
    let res;
    try {
      res = await fetchImpl(u, { method: "POST", headers: { "X-ClickHouse-User": user, "X-ClickHouse-Key": password }, body: body ?? sql, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new Error("The database is not answering. Start its Docker container.");
    }
    const text = await res.text();
    if (!res.ok) throw new Error(`The database refused the request: ${text.slice(0, 160)}`);
    return text;
  }

  async function prepare() {
    if (ready) return;
    for (const sql of SCHEMA) await query(sql);
    ready = true;
  }

  const insert = (table, rows) => (rows.length ? query(`INSERT INTO ${table} FORMAT JSONEachRow`, { body: rows.map((r) => JSON.stringify(r)).join("\n") }) : null);

  /** Write what is waiting. Never throws: a scan must not fail because its record did. */
  function flush() {
    if (!pending.length) return Promise.resolve();
    flushing ??= (async () => {
      try {
        await prepare();
        while (pending.length) {
          const batch = pending[0];
          // The run goes last: a day only counts as recorded once its rows are in.
          await insert("nk_scans", batch.scans);
          await insert("nk_scan_runs", batch.runs);
          if (pending[0] === batch) pending.shift();
          lastSavedAt = batch.runs[0].scanned_at * 1000;
        }
        error = null;
      } catch (e) {
        ready = false; // the tables are checked again, in case the database was replaced
        const message = String(e?.message || e).slice(0, 220);
        if (message !== error) logger(`[engine] screener record: ${message}`);
        error = message;
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  }

  function save(scan) {
    // shortcut: scans waiting for the database are kept in memory only, use a file if the database is often down
    pending = [...pending, scanRows(scan)].slice(-MAX_PENDING);
    return flush();
  }

  /** Recorded days, and per stock its last state and its first signal as seen live. */
  async function read(q) {
    try {
      await prepare();
      const s = settings(q.scanner, q.level, q.require);
      const params = { scanner: q.scanner, level: s.level, held: s.held_back, from: q.from, to: q.to };
      const where = "WHERE scanner = {scanner:String} AND level = {level:String} AND held_back = {held:UInt8} AND day BETWEEN {from:Date} AND {to:Date}";
      const lines = (text) => text.split("\n").filter(Boolean).map((l) => JSON.parse(l));
      const [days, rows] = await Promise.all([
        query(`SELECT toString(day) AS d, max(complete) AS complete FROM nk_scan_runs ${where} GROUP BY day ORDER BY day DESC FORMAT JSONEachRow`, { params }),
        query(
          `SELECT argMax(detail, scanned_at) AS latest, argMinIf(detail, scanned_at, entry IS NOT NULL) AS first,
             toUnixTimestamp(minIf(scanned_at, entry IS NOT NULL)) AS seen
           FROM nk_scans ${where} GROUP BY day, symbol ORDER BY day DESC, symbol FORMAT JSONEachRow`,
          { params },
        ),
      ]);
      return {
        error: null,
        days: lines(days).map((x) => ({ day: x.d, complete: Number(x.complete) === 1 })),
        rows: lines(rows).map((x) => ({ row: JSON.parse(x.latest), first: x.first ? JSON.parse(x.first) : null, seenAt: x.first ? Number(x.seen) * 1000 : null })),
      };
    } catch (e) {
      ready = false;
      return { error: String(e?.message || e).slice(0, 220), days: [], rows: [] };
    }
  }

  return { save, flush, read, status: () => ({ configured: true, lastSavedAt, error, waiting: pending.length }) };
}
