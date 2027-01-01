/**
 * Paper trades in options for the signals of the NK F&O Screener, made by the engine itself: one lot bought at the ask, a call
 * for a buy signal and a put for a sell signal, sold at the bid. Rows live in option-trades.json, apart from the browser's paper book.
 *
 *   in    the strike nearest to the stock's price with a real quote, nearest expiry after today
 *   out   the option falls 5% under the price paid; that stop stays until one 5% under the best price locks in a profit
 *         (2% over the price paid, for the spread and the charges), and only then follows the price up; or a 15-minute candle of the
 *         stock closes back through the signal day's first one (09:15 to 09:30: under its low for a call, over its high for
 *         a put); or 15:15, four sessions before the expiry
 *
 * Until then a trade is carried to the next day. Each open one has a list of what its holder should watch (`watchList`).
 * It only reads prices: there is no order path here. Without a live quote nothing is bought or sold; the row says so.
 */
import { quoteMid } from "./shared/paperCore.mjs";
import { KEEP_DAYS } from "./performance.mjs";
import { EngineInputError } from "./rules.mjs";
import { engineWindow } from "./schedule.mjs";
import { FIRST_15, OPEN, sessionBars } from "./shared/intradayScan.mjs";
import { NSE_HOLIDAYS } from "./shared/holidays.mjs";
import { computeIVAndGreeks, daysBetween } from "../lib/blackScholes.mjs";
import { istDateOf } from "./store.mjs";

export const STOP_PCT = 5;
/** The stop follows the price only from this far over the price paid: a trailing stop must not sell at a loss. */
const LOCK_PCT = 2;
/** A wider market would eat a good part of the stop by itself. */
const MAX_SPREAD_PCT = 2;
const STRIKES_TRIED = 3;
const END = 915;
/** Stock options end in delivery of the shares, and brokers ask for more and more money in the last four sessions. */
export const EXPIRY_SESSIONS = 4;
/** In the first minutes of a day a bid and ask further apart than this say nothing about the price. */
const CLEAR_SPREAD_PCT = 5;
const SETTLED = OPEN + 5;
/** All open trades are priced with one request, this far apart. */
const EVERY_MS = 55_000;
const DAY_MS = 86_400_000;

const istMinute = (ms) => Math.floor((ms + 330 * 60_000) / 60_000) % 1440;
const round2 = (x) => Math.round(x * 100) / 100;

const spreadOf = (q) => (q?.bid > 0 && q.ask >= q.bid ? ((q.ask - q.bid) / ((q.ask + q.bid) / 2)) * 100 : null);
const firstStop = (r) => round2(r.entry * (1 - STOP_PCT / 100));
/** From the entry and the best price alone, so that a trade bought under an older rule follows this one too. */
const stopOf = (r) => {
  const trail = round2(r.best * (1 - STOP_PCT / 100));
  return trail >= r.entry * (1 + LOCK_PCT / 100) ? trail : firstStop(r);
};

/** Sessions after `day`, up to and with the expiry. */
export function sessionsLeft(day, expiry) {
  let n = 0;
  for (let t = Date.parse(day) + DAY_MS; t <= Date.parse(expiry); t += DAY_MS) {
    const d = new Date(t).toISOString().slice(0, 10);
    if (![0, 6].includes(new Date(t).getUTCDay()) && !NSE_HOLIDAYS[d.slice(0, 4)]?.includes(d)) n++;
  }
  return n;
}

/**
 * The level of the signal day's first 15 minutes, and the first later 15-minute close through it. `candles`: 5-minute ones
 * from the signal day on. Null when that day's first candles are missing.
 */
