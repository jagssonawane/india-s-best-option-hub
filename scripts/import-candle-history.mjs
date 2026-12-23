#!/usr/bin/env node
/**
 * One-time copy of candles from Parquet files into Option Hub's ClickHouse.
 *   node --env-file=.env scripts/import-candle-history.mjs <folder with 1min/*.parquet and 1D/*.parquet> [SYMBOL ...]
 *
 * Columns: symbol, timestamp (UTC), open, high, low, close, volume. The folder is mounted read-only.
 * Copies the stocks the background scan follows and the indices. Safe to run again: a candle that is
 * there already is replaced, and candles saved later by Option Hub win.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CANDLE_SCHEMA, INDEX_SYMBOLS, SYMBOL_RE } from "../server/engine/candleStore.mjs";
import { createClickHouse } from "../server/lib/clickhouse.mjs";
import { RENAMED } from "../server/engine/candleSources.mjs";

const IMAGE = "clickhouse/clickhouse-server:26.8.51.4-alpine";
const BATCH = 35;
const OLD = "toDateTime('2020-01-01 00:00:00')"; // older than anything Option Hub saves itself
const src = resolve(process.argv[2] ?? "");
if (!process.argv[2] || !existsSync(`${src}/1min`) || !existsSync(`${src}/1D`)) {
  console.error("Give the folder that holds 1min/ and 1D/.");
  process.exit(1);
}
const state = JSON.parse(readFileSync(new URL("../.cache/engine/state.json", import.meta.url), "utf8"));
const only = process.argv.slice(3);
const symbols = [...new Set(only.length ? only : [...INDEX_SYMBOLS, ...(state.scanners?.symbols ?? [])])].filter((s) => SYMBOL_RE.test(s));
if (!only.length && symbols.length === INDEX_SYMBOLS.length) console.warn("No stock list yet: switch the background scan on once. Copying the indices only.");

const query = createClickHouse({ url: process.env.CLICKHOUSE_URL, user: process.env.CLICKHOUSE_USER, password: process.env.CLICKHOUSE_PASSWORD });
for (const sql of CANDLE_SCHEMA) await query(sql);

/** The names a symbol has in the files. A renamed stock can be there under both. */
const fileNames = (s) => (s === "INDIAVIX" ? ["INDIA VIX"] : RENAMED[s] ? [s, RENAMED[s]] : [s]);

function copy(table, columns, select) {
  const run = spawnSync(
    "docker",
    // The password reaches the container through the environment, never through its arguments.
    ["run", "--rm", "-m", "3g", "--network", "optionhub-db_default", "-e", "CLICKHOUSE_USER", "-e", "CLICKHOUSE_PASSWORD", "-v", `${src}:/d:ro`, IMAGE, "sh", "-ec",
      'set -o pipefail; clickhouse local --max_threads 6 --query "$1 FORMAT Native" | clickhouse client --host clickhouse --user "$CLICKHOUSE_USER" --password "$CLICKHOUSE_PASSWORD" --database optionhub --query "INSERT INTO $0 FORMAT Native"',
      `${table} (${columns})`, select],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  if (run.status !== 0) throw new Error(`Copying into ${table} failed`);
}

const good = "open > 0 AND close > 0 AND low > 0 AND high >= low";
const volume = "toUInt64(greatest(ifNull(volume, 0), 0)) AS volume, 'history' AS source";
for (let i = 0; i < symbols.length; i += BATCH) {
  const batch = symbols.slice(i, i + BATCH);
  const pairs = batch.flatMap((s) => fileNames(s).map((name) => [name, s]));
  const names = pairs.map(([name]) => name);
  const quoted = (list) => list.map((s) => `'${s}'`).join(",");
  const symbol = `transform(symbol, [${quoted(names)}], [${quoted(pairs.map(([, s]) => s))}], '') AS symbol`;
  const from = (dir) => `FROM file('/d/${dir}/*.parquet') WHERE symbol IN (${quoted(names)}) AND ${good}`;
  const t = Date.now();
  copy("candles_1m", "symbol, ts, open, high, low, close, volume, source, saved_at", `SELECT ${symbol}, toDateTime(timestamp) AS ts, open, high, low, close, ${volume}, ${OLD} AS saved_at ${from("1min")}`);
  copy("candles_1d", "symbol, day, open, high, low, close, volume, source, saved_at", `SELECT ${symbol}, toDate32(timestamp, 'Asia/Kolkata') AS day, open, high, low, close, ${volume}, ${OLD} AS saved_at ${from("1D")}`);
  console.log(`${Math.min(i + BATCH, symbols.length)} of ${symbols.length} symbols, ${Math.round((Date.now() - t) / 1000)} s`);
}

await query(
  `INSERT INTO candle_days (symbol, day, step, bars, source, saved_at)
   SELECT symbol, toDate32(ts, 'Asia/Kolkata') AS day, 1, count(), 'history', ${OLD}
   FROM candles_1m WHERE source = 'history' AND symbol IN (${symbols.map((s) => `'${s}'`).join(",")}) GROUP BY symbol, day SETTINGS final = 1`,
  { timeoutMs: 300_000 },
);
console.log("Done.");
