/** What a portfolio page needs about its stocks, from the company tables in ClickHouse (server/company fills them). */
import { createClickHouse, jsonLines, stringArray } from "../lib/clickhouse.mjs";
import { SYMBOL_RE } from "./candleStore.mjs";
import { EngineInputError } from "./rules.mjs";

export const MAX_HOLDINGS = 1000;
const ISIN_RE = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

/**
 * The newest ratios, with ROCE: operating profit of 12 months on own capital plus debt. A lender's debt is its raw material,
 * not capital, so Finance has none. Last come the medians of the sector's companies from ₹1,000 crore up.
 */
const FACTS = `SELECT * FROM (
  SELECT f.symbol AS symbol, toString(f.day), f.pe, f.pb, f.roe, f.debt_to_equity, f.net_margin, f.sales_growth_year, f.profit_growth_year, f.dividend_yield, f.market_cap,
    if(f.pb > 0 AND c.sector != 'Finance', f.operating_margin * r.sales / (f.market_cap / f.pb + f.total_debt), NULL) AS roce,
    medianIf(f.pe, f.pe > 0 AND f.market_cap >= 1e10) OVER w, medianIf(f.pb, f.pb > 0 AND f.market_cap >= 1e10) OVER w, medianIf(roce, f.market_cap >= 1e10) OVER w
  FROM (SELECT * FROM company_facts FINAL ORDER BY symbol, day DESC LIMIT 1 BY symbol) AS f
  LEFT JOIN (SELECT symbol, sector, kind FROM companies FINAL) AS c ON c.symbol = f.symbol
  LEFT JOIN (SELECT symbol, sum(value) AS sales FROM (SELECT symbol, value FROM financials FINAL WHERE item = 'total_revenue' AND period = 'quarter' AND ends > {on:Date32} - 500 ORDER BY symbol, ends DESC LIMIT 4 BY symbol) GROUP BY symbol HAVING count() = 4) AS r ON r.symbol = f.symbol
  WINDOW w AS (PARTITION BY c.sector, c.kind)
) WHERE symbol IN {s:Array(String)} SETTINGS join_use_nulls = 1`;

export function parseHoldingsQuery(body) {
  const pick = (list, re) => {
    if (list !== undefined && !Array.isArray(list)) throw new EngineInputError("symbols and isins must be lists");
    return [...new Set((list ?? []).filter((s) => typeof s === "string" && re.test(s)))];
  };
  const q = { symbols: pick(body?.symbols, SYMBOL_RE), isins: pick(body?.isins, ISIN_RE), figures: body?.figures === true };
  for (const key of ["closesFrom", "candlesFrom"]) {
    const day = body?.[key];
    if (day === undefined) continue;
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new EngineInputError(`${key} must be a day like 2024-01-31`);
    q[key] = day < "2000-01-01" ? "2000-01-01" : day;
  }
  if (q.symbols.length + q.isins.length > MAX_HOLDINGS) throw new EngineInputError(`At most ${MAX_HOLDINGS} stocks`);
  return q;
}