export function firstCandle(r, candles, nowSec) {
  const long = r.type === "CE";
  const first = sessionBars(candles, r.day, nowSec).filter((b) => b.end <= FIRST_15);
  if (first.at(-1)?.end !== FIRST_15) return null;
  const level = long ? Math.min(...first.map((b) => b.low)) : Math.max(...first.map((b) => b.high));
  for (const day of new Set(candles.map((c) => istDateOf(c.time * 1000)).filter((d) => d >= r.day))) {
    const after = day === r.day ? istMinute(r.ts) : 0;
    const hit = sessionBars(candles, day, nowSec).find((b) => b.end > after && (b.end - OPEN) % 15 === 0 && (long ? b.close < level : b.close > level));
    if (hit) return { level, hit: { day, minute: hit.end, close: hit.close } };
  }
  return { level, hit: null };
}

/** What the holder of an open trade should know now: [tone, text], warnings first. The limits are rules of thumb. */
export function watchList(r, { t, spread, banned }) {
  const out = [];
  const add = (warn, text) => out.push([warn ? "warning" : "info", text]);
  const { spot, left } = r.now;
  const inr = (x) => `₹${Math.round(x).toLocaleString("en-IN")}`;
  const greeks = (price, at, stock) => computeIVAndGreeks({ ltp: price, spot: stock, strike: r.strike, daysToExpiry: daysBetween(new Date(at), r.expiry), type: r.type });
  if (r.last <= r.stop * 1.02) add(true, "Close to its stop");
  if (spot > 0 && r.level > 0 && (r.type === "CE" ? spot / r.level : r.level / spot) < 1.005) add(true, `The stock is at ${spot}, close to its 09:30 level`);
  if (left <= EXPIRY_SESSIONS + 3) add(true, left <= EXPIRY_SESSIONS ? "Sold today at 15:15: the expiry is near" : `Sold in ${left - EXPIRY_SESSIONS} session${left - EXPIRY_SESSIONS === 1 ? "" : "s"}: the expiry is near`);
  if (spot > 0) {
    const now = greeks(r.last, t, spot);
    const then = greeks(r.entry, r.ts, r.spot);
    const decay = -now.theta * r.lot;
    if (decay > 0) add(-now.theta / r.last >= 0.03, `Time costs about ${inr(decay)} a day while the stock stands still`);
    if (now.iv > 0 && then.iv > 0) add(now.iv <= then.iv * 0.9, `Volatility (IV) ${now.iv.toFixed(1)}%, at the purchase ${then.iv.toFixed(1)}%`);
  }
  if (spread > MAX_SPREAD_PCT) add(true, `Bid and ask are ${spread.toFixed(1)}% apart: selling costs more`);
  if (banned) add(true, "In the F&O ban: it can be sold, not added to");
  if (r.news) add(r.news[0], r.news[1]);
  if (r.stop >= r.entry) add(false, `The stop locks in ${inr((r.stop - r.entry) * r.lot)} before charges, unless the price jumps past it`);
  return out.sort((a, b) => (b[0] === "warning") - (a[0] === "warning"));
}

/** The nearest strike to the price that traded today and has a close enough bid and ask; null without one. */
export function pickStrike(chain, spot, type) {
  const near = [...chain].sort((a, b) => Math.abs(a.strikePrice - spot) - Math.abs(b.strikePrice - spot)).slice(0, STRIKES_TRIED);
  for (const row of near) {
    const q = type === "CE" ? row.ce : row.pe;
    const [bid, ask] = [q?.bidPrice, q?.askPrice];
    if (bid > 0 && ask >= bid && q.volume > 0 && ((ask - bid) / ((ask + bid) / 2)) * 100 <= MAX_SPREAD_PCT) return { strike: row.strikePrice, bid, ask };
  }
  return null;
}

/**
 * @param {object} o
 * @param {(symbol: string, expiry: string) => Promise<null|object>} o.getChain
 * @param {(symbol: string) => Promise<null|Array<{expiry: string}>>} o.getOptionDay the stock's contracts on the last finished day
 * @param {(contracts: Array<{symbol,expiry,strike,type}>) => Promise<Array<null|{bid,ask,ltp,spot?}>>} o.getQuotes in the order asked
 * @param {(symbols: string[], from: string, day: string) => Promise<Map<string, Array<object>>>} o.getBars 5-minute candles, IST days
 * @param {(symbol: string, expiry: string) => Promise<number|null>} o.getLotSize
 */
