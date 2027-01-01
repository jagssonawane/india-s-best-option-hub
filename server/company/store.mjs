/** Company data in Option Hub's ClickHouse. Every table replaces a row that is saved again, so a run may repeat itself. */
import { createCandleStore } from "../engine/candleStore.mjs";
import { createClickHouse, jsonLines } from "../lib/clickhouse.mjs";
import { FACTS } from "./sources.mjs";

const TIMEOUT_MS = 60_000;
const CHUNK = 50_000;
const replacing = (order) => `ENGINE = ReplacingMergeTree(saved_at) ORDER BY (${order})`;
const SAVED = "saved_at DateTime DEFAULT now()";
const SYMBOL = "symbol LowCardinality(String)";

export const COMPANY_SCHEMA = [
  // last_seen stops moving when a company leaves the exchange; its history stays.
  `CREATE TABLE IF NOT EXISTS companies (${SYMBOL}, name String, kind LowCardinality(String), sector LowCardinality(String), industry LowCardinality(String),
    isin String, listed Nullable(Date32), next_results Nullable(Date32), last_seen Date32, ${SAVED}) ${replacing("symbol")}`,
  `CREATE TABLE IF NOT EXISTS index_members (index_name LowCardinality(String), day Date32, ${SYMBOL}, ${SAVED}) ${replacing("index_name, day, symbol")}`,
  `CREATE TABLE IF NOT EXISTS company_facts (${SYMBOL}, day Date32, ${Object.keys(FACTS).map((c) => `${c} Nullable(Float64)`).join(", ")}, ${SAVED}) ${replacing("symbol, day")}`,
  `CREATE TABLE IF NOT EXISTS financials (${SYMBOL}, period LowCardinality(String), item LowCardinality(String), ends Date32, value Float64, ${SAVED}) ${replacing("symbol, period, item, ends")}`,
  `CREATE TABLE IF NOT EXISTS corporate_actions (${SYMBOL}, day Date32, kind LowCardinality(String), value Float64, ${SAVED}) ${replacing("symbol, day, kind")}`,
  // When a company's full history was last read, how many candles Yahoo had, and the jumps no source explained:
  // do not test a strategy on a company with gaps.
  `CREATE TABLE IF NOT EXISTS price_loads (${SYMBOL}, bars UInt32, gaps UInt16, ${SAVED}) ${replacing("symbol")}`,
  `CREATE TABLE IF NOT EXISTS sync_runs (started_at DateTime, finished_at DateTime, price_day Nullable(Date32), companies UInt32, prices UInt32, loaded UInt32,
    waiting UInt32, held Array(String), problem String) ENGINE = MergeTree ORDER BY finished_at`,
];

export function createCompanyStore(db) {
  const query = createClickHouse(db);
  const candles = createCandleStore(db);
  const ask = async (sql, params) => jsonLines(await query(`${sql} FORMAT JSONCompactEachRow`, { params, timeoutMs: TIMEOUT_MS }));

  return {
    async prepare() {
      await candles.prepare();
      for (const sql of COMPANY_SCHEMA) await query(sql);
    },
    async insert(table, rows) {
      for (let i = 0; i < rows.length; i += CHUNK)
        await query(`INSERT INTO ${table} FORMAT JSONEachRow`, { body: rows.slice(i, i + CHUNK).map((r) => JSON.stringify(r)).join("\n"), timeoutMs: TIMEOUT_MS });
    },
    saveBars: (entries) => candles.saveDaily(entries),
    rescale: (symbol, split) => candles.rescale("candles_1d", symbol, split),

    /** Symbols whose daily candles the app's own candle sync keeps: those with 1-minute candles of the last days. */
    followed: async (since) => new Set((await ask("SELECT DISTINCT symbol FROM candle_days WHERE day >= {since:Date32}", { since })).map(([s]) => s)),
    /** Symbol → its last daily candles as [day, close], oldest first. */
    lastCloses: async () => new Map(await ask("SELECT symbol, arraySort(groupArray((toString(day), close))) FROM (SELECT symbol, day, close FROM candles_1d FINAL ORDER BY symbol DESC, day DESC LIMIT 10 BY symbol) GROUP BY symbol")),
    /** Symbol → { day it was read, candles }. */
    loads: async () => new Map((await ask("SELECT symbol, toString(toDate(saved_at, 'Asia/Kolkata')), bars FROM price_loads FINAL")).map(([s, day, bars]) => [s, { day, bars }])),
    /** "SYMBOL|day" of the bonus issues that came together with a split. */
    withBonus: async () => new Set((await ask("SELECT symbol, toString(day) FROM corporate_actions FINAL WHERE kind = 'bonus'")).map((r) => r.join("|"))),
    listed: async () => new Map(await ask("SELECT symbol, toString(listed) FROM companies FINAL WHERE listed IS NOT NULL")),
    lastStatements: async () => (await ask("SELECT toString(toDate(max(saved_at), 'Asia/Kolkata')) FROM financials HAVING count() > 0"))[0]?.[0] ?? null,
    /** Of the runs without a problem: end of the last one (ms), companies still waiting for prices, newest day with prices. */
    async lastRun() {
      const [[at, waiting, priceDay] = []] = await ask("SELECT toUnixTimestamp(max(finished_at)) * 1000, argMax(waiting, finished_at), toString(max(price_day)) FROM sync_runs WHERE problem = '' HAVING count() > 0");
      return at ? { at, waiting, priceDay } : null;
    },
  };
}
