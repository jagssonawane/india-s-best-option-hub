/**
 * Candles of the scanned stocks and the indices, kept in ClickHouse: 1-minute in `candles_1m`, the
 * exchange's daily candles in `candles_1d`. 5- and 15-minute candles are built from the 1-minute ones.
 *
 * Both tables replace a candle that is saved again (same symbol and time), so every writer may repeat
 * itself. `step` is 5 on days no source had in 1-minute candles. `candle_days` says which days are
 * complete; today's candles, saved while the market runs, only count once the evening run has read them again.
 */
import { createClickHouse, jsonLines, stringArray } from "../lib/clickhouse.mjs";

export const INDEX_SYMBOLS = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX", "INDIAVIX"];
export const SYMBOL_RE = /^[A-Z0-9&-]{1,20}$/;
const READ_MS = 60_000;
/** Read only the newest version of each candle; one candle never spans two months. */
const NEWEST = "SETTINGS final = 1, do_not_merge_across_partitions_select_final = 1";

const PRICES = ["open", "high", "low", "close"].map((c) => `${c} Float32 CODEC(Gorilla, ZSTD(1))`).join(", ");
export const CANDLE_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS candles_1m (
    symbol LowCardinality(String), ts DateTime CODEC(DoubleDelta, ZSTD(1)), ${PRICES}, volume UInt64 CODEC(T64, ZSTD(1)),
    step UInt8 DEFAULT 1, source LowCardinality(String), saved_at DateTime DEFAULT now() CODEC(ZSTD(1))
  ) ENGINE = ReplacingMergeTree(saved_at) PARTITION BY toYYYYMM(ts) ORDER BY (symbol, ts)`,
  `CREATE TABLE IF NOT EXISTS candles_1d (
    symbol LowCardinality(String), day Date32, ${PRICES}, volume UInt64, source LowCardinality(String), saved_at DateTime DEFAULT now()
  ) ENGINE = ReplacingMergeTree(saved_at) ORDER BY (symbol, day) SETTINGS index_granularity = 256`, // the usual 8192 rows span three companies: a read of one year scanned 25 times too much
  `CREATE TABLE IF NOT EXISTS candle_days (
    symbol LowCardinality(String), day Date32, step UInt8, bars UInt16, source LowCardinality(String), saved_at DateTime DEFAULT now()
  ) ENGINE = ReplacingMergeTree(saved_at) ORDER BY (symbol, day)`,
];

const whole = (v) => Math.max(0, Math.round(v || 0));
const midnight = (day) => Date.parse(`${day}T00:00:00+05:30`) / 1000;

/**
 * A split or bonus since a price was saved: { factor, until } or null. `saved` and `fresh` map a day to
 * its high. The days up to `until` are off by the same factor, the later ones are not off.
 */
export function splitOf(saved, fresh) {
  const days = [...saved.keys()].filter((d) => fresh.get(d) > 0 && saved.get(d) > 0).sort();
  const ratios = days.map((d) => fresh.get(d) / saved.get(d));
  const off = ratios.map((r) => Math.abs(r - 1) > 0.04);
  const count = off.lastIndexOf(true) + 1;
  if (!count || off.slice(0, count).includes(false)) return null;
  const factor = ratios[count - 1];
  // One odd day is a bad price, not a split: it needs two days that agree.
  if (count < 2 || ratios.slice(0, count).some((r) => Math.abs(r / factor - 1) > 0.02)) return null;
  return { factor, until: days[count - 1] };
}

/** Rows of [symbol, day, value] as symbol → day → value. */
function byDay(rows) {
  const out = new Map();
  for (const [symbol, day, value] of rows) (out.get(symbol) ?? out.set(symbol, new Map()).get(symbol)).set(day, value);
  return out;
}

export function createCandleStore(db) {
  const query = createClickHouse(db);
  let ready = null;
  const prepare = () =>
    (ready ??= (async () => {
      for (const sql of CANDLE_SCHEMA) await query(sql);
    })().catch((e) => {
      ready = null;
      throw e;
    }));
  const ask = async (sql, params, settings = NEWEST) => {
    await prepare();
    return jsonLines(await query(`${sql} ${settings} FORMAT JSONCompactEachRow`, { params, timeoutMs: READ_MS }));
  };
  const insert = async (table, rows) => {
    if (!rows.length) return;
    await prepare();
    await query(`INSERT INTO ${table} FORMAT JSONEachRow`, { body: rows.map((r) => JSON.stringify(r)).join("\n"), timeoutMs: READ_MS });
  };
  const list = (symbols) => stringArray(symbols.filter((s) => SYMBOL_RE.test(s)));

  return {
    prepare,

    /** Entries of { symbol, bars: [{ time (s), open, high, low, close, volume }], source, step, days }; `days` become complete. */
    async saveMinutes(entries) {
      await insert("candles_1m", entries.flatMap(({ symbol, bars, source, step = 1 }) => bars.map(({ time, ...b }) => ({ symbol, ts: time, ...b, volume: whole(b.volume), step, source }))));
      await insert("candle_days", entries.flatMap(({ symbol, source, step = 1, days = [] }) => days.map(({ day, bars }) => ({ symbol, day, step, bars, source }))));
    },

    /** Entries of { symbol, bars: [{ day, open, high, low, close, volume }], source }. */
    async saveDaily(entries) {
      await insert("candles_1d", entries.flatMap(({ symbol, bars, source }) => bars.map(({ day, open, high, low, close, volume }) => ({ symbol, day, open, high, low, close, volume: whole(volume), source }))));
    },

    /** Symbol → candles, oldest first, `from` to `to` (IST days, both included). A symbol without candles is absent. */
    async read(symbols, interval, from, to) {
      const params = { symbols: list(symbols), from: midnight(from), to: midnight(to) + 86_400 };
      // 15:30 and later is the closing print, not a candle of the session.
      const minutes = "FROM candles_1m WHERE symbol IN {symbols:Array(String)} AND ts >= toDateTime({from:UInt32}) AND ts < toDateTime({to:UInt32}) AND toHour(ts, 'Asia/Kolkata') * 60 + toMinute(ts, 'Asia/Kolkata') < 930";
      const merged = "argMin(open, ts), max(high), min(low), argMax(close, ts), sum(volume)";
      const rows =
        interval === "D"
          ? await ask(
              // A day the exchange's candle is not there for yet is built from its minutes.
              `SELECT symbol, d, o, h, l, c, v FROM (
                 SELECT symbol, toUnixTimestamp(toDateTime(toString(day), 'Asia/Kolkata')) + 33300 AS d, open AS o, high AS h, low AS l, close AS c, volume AS v
                 FROM candles_1d WHERE symbol IN {symbols:Array(String)} AND day BETWEEN {fromDay:Date32} AND {toDay:Date32}
                 UNION ALL
                 SELECT symbol, toUnixTimestamp(toStartOfDay(ts, 'Asia/Kolkata')) + 33300 AS d, ${merged}
                 ${minutes} AND ts >= toDateTime({recent:UInt32})
                   AND (symbol, toDate32(ts, 'Asia/Kolkata')) NOT IN (SELECT symbol, day FROM candles_1d WHERE symbol IN {symbols:Array(String)} AND day BETWEEN {fromDay:Date32} AND {toDay:Date32})
                 GROUP BY symbol, d
               ) ORDER BY symbol, d`,
              { ...params, fromDay: from, toDay: to, recent: Math.max(params.from, params.to - 8 * 86_400) },
            )
          : await ask(
              `SELECT symbol, intDiv(toUnixTimestamp(ts), {size:UInt32}) * {size:UInt32} AS t, ${merged} ${minutes} GROUP BY symbol, t ORDER BY symbol, t`,
              { ...params, size: Number(interval) * 60 },
            );
      const out = new Map();
      for (const [symbol, time, open, high, low, close, volume] of rows) {
        let bars = out.get(symbol);
        if (!bars) out.set(symbol, (bars = []));
        bars.push({ time, open, high, low, close, volume });
      }
      return out;
    },

    /** Symbol → time of its newest 1-minute candle of `day`. Older versions of a candle cannot change a maximum, so they need no removing. */
    async newestMinutes(symbols, day) {
      return new Map(await ask("SELECT symbol, toUnixTimestamp(max(ts)) FROM candles_1m WHERE symbol IN {symbols:Array(String)} AND ts >= toDateTime({from:UInt32}) AND ts < toDateTime({to:UInt32}) GROUP BY symbol", { symbols: list(symbols), from: midnight(day), to: midnight(day) + 86_400 }, ""));
    },

    /** Symbol → its complete days from `from` on. */
    async completeDays(symbols, from) {
      return new Map((await ask("SELECT symbol, groupArray(toString(day)) FROM candle_days WHERE symbol IN {symbols:Array(String)} AND day >= {from:Date32} GROUP BY symbol", { symbols: list(symbols), from })).map(([s, days]) => [s, new Set(days)]));
    },

    /** Symbol → day → high of its daily candle, from `from` on: also the days it traded. */
    dailyHighs: async (symbols, from) =>
      byDay(await ask("SELECT symbol, toString(day), high FROM candles_1d WHERE symbol IN {symbols:Array(String)} AND day >= {from:Date32} ORDER BY symbol, day", { symbols: list(symbols), from })),

    /** The same from the 1-minute candles. */
    minuteHighs: async (symbols, from) =>
      byDay(await ask("SELECT symbol, toString(toDate32(ts, 'Asia/Kolkata')) AS d, max(high) FROM candles_1m WHERE symbol IN {symbols:Array(String)} AND ts >= toDateTime({at:UInt32}) GROUP BY symbol, d", { symbols: list(symbols), at: midnight(from) })),

    /** Put the prices up to a day on the scale after a split. */
    async rescale(table, symbol, { factor, until }) {
      const [time, end] = table === "candles_1m" ? ["ts", "ts < toDateTime({end:UInt32})"] : ["day", "day <= {until:Date32}"];
      const extra = table === "candles_1m" ? ", step" : "";
      await prepare();
      await query(
        `INSERT INTO ${table} (symbol, ${time}, open, high, low, close, volume${extra}, source, saved_at)
         SELECT symbol, ${time}, open * {f:Float64}, high * {f:Float64}, low * {f:Float64}, close * {f:Float64}, toUInt64(volume / {f:Float64})${extra}, source, now()
         FROM ${table} WHERE symbol = {symbol:String} AND ${end} ${NEWEST}`,
        { params: { symbol, f: factor, until, end: midnight(until) + 86_400 }, timeoutMs: READ_MS },
      );
    },

    /** Newest daily candle per symbol. */
    async lastDays(symbols) {
      return new Map(await ask("SELECT symbol, toString(max(day)) FROM candles_1d WHERE symbol IN {symbols:Array(String)} GROUP BY symbol", { symbols: list(symbols) }, ""));
    },

    async coverage() {
      const [[symbols = 0, days = 0, from = null, to = null] = []] = await ask("SELECT uniqExact(symbol), uniqExact(day), toString(min(day)), toString(max(day)) FROM candle_days", {});
      return symbols ? { symbols, days, from, to } : null;
    },
  };
}