export function createHoldingsReader(db) {
  const query = createClickHouse(db);
  const share = (v, digits = 2) => (Number.isFinite(v) ? Number(v.toFixed(digits)) : null);

  /** Price changes up to the last price, and the newest saved ratios (company_facts). */
  async function figures({ symbols, isins }) {
    const { stocks } = await read({ symbols, isins });
    const on = stocks.map((s) => s.day ?? "").sort().at(-1);
    if (!on) return { stocks: [] };
    const params = { s: stringArray(stocks.map((s) => s.symbol)), on };
    const ask = async (sql) => jsonLines(await query(`${sql} FORMAT JSONCompactEachRow`, { params }));
    // The last close up to ten days before a period began; 0 when the stock was not traded then.
    const at = (back) => `argMaxIf(close, day, day BETWEEN ${back} - 10 AND ${back})`;
    const month = (n) => `addMonths({on:Date32}, -${n})`;
    const [closes, facts] = await Promise.all([
      ask(`SELECT symbol, ${["({on:Date32} - 7)", month(1), month(3), month(6), month(12)].map(at).join(", ")} FROM candles_1d FINAL WHERE symbol IN {s:Array(String)} AND day >= ${month(13)} GROUP BY symbol`),
      ask(FACTS),
    ]);
    const by = (rows) => new Map(rows.map(([s, ...v]) => [s, v]));
    const [closeOf, factOf] = [by(closes), by(facts)];
    return {
      stocks: stocks.map((s) => {
        const old = closeOf.get(s.symbol) ?? [];
        const [day = null, pe, pb, roe, de, margin, salesGrowth, profitGrowth, dividend, marketCap, roce, sectorPe, sectorPb, sectorRoce] = factOf.get(s.symbol) ?? [];
        const known = { pe, pb, roe, de, margin, salesGrowth, profitGrowth, dividend, marketCap, roce, sectorPe, sectorPb, sectorRoce };
        return {
          symbol: s.symbol,
          change: Object.fromEntries(["w1", "m1", "m3", "m6", "y1"].map((k, i) => [k, s.price > 0 && old[i] > 0 ? share((s.price / old[i] - 1) * 100) : null])),
          day,
          ...Object.fromEntries(Object.entries(known).map(([k, v]) => [k, share(v ?? NaN)])),
        };
      }),
    };
  }

  /** Daily closes on the trading days of NIFTY, with today's last price while the market runs. A day without a trade is null. */
  async function closes({ symbols, closesFrom }) {
    const params = { s: stringArray([...new Set([...symbols, "NIFTY"])]), from: closesFrom };
    const ask = async (sql) => jsonLines(await query(`${sql} FORMAT JSONCompactEachRow`, { params, timeoutMs: 60_000 }));
    const [saved, live] = await Promise.all([
      ask("SELECT symbol, groupArray(toString(day)), groupArray(round(close, 2)) FROM (SELECT symbol, day, close FROM candles_1d FINAL WHERE symbol IN {s:Array(String)} AND day >= {from:Date32} ORDER BY symbol, day) GROUP BY symbol"),
      ask("SELECT symbol, toString(toDate(max(ts), 'Asia/Kolkata')), argMax(close, ts) FROM candles_1m WHERE symbol IN {s:Array(String)} AND ts >= toStartOfDay(now(), 'Asia/Kolkata') GROUP BY symbol"),
    ]);
    const of = new Map(saved.map(([symbol, days, prices]) => [symbol, new Map(days.map((d, i) => [d, prices[i]]))]));
    for (const [symbol, day, price] of live) {
      if (!of.has(symbol)) of.set(symbol, new Map());
      if (!of.get(symbol).has(day)) of.get(symbol).set(day, price);
    }
    const days = [...(of.get("NIFTY")?.keys() ?? [])];
    const row = (symbol) => days.map((d) => of.get(symbol)?.get(d) ?? null);
    return { days, nifty: row("NIFTY"), closes: Object.fromEntries(symbols.filter((s) => of.has(s)).map((s) => [s, row(s)])) };
  }

  /** Saved daily candles, oldest first: [day, open, high, low, close, volume]. Nothing of a running day. */
  async function candles({ symbols, candlesFrom }) {
    if (!symbols.length) return { candles: {} };
    const rows = await query("SELECT symbol, groupArray((toString(day), round(open, 2), round(high, 2), round(low, 2), round(close, 2), toFloat64(volume))) FROM (SELECT * FROM candles_1d FINAL WHERE symbol IN {s:Array(String)} AND day >= {from:Date32} ORDER BY symbol, day) GROUP BY symbol FORMAT JSONCompactEachRow", { params: { s: stringArray(symbols), from: candlesFrom }, timeoutMs: 60_000 });
    return { candles: Object.fromEntries(jsonLines(rows)) };
  }

  async function read({ symbols, isins }) {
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
  }
  return (q) => (q.candlesFrom ? candles(q) : q.closesFrom ? closes(q) : q.figures ? figures(q) : read(q));
}
