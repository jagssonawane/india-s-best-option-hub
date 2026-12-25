/** Alerts on the stocks of a portfolio: checked every 5 minutes in trading time, with their own message type ("portfolio"). */
import { SYMBOL_RE } from "./candleStore.mjs";
import { EngineInputError } from "./rules.mjs";

export const MAX_STOCK_ALERTS = 100;
/** above, below: a price. move: percent against the last close, either way. date: a day (yyyy-mm-dd), such as the one a lot turns long-term. */
export const STOCK_ALERT_KINDS = ["above", "below", "move", "date"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function validateStockAlerts(list) {
  if (!Array.isArray(list) || list.length > MAX_STOCK_ALERTS) throw new EngineInputError(`alerts must be a list of at most ${MAX_STOCK_ALERTS}`);
  const ids = new Set();
  return list.map((a) => {
    if (typeof a?.id !== "string" || !/^[\w:.-]{1,60}$/.test(a.id) || ids.has(a.id)) throw new EngineInputError("every alert needs its own id");
    ids.add(a.id);
    if (typeof a.symbol !== "string" || !SYMBOL_RE.test(a.symbol)) throw new EngineInputError("symbol must be an NSE symbol");
    if (!STOCK_ALERT_KINDS.includes(a.kind)) throw new EngineInputError("unknown kind of alert");
    const ok = a.kind === "date" ? typeof a.value === "string" && ISO.test(a.value) && !Number.isNaN(Date.parse(a.value)) : Number.isFinite(a.value) && a.value > 0 && a.value < 1e7;
    if (!ok) throw new EngineInputError(a.kind === "date" ? "value must be a day" : "value must be above zero");
    return { id: a.id, symbol: a.symbol, kind: a.kind, value: a.value, enabled: a.enabled !== false, note: typeof a.note === "string" ? a.note.trim().slice(0, 120) : "" };
  });
}

/**
 * Which alerts are new. `hits` (alert id → day) remembers those that fired: a price alert comes again only
 * after the price was back on the other side, a move once a day, a date once.
 * @param {Map<string, { ltp: number, prev: number|null }>} quotes
 */
export function evaluateStockAlerts(alerts, quotes, hits, day) {
  const next = {};
  const fired = [];
  for (const a of alerts) {
    if (hits[a.id]) next[a.id] = hits[a.id];
    if (!a.enabled) continue;
    const q = quotes.get(a.symbol);
    if (a.kind !== "date" && !(q?.ltp > 0)) continue; // no price: nothing is known, so nothing is re-armed
    const move = q?.prev > 0 ? (q.ltp / q.prev - 1) * 100 : null;
    const met = a.kind === "date" ? day >= a.value : a.kind === "above" ? q.ltp >= a.value : a.kind === "below" ? q.ltp <= a.value : move !== null && Math.abs(move) >= a.value;
    if (!met) {
      if (a.kind !== "move") delete next[a.id];
      continue;
    }
    if (a.kind === "move" ? hits[a.id] === day : hits[a.id]) continue;
    next[a.id] = day;
    fired.push({ alert: a, text: textOf(a, q, move), tone: a.kind === "date" ? "info" : a.kind === "above" || move > 0 ? "bullish" : "bearish" });
  }
  return { fired, hits: next };
}

function textOf(a, q, move) {
  const note = a.note ? ` ${a.note}` : "";
  if (a.kind === "date") return `${a.symbol}: ${a.note || `the day you chose, ${a.value}`}`;
  const now = `${a.symbol} is at ₹${q.ltp.toFixed(2)}${move === null ? "" : ` (${move > 0 ? "+" : ""}${move.toFixed(2)}% today)`}`;
  return `${now}${a.kind === "move" ? `, a move of ${a.value}% or more.` : `, ${a.kind} your ₹${a.value}.`}${note}`;
}
