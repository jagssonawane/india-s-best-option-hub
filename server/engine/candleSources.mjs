/**
 * Where candles come from, all in one shape: [{ time (s), open, high, low, close, volume }], oldest first.
 *
 *   Zerodha      first choice while a session is known. Kite Connect: 60 days of minutes per request, 3 a second.
 *   TradingView  the tv-scraper container. 1-minute candles of about 15 sessions, 5-minute ones of three
 *                months, 15 minutes late: right for finished days, never used for today's signals.
 *   Yahoo        prices of the last seconds; 1-minute candles of 30 days, 5-minute ones of 60. The first
 *                minute of a day comes without its volume.
 */
import { fetchHistorical } from "../brokers/zerodhaData.mjs";
import { SPOT_TICKER, getInstrumentMaster } from "../brokers/zerodhaInstruments.mjs";

/** Stocks that trade under a new symbol while the app still lists the old one. */
export const RENAMED = { LTIM: "LTM" };
const DAY = 86_400;
const KITE_GAP_MS = 350;
const TV_TIMEOUT_MS = 45_000;
export const TV_MAX_CANDLES = 5000; // more than this makes the scraper wait for its timeout

const usable = (b) => b.time % 60 === 0 && [b.open, b.high, b.low, b.close].every((x) => x > 0) && b.high >= b.low;

const TV_INDEX = { FINNIFTY: "NSE/CNXFINANCE", MIDCPNIFTY: "NSE/NIFTY_MID_SELECT", SENSEX: "BSE/SENSEX" };
/** TradingView writes M&M and BAJAJ-AUTO with an underscore. */
export const tvPath = (symbol) => TV_INDEX[symbol] ?? `NSE/${(RENAMED[symbol] ?? symbol).replace(/[&-]/g, "_")}`;

/**
 * @param {object} o
 * @param {(symbol, interval: "1m"|"5m"|"1d", fromSec, toSec) => Promise<Array>} o.yahoo
 * @param {() => null|{apiKey, accessToken}} [o.kiteCreds]
 * @param {(e: Error) => void} [o.onKiteRefused] the session ended
 */
export function createCandleSources({ yahoo, tvUrl = "http://127.0.0.1:8010", kiteCreds = () => null, onKiteRefused = () => undefined, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let kiteNext = 0;

  async function kiteToken(creds, symbol) {
    const [exchange, name] = symbol === "INDIAVIX" ? ["NSE", "INDIA VIX"] : (SPOT_TICKER[symbol]?.split(":") ?? ["NSE", RENAMED[symbol] ?? symbol]);
    const row = (await getInstrumentMaster(creds, exchange)).find((r) => r.tradingsymbol === name && (r.instrument_type === "EQ" || r.segment === "INDICES"));
    if (!row) throw new Error(`Zerodha has no ${symbol}`);
    return row.instrument_token;
  }

  async function zerodha(symbol, interval, from, to) {
    const creds = kiteCreds();
    if (!creds) return [];
    const ist = (sec) => new Date((sec + 19_800) * 1000).toISOString().slice(0, 19).replace("T", " ");
    const out = [];
    try {
      const token = await kiteToken(creds, symbol);
      const span = (interval === "1d" ? 1900 : 59) * DAY;
      for (let at = from; at <= to; at += span + 1) {
        const slot = Math.max(Date.now(), kiteNext);
        kiteNext = slot + KITE_GAP_MS;
        if (slot > Date.now()) await wait(slot - Date.now());
        out.push(...(await fetchHistorical(creds, { instrument: { token }, interval, from: ist(at), to: ist(Math.min(to, at + span)) })).data);
      }
    } catch (e) {
      if (e?.code === "UPSTREAM_AUTH") onKiteRefused(e);
      throw e;
    }
    return out.filter(usable);
  }

  /** The newest `count` candles. Throws `offline: true` when the container does not run. */
  async function tradingview(symbol, interval, count) {
    let res;
    try {
      res = await fetchImpl(`${tvUrl}/api/ohlcv/${tvPath(symbol)}?timeframe=${interval}&candles=${Math.min(TV_MAX_CANDLES, count)}`, { signal: AbortSignal.timeout(TV_TIMEOUT_MS) });
    } catch (e) {
      throw Object.assign(new Error("The TradingView container is not answering"), { offline: e?.name !== "TimeoutError" });
    }
    if (!res.ok) throw new Error(`TradingView: HTTP ${res.status} for ${symbol}`);
    const rows = (await res.json())?.data;
    return (Array.isArray(rows) ? rows : []).map((r) => ({ time: r.timestamp, open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume ?? 0 })).filter(usable);
  }

  return { zerodha, tradingview, yahoo: async (...a) => (await yahoo(...a)).filter(usable), hasZerodha: () => !!kiteCreds() };
}