export function createOptionTrades({ store, getChain, getOptionDay, getQuotes, getLotSize, getBanList, getHolidays, getBars, now, logger = () => undefined }) {
  const saved = store.loadOptionTrades();
  let on = saved?.on !== false;
  // shortcut: one file, rewritten on every change; move it to the database above some 50,000 rows
  let rows = Array.isArray(saved?.rows) ? saved.rows : [];
  let error = null;
  let nextAt = 0;
  let job = Promise.resolve();

  const save = () => {
    rows = rows.filter((r) => r.status === "open" || r.ts > now() - KEEP_DAYS * DAY_MS);
    store.saveOptionTrades({ on, rows });
  };
  /** One at a time: a candle and the minute's look must not both close a trade. */
  const inTurn = (fn) =>
    (job = job.then(fn).catch((e) => {
      error = String(e?.message || e).slice(0, 160);
      logger(`[engine] option paper trades: ${error}`);
    }));

  async function enter(r, day, banned) {
    const base = { id: `${day}:${r.scanner}:${r.symbol}`, day, scanner: r.scanner, symbol: r.symbol, type: r.side === "BUY" ? "CE" : "PE", ts: now(), signalAt: r.signalAt, signalPrice: r.entry };
    const skip = (why) => ({ ...base, status: "skipped", note: why });
    if (rows.some((x) => x.status === "open" && x.symbol === r.symbol && x.type === base.type)) return skip("An earlier trade in it is still open");
    if (banned.has(r.symbol)) return skip("In the F&O ban: no new positions allowed");
    const expiry = ((await getOptionDay(r.symbol).catch(() => null)) ?? []).map((c) => c.expiry).filter((e) => sessionsLeft(day, e) > EXPIRY_SESSIONS).sort()[0];
    if (!expiry) return skip("Its option contracts are not known");
    const lot = await getLotSize(r.symbol, expiry).catch(() => null);
    if (!lot) return skip("Its lot size is not known");
    const c = await getChain(r.symbol, expiry).catch(() => null);
    if (!c || c.stale || !(c.spot > 0)) return skip("No live option prices");
    const best = pickStrike(c.chain, c.spot, base.type);
    if (!best) return skip(`No strike near the price with a bid and ask within ${MAX_SPREAD_PCT}%`);
    return { ...base, status: "open", ts: now(), expiry, strike: best.strike, lot, spot: c.spot, entry: best.ask, stop: firstStop({ entry: best.ask }), best: best.ask, last: round2((best.bid + best.ask) / 2), lastAt: now(), exit: null, endedAt: null, reason: null, note: "" };
  }

  /** Prices every open trade, moves its stop up and closes what is due. */
  async function look() {
    const t = now();
    const [today, minute] = [istDateOf(t), istMinute(t)];
    // Not seen until its contract ended: any exit price would be invented.
    for (const r of rows) if (r.status === "open" && today > r.expiry) Object.assign(r, { status: "lost", note: "No live price before its expiry, so it has no result" });
    const open = rows.filter((r) => r.status === "open");
    if (open.length && minute > OPEN && engineWindow(new Date(t), await getHolidays().catch(() => null)).open) {
      const [quotes, bans] = await Promise.all([getQuotes(open.map(({ symbol, expiry, strike, type }) => ({ symbol, expiry, strike, type }))), getBanList().catch(() => null)]);
      open.forEach((r, i) => {
        const q = quotes[i];
        const mid = quoteMid(q);
        if (!(mid > 0)) return;
        const spread = spreadOf(q);
        const clear = spread !== null && spread <= CLEAR_SPREAD_PCT;
        const left = sessionsLeft(today, r.expiry);
        Object.assign(r, { last: round2(mid), lastAt: t, now: { spot: q.spot > 0 ? q.spot : null, left } });
        r.stop = stopOf(r);
        const reason =
          mid <= r.stop && (clear || minute >= SETTLED) ? (r.stop > firstStop(r) ? "trail" : "stop") : r.broke ? "level" : left <= EXPIRY_SESSIONS && minute >= END ? "expiry" : null;
        if (reason) {
          const exit = q.bid > 0 ? q.bid : round2(mid);
          const jumped = reason === "trail" && exit < r.entry ? `The price jumped past the trailing stop at ${r.stop}` : "";
          return Object.assign(r, { status: "closed", reason, exit, endedAt: t, note: reason === "level" ? r.broke : jumped, watch: [] });
        }
        if (clear && mid > r.best) r.best = round2(mid);
        r.stop = stopOf(r);
        r.watch = watchList(r, { t, spread, banned: !!bans?.includes(r.symbol) });
      });
      error = quotes.some(Boolean) ? null : "No live option prices for the open trades";
    }
    save();
  }

  /** After each finished 5-minute candle: did a 15-minute one close through the level of the first? */
  const onCandles = (day) =>
    inTurn(async () => {
      const open = rows.filter((r) => r.status === "open" && !r.broke);
      if (!open.length) return;
      const bars = await getBars([...new Set(open.map((r) => r.symbol))], open.map((r) => r.day).sort()[0], day);
      for (const r of open) {
        const found = firstCandle(r, bars.get(r.symbol) ?? [], now() / 1000);
        if (!found) continue;
        r.level = round2(found.level);
        const h = found.hit;
        if (h) r.broke = `The stock's 15-minute candle closed at ${round2(h.close)} at ${String(Math.floor(h.minute / 60)).padStart(2, "0")}:${String(h.minute % 60).padStart(2, "0")}${h.day === day ? "" : ` on ${h.day}`}, ${r.type === "CE" ? "under the low" : "over the high"} of the 09:30 candle, ${r.level}`;
      }
      if (open.some((r) => r.broke)) await look();
      else save();
    });

  /** The screener's rows after each scan. `recent`: how old, in minutes, a signal may be to still act on it. */
  const onScan = (scanned, { day, minute, recent }) =>
    inTurn(async () => {
      const mine = new Map(rows.filter((r) => r.day === day).map((r) => [r.id, r]));
      const find = (r) => mine.get(`${day}:${r.scanner}:${r.symbol}`);
      const fresh = on && minute < END ? scanned.filter((r) => r.status === "signal" && minute - r.signalAt <= recent && (find(r)?.status ?? "skipped") === "skipped") : [];
      const banned = new Set(fresh.length ? await getBanList().catch(() => null) : []);
      for (const r of fresh) {
        const got = await enter(r, day, banned);
        rows = [...rows.filter((x) => x.id !== got.id), got];
        save();
      }
      // The screener follows the stock for one day. Its end is worth knowing, and does not end the trade.
      for (const r of scanned) {
        const own = find(r);
        if (own?.status !== "open" || !["stopped", "invalid", "target"].includes(r.status)) continue;
        own.news = [r.status !== "target", `Screener: ${r.note || (r.status === "stopped" ? "the stock reached its stop" : "the stock reached R3")}`];
      }
    });

  /** Called every half minute; asks for prices only while a trade and the market are open. */
  function tick() {
    if (now() < nextAt || !rows.some((r) => r.status === "open") || !engineWindow(new Date(now())).open) return job;
    nextAt = now() + EVERY_MS;
    return inTurn(look);
  }

  function setOn(body) {
    if (typeof body?.on !== "boolean") throw new EngineInputError("on must be true or false");
    on = body.on;
    save();
    return read(30);
  }

  const read = (days) => ({ on, stopPct: STOP_PCT, error, rows: rows.filter((r) => r.ts > now() - days * DAY_MS || r.status === "open").sort((a, b) => b.ts - a.ts) });
  return { onScan, onCandles, tick, setOn, read };
}
