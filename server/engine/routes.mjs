/**
 * HTTP surface of the background engine, under /api/x/engine/*. The proxy calls
 * handleEngineRoute after its own checks (trusted client, allowed Origin, JSON body cap).
 *
 *   GET  status                 engine state, masked channel status
 *   GET  log?since=&limit=      trigger log page (seq cursor, oldest first)
 *            &newest=1&types=a,b&updates=0   the last ones, of these message types, without the regular scanner updates
 *   GET  records?scanner=&level=&require=&from=&to=   daily record of the NK F&O Screener
 *   GET  performance?days=30    every trade alert that was sent, its state and its result in R (performance.mjs)
 *   GET  option-trades?days=30  paper trades in options of the screener's signals (optionTrades.mjs)
 *   GET  candles?symbols=A,B&interval=D|5|15&from=&to=   stored candles by columns
 *   POST alerts                 { rules, channels?: { webhook, webhookUrl }, heartbeat? }
 *   POST paper                  { active, slippagePct, positions, orders, ackFillIds }
 *   POST scanners               { r1r3, fire, level, require, symbols, sectors }
 *   POST hub                    part of the notification settings (server/engine/hub.mjs), chats: [on, …]
 *   POST backtests              { title, summary }   a finished backtest, for the evening message
 *   POST stock-alerts           { alerts: [{ id, symbol, kind, value, note, enabled }] } of the portfolio page (stockAlerts.mjs)
 *   POST holdings               { symbols, isins }   names, prices, splits and dividends of these stocks, or with `figures: true` price changes and ratios, or with `closesFrom: day` their daily closes, or with `candlesFrom: day` their saved daily candles; changes nothing
 *   POST option-trades          { on }   whether new signals are traded; open trades are followed to their end
 *   POST enable                 { enabled }
 *   POST telegram               { id?, name?, token?, chatId: "id, id" } | { clear: true, id? }   a bot (token is never echoed);
 *                               without an id the first bot, with "new" another one
 *   POST telegram/test          { bot? } sends a test message
 *   POST telegram/publish       { bot, title, text } sends what the user wrote, now
 *
 * Answers use the /api/x envelope: { data, meta: { source: "engine", asOf } }.
 */
import { EngineInputError } from "./rules.mjs";
import { parseHoldingsQuery } from "./holdings.mjs";
import { KEEP_DAYS } from "./performance.mjs";
import { SYMBOL_RE } from "./candleStore.mjs";
import { MAX_RECORD_DAYS, isDay, parseRecordQuery } from "./scanRecorder.mjs";

export const ENGINE_BODY_LIMIT = 256 * 1024;
export const ENGINE_POST_ROUTES = new Set(["alerts", "paper", "scanners", "hub", "backtests", "enable", "telegram", "telegram/test", "telegram/publish", "stock-alerts", "holdings", "source", "option-trades"]);
export const ENGINE_GET_ROUTES = new Set(["status", "log", "records", "candles", "performance", "option-trades"]);

const ok = (data, now) => ({ status: 200, body: { data, meta: { source: "engine", asOf: now } } });
const fail = (status, code, reason, now) => ({ status, body: { data: null, code, meta: { source: "engine", asOf: now, stale: true, reason } } });

const MAX_CANDLE_SYMBOLS = 40;
const MAX_DAILY_DAYS = 3000;

function parseCandleQuery(params) {
  const symbols = [...new Set((params.get("symbols") ?? "").split(",").filter(Boolean))];
  const [interval, from, to] = ["interval", "from", "to"].map((k) => params.get(k));
  if (!symbols.length || symbols.length > MAX_CANDLE_SYMBOLS || !symbols.every((s) => SYMBOL_RE.test(s))) throw new EngineInputError(`symbols must be 1 to ${MAX_CANDLE_SYMBOLS} NSE symbols`);
  if (!["D", "5", "15"].includes(interval)) throw new EngineInputError("interval must be D, 5 or 15");
  if (!isDay(from) || !isDay(to) || from > to) throw new EngineInputError("from and to must be days, oldest first");
  const max = interval === "D" ? MAX_DAILY_DAYS : MAX_RECORD_DAYS;
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= max) throw new EngineInputError(`At most ${max} days at once`);
  return { symbols, interval, from, to };
}

