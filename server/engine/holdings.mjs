/** What a portfolio page needs about its stocks, from the company tables in ClickHouse (server/company fills them). */
import { createClickHouse, jsonLines, stringArray } from "../lib/clickhouse.mjs";
import { SYMBOL_RE } from "./candleStore.mjs";
import { EngineInputError } from "./rules.mjs";

export const MAX_HOLDINGS = 1000;
const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

export function parseHoldingsQuery(body) {
  const pick = (list, re) => {
    if (list !== undefined && !Array.isArray(list)) throw new EngineInputError("symbols and isins must be lists");
    return [...new Set((list ?? []).filter((s) => typeof s === "string" && re.test(s)))];
  };
  const q = { symbols: pick(body?.symbols, SYMBOL_RE), isins: pick(body?.isins, ISIN_RE) };
  if (q.symbols.length + q.isins.length > MAX_HOLDINGS) throw new EngineInputError(`At most ${MAX_HOLDINGS} stocks`);
  return q;
}

export function createHoldingsReader(db) {
  const query = createClickHouse(db);
  return async function read({ symbols, isins }) {
    if (!symbols.length && !isins.length) return { stocks: [] };
    const params = { s: stringArray(symbols), i: stringArray(isins) };
    const ask = async (sql, p) => jsonLines(await query(`${sql} FORMAT JSONCompactEachRow`, { params: p }));
    const list = await ask("SELECT symbol, isin, name, sector, kind FROM companies FINAL WHERE symbol IN {s:Array(String)} OR isin IN {i:Array(String)}", params);
    const all = { s: stringArray([...new Set([...symbols, ...list.map(([s]) => s)])]) };
    const [closes, live, actions, old] = await Promise.all([
      ask("SELECT symbol, arraySort(groupArray((toString(day), close))) FROM (SELECT symbol, day, close FROM candles_1d FINAL WHERE symbol IN {s:Array(String)} AND day > today() - 30 ORDER BY symbol DESC, day DESC LIMIT 2 BY symbol) GROUP BY symbol", all),
      ask("SELECT symbol, toString(toDate(max(ts), 'Asia/Kolkata')), argMax(close, ts) FROM candles_1m WHERE symbol IN {s:Array(String)} AND ts >= toStartOfDay(now(), 'Asia/Kolkata') GROUP BY symbol", all),
      ask("SELECT symbol, toString(day), kind, value FROM corporate_actions FINAL WHERE symbol IN {s:Array(String)} AND day >= '2001-01-01' ORDER BY day", all),
      // The high of 31 January 2018 sets the lowest cost of shares bought before it (long-term gains tax).
      ask("SELECT symbol, argMax(high, day) FROM candles_1d FINAL WHERE symbol IN {s:Array(String)} AND day BETWEEN '2018-01-15' AND '2018-01-31' GROUP BY symbol", all),
    ]);
    const by = (rows) => new Map(rows.map(([s, ...v]) => [s, v]));
    const [closeOf, liveOf, highOf] = [by(closes), by(live), by(old)];
    const stocks = new Map(list.map(([symbol, isin, name, sector, kind]) => [symbol, { symbol, isin, name, sector, kind }]));
    return {
      stocks: [...stocks.values()].map((s) => {
        const days = closeOf.get(s.symbol)?.[0] ?? [];
        const [liveDay, livePrice] = liveOf.get(s.symbol) ?? [];
        const last = days.at(-1);
        const newer = liveDay && (!last || liveDay > last[0]);
        const prev = newer ? last : days.at(-2);
        return { ...s, price: newer ? livePrice : (last?.[1] ?? null), day: newer ? liveDay : (last?.[0] ?? null), prev: prev?.[1] ?? null, high2018: highOf.get(s.symbol)?.[0] ?? null, actions: actions.filter(([x]) => x === s.symbol).map(([, day, kind, value]) => ({ day, kind, value })) };
      }),
    };
  };
}
