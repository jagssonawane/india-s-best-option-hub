/**
 * Paper trades in options for the signals of the NK F&O Screener, made by the engine itself: one lot bought at the ask, a call
 * for a buy signal and a put for a sell signal, sold at the bid. Rows live in option-trades.json, apart from the browser's paper book.
 *
 *   in    the strike nearest to the stock's price with a real quote, nearest expiry after today
 *   out   5% of the money paid is lost, or the screener ends the trade, or 15:15, whichever is first
 *
 * It only reads prices: there is no order path here. Without a live quote nothing is bought or sold; the row says so.
 */
import { quoteMid } from "./shared/paperCore.mjs";
import { KEEP_DAYS } from "./performance.mjs";
import { EngineInputError } from "./rules.mjs";
import { istDateOf } from "./store.mjs";

export const STOP_PCT = 5;
/** A wider market would eat a good part of the stop by itself. */
const MAX_SPREAD_PCT = 2;
const STRIKES_TRIED = 3;
const END = 915;
const CLOSE = 930;
/** All open trades are priced with one request, this far apart. */
const EVERY_MS = 55_000;
const DAY_MS = 86_400_000;

const istMinute = (ms) => Math.floor((ms + 330 * 60_000) / 60_000) % 1440;
const round2 = (x) => Math.round(x * 100) / 100;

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
 * @param {(contracts: Array<{symbol,expiry,strike,type}>) => Promise<Array<null|{bid,ask,ltp}>>} o.getQuotes in the order asked
 * @param {(symbol: string, expiry: string) => Promise<number|null>} o.getLotSize
 */
export function createOptionTrades({ store, getChain, getOptionDay, getQuotes, getLotSize, getBanList, now, logger = () => undefined }) {
  const saved = store.loadOptionTrades();
  let on = saved?.on !== false;
  // shortcut: one file, rewritten on every change; move it to the database above some 50,000 rows
  let rows = Array.isArray(saved?.rows) ? saved.rows : [];
  let error = null;
  let nextAt = 0;
  let job = Promise.resolve();

  const save = () => {
    rows = rows.filter((r) => r.ts > now() - KEEP_DAYS * DAY_MS);
    store.saveOptionTrades({ on, rows });
  };
  /** One at a time: a scan and the minute's look must not both close a trade. */
  const inTurn = (fn) =>
    (job = job.then(fn).catch((e) => {
      error = String(e?.message || e).slice(0, 160);
      logger(`[engine] option paper trades: ${error}`);
    }));

  async function enter(r, day, banned) {
    const base = { id: `${day}:${r.scanner}:${r.symbol}`, day, scanner: r.scanner, symbol: r.symbol, type: r.side === "BUY" ? "CE" : "PE", ts: now(), signalAt: r.signalAt, signalPrice: r.entry };
    const skip = (why) => ({ ...base, status: "skipped", note: why });
    if (banned.has(r.symbol)) return skip("In the F&O ban: no new positions allowed");
    const expiry = ((await getOptionDay(r.symbol).catch(() => null)) ?? []).map((c) => c.expiry).filter((e) => e > day).sort()[0];
    if (!expiry) return skip("Its option contracts are not known");
    const lot = await getLotSize(r.symbol, expiry).catch(() => null);
    if (!lot) return skip("Its lot size is not known");
    const c = await getChain(r.symbol, expiry).catch(() => null);
    if (!c || c.stale || !(c.spot > 0)) return skip("No live option prices");
    const best = pickStrike(c.chain, c.spot, base.type);
    if (!best) return skip(`No strike near the price with a bid and ask within ${MAX_SPREAD_PCT}%`);
    return { ...base, status: "open", ts: now(), expiry, strike: best.strike, lot, spot: c.spot, entry: best.ask, stop: round2(best.ask * (1 - STOP_PCT / 100)), last: round2((best.bid + best.ask) / 2), lastAt: now(), exit: null, endedAt: null, reason: null, note: "" };
  }

  /** Prices every open trade and closes what is due. */
  async function look() {
    const t = now();
    const [today, minute] = [istDateOf(t), istMinute(t)];
    // Not seen until the market closed: any exit price would be invented.
    for (const r of rows) if (r.status === "open" && (r.day !== today || minute >= CLOSE)) Object.assign(r, { status: "lost", note: "No live price at its end, so it has no result" });
    const open = rows.filter((r) => r.status === "open");
    if (open.length) {
      const quotes = await getQuotes(open.map(({ symbol, expiry, strike, type }) => ({ symbol, expiry, strike, type })));
      open.forEach((r, i) => {
        const mid = quoteMid(quotes[i]);
        if (!(mid > 0)) return;
        Object.assign(r, { last: round2(mid), lastAt: t });
        const reason = mid <= r.stop ? "stop" : r.due !== undefined ? "screener" : minute >= END ? "time" : null;
        if (reason) Object.assign(r, { status: "closed", reason, exit: quotes[i].bid > 0 ? quotes[i].bid : round2(mid), endedAt: t, note: reason === "screener" ? r.due : "" });
      });
      error = quotes.some(Boolean) ? null : "No live option prices for the open trades";
    }
    save();
  }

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
      const ended = scanned.filter((r) => r.status !== "signal" && find(r)?.status === "open");
      for (const r of ended) find(r).due = r.note || (r.status === "stopped" ? "The stock reached its stop" : "The stock reached R3");
      if (ended.length) await look();
    });

  /** Called every half minute; asks for prices only while a trade is open. */
  function tick() {
    if (now() < nextAt || !rows.some((r) => r.status === "open")) return job;
    nextAt = now() + EVERY_MS;
    return inTurn(look);
  }

  function setOn(body) {
    if (typeof body?.on !== "boolean") throw new EngineInputError("on must be true or false");
    on = body.on;
    save();
    return read(30);
  }

  const read = (days) => ({ on, stopPct: STOP_PCT, error, rows: rows.filter((r) => r.ts > now() - days * DAY_MS).sort((a, b) => b.ts - a.ts) });
  return { onScan, tick, setOn, read };
}