export async function handleEngineRoute(engine, { method, route, params, body, now = Date.now() }) {
  const isPost = ENGINE_POST_ROUTES.has(route);
  const isGet = ENGINE_GET_ROUTES.has(route);
  if (!isPost && !isGet) return fail(404, "NOT_FOUND", "Unknown engine route", now);
  if (isPost && !isGet && method !== "POST") return fail(405, "METHOD", "Use POST with a JSON body", now);
  if (isGet && !isPost && method !== "GET") return fail(405, "METHOD", "Use GET", now);
  if (!engine) return fail(503, "ENGINE_OFF", "The background engine is turned off on this proxy (ENGINE=off).", now);
  try {
    switch (route) {
      case "status":
        return ok(engine.status(), now);
      case "log": {
        const since = Number(params.get("since") ?? 0);
        const limit = Number(params.get("limit") ?? 100);
        if (!Number.isFinite(since) || since < 0) throw new EngineInputError("since must be a non-negative number");
        if (!Number.isFinite(limit) || limit < 1) throw new EngineInputError("limit must be a positive number");
        const types = params.get("types");
        if (types && !/^[a-z0-9_,]{1,400}$/.test(types)) throw new EngineInputError("types must be message types");
        return ok(await engine.readLog({ since, limit, newest: params.get("newest") === "1", types: types ? types.split(",") : null, updates: params.get("updates") !== "0" }), now);
      }
      case "records":
        return ok(await engine.readRecords(parseRecordQuery(params)), now);
      case "option-trades":
      case "performance": {
        if (isPost && method === "POST") return ok(engine.setOptionTrades(body), now);
        const days = Number(params.get("days") ?? 30);
        if (!Number.isInteger(days) || days < 1 || days > KEEP_DAYS) throw new EngineInputError(`days must be 1 to ${KEEP_DAYS}`);
        return ok(route === "performance" ? engine.readPerformance(days) : engine.readOptionTrades(days), now);
      }
      case "candles": {
        const q = parseCandleQuery(params);
        try {
          return ok(await engine.readCandles(q), now);
        } catch (e) {
          return fail(503, "NO_DATABASE", String(e?.message || e).slice(0, 200), now);
        }
      }
      case "stock-alerts":
        return ok(engine.setStockAlerts(body), now);
      case "holdings": {
        const q = parseHoldingsQuery(body);
        try {
          return ok(await engine.readHoldings(q), now);
        } catch (e) {
          return fail(503, "NO_DATABASE", String(e?.message || e).slice(0, 200), now);
        }
      }
      case "alerts":
        return ok(engine.syncAlerts(body), now);
      case "paper":
        return ok(engine.syncPaper(body), now);
      case "scanners":
        return ok(engine.setScanners(body), now);
      case "hub":
        return ok(engine.setHub(body), now);
      case "backtests":
        return ok(engine.addBacktest(body), now);
      case "enable":
        if (typeof body?.enabled !== "boolean") throw new EngineInputError("enabled must be true or false");
        return ok(engine.setEnabled(body.enabled), now);
      case "source":
        return ok(engine.setSource(body), now);
      case "telegram":
        return ok(engine.setTelegram(body), now);
      case "telegram/test": {
        const out = await engine.testTelegram(body?.bot);
        return ok({ ok: out.ok, error: out.ok ? undefined : out.error }, now);
      }
      case "telegram/publish": {
        const out = await engine.publish(body);
        return ok({ ok: out.ok, error: out.ok ? undefined : out.error }, now);
      }
      default:
        return fail(404, "NOT_FOUND", "Unknown engine route", now);
    }
  } catch (e) {
    if (e instanceof EngineInputError) return fail(400, "INVALID", e.message, now);
    throw e;
  }
}
