/**
 * Where candles come from, all in one shape: [{ time (s), open, high, low, close, volume }], oldest first.
 *
 *   Brokers      first choice for live prices while a session is known: Zerodha (Kite Connect: 60 days of
 *                minutes per request, 3 a second), then any other broker whose adapter offers history.
 *   TradingView  the tv-scraper container. 1-minute candles of about 15 sessions, 5-minute ones of three
 *                months, 15 minutes late: first choice for finished days, the last backup for live prices.
 *   Yahoo        prices of the last seconds; 1-minute candles of 30 days, 5-minute ones of 60. The first
 *                minute of a day comes without its volume.
 */
import { fetchHistorical } from "../brokers/zerodhaData.mjs";
import { SPOT_TICKER, getInstrumentMaster } from "../brokers/zerodhaInstruments.mjs";

/** Stocks that trade under a new symbol while the app still lists the old one. */
export const RENAMED = { LTIM: "LTM", ICICIPRULI: "ICICILIFE" };
const DAY = 86_400;
const BROKER_GAP_MS = 350;
const REFS_MS = 12 * 3_600_000;
const TV_TIMEOUT_MS = 45_000;
/** The scraper asks TradingView, a commercial service: one request at a time, with a random pause of 3 to 9 s after each.
 *  An error pauses all requests: 5 minutes, twice as long after each further one, 4 hours at most. */
const TV_GAP_MS = 3000;
const TV_GAP_SPREAD_MS = 6000;
const tvGap = () => TV_GAP_MS + Math.random() * TV_GAP_SPREAD_MS;
const TV_REST_MS = 5 * 60_000;
const TV_LONGEST_REST_MS = 4 * 3_600_000;
const TV_SYMBOL_REST_MS = DAY * 1000; // a name TradingView does not know fails every time
export const TV_MAX_CANDLES = 5000; // more than this makes the scraper wait for its timeout

const ist = (sec) => new Date((sec + 19_800) * 1000).toISOString().slice(0, 19).replace("T", " ");
const usable = (b) => b.time % 60 === 0 && [b.open, b.high, b.low, b.close].every((x) => x > 0) && b.high >= b.low;

const TV_INDEX = { FINNIFTY: "NSE/CNXFINANCE", MIDCPNIFTY: "NSE/NIFTY_MID_SELECT", SENSEX: "BSE/SENSEX" };
/** TradingView writes BAJAJ-AUTO with an underscore, and keeps the & of M&M. */
export const tvPath = (symbol) => TV_INDEX[symbol] ?? `NSE/${encodeURIComponent((RENAMED[symbol] ?? symbol).replace(/-/g, "_"))}`;

/**
 * @param {object} o
 * @param {(symbol, interval: "1m"|"5m"|"1d", fromSec, toSec) => Promise<Array>} o.yahoo
 * @param {() => null|{apiKey, accessToken}} [o.kiteCreds]
 * @param {(e: Error, creds: {accessToken}) => void} [o.onKiteRefused] the session ended
 * @param {() => Array<{id, adapter, creds}>} [o.otherBrokers] connected brokers besides Zerodha, best first
 * @param {(broker: {id, adapter, creds}) => void} [o.onBrokerRefused] its session ended
 */
export function createCandleSources({ yahoo, tvUrl = "http://127.0.0.1:8010", kiteCreds = () => null, onKiteRefused = () => undefined, otherBrokers = () => [], onBrokerRefused = () => undefined, prefer = () => null, fetchImpl = globalThis.fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const nextSlot = new Map(); // broker → when its next request may start
  const refs = new Map(); // broker → { at, map: symbol → instrument }

  async function pace(id) {
    const slot = Math.max(Date.now(), nextSlot.get(id) ?? 0);
    nextSlot.set(id, slot + BROKER_GAP_MS);
    if (slot > Date.now()) await wait(slot - Date.now());
  }

  /** One request per span, oldest first: brokers limit how many days of candles they send at once. */
  async function spans(id, interval, from, to, load) {
    const out = [];
    const span = (interval === "1d" ? 1900 : 59) * DAY;
    for (let at = from; at <= to; at += span + 1) {
      await pace(id);
      out.push(...(await load(ist(at), ist(Math.min(to, at + span)))).data);
    }
    return out.filter(usable);
  }

  async function kiteToken(creds, symbol) {
    const [exchange, name] = symbol === "INDIAVIX" ? ["NSE", "INDIA VIX"] : (SPOT_TICKER[symbol]?.split(":") ?? ["NSE", RENAMED[symbol] ?? symbol]);
    const row = (await getInstrumentMaster(creds, exchange)).find((r) => r.tradingsymbol === name && (r.instrument_type === "EQ" || r.segment === "INDICES"));
    if (!row) throw new Error(`Zerodha has no ${symbol}`);
    return row.instrument_token;
  }

  async function zerodha(symbol, interval, from, to, creds = kiteCreds()) {
    if (!creds) return [];
    try {
      const token = await kiteToken(creds, symbol);
      return await spans("zerodha", interval, from, to, (a, b) => fetchHistorical(creds, { instrument: { token }, interval, from: a, to: b }));
    } catch (e) {
      if (e?.code === "UPSTREAM_AUTH") onKiteRefused(e, creds);
      throw e;
    }
  }

  async function brokerRef({ id, adapter, creds }, symbol) {
    let hit = refs.get(id);
    if (!hit || Date.now() - hit.at > REFS_MS) {
      const map = adapter.fetchInstruments(creds).then(({ data }) => new Map(data.filter((r) => r.instrumentType === "INDEX" || (r.instrumentType === "EQ" && r.exchange === "NSE")).map((r) => [r.underlying, r])));
      refs.set(id, (hit = { at: Date.now(), map }));
      map.catch(() => refs.delete(id));
    }
    const row = (await hit.map).get(RENAMED[symbol] ?? symbol);
    if (!row) throw new Error(`${id} has no ${symbol}`);
    return { token: row.token, exchange: row.exchange };
  }

  /** Candles from any broker adapter that has `fetchInstruments` and `fetchHistorical`. */
  async function broker(b, symbol, interval, from, to) {
    try {
      const instrument = await brokerRef(b, symbol);
      return await spans(b.id, interval, from, to, (x, y) => b.adapter.fetchHistorical(b.creds, { instrument, interval, from: x.slice(0, 16), to: y.slice(0, 16) }));
    } catch (e) {
      const codes = [e?.code, b.adapter.normaliseError?.(e)?.code]; // only the adapter knows its broker's refusal texts
      if (codes.includes("UPSTREAM_AUTH") || codes.includes("SESSION_REQUIRED")) onBrokerRefused(b);
      throw e;
    }
  }

  /** The connected brokers, the user's choice first: { id, load(symbol, interval, from, to) }. */
  const brokers = () => [
    ...(kiteCreds() ? [{ id: "zerodha", load: (...a) => zerodha(...a) }] : []),
    ...otherBrokers().map((b) => ({ id: b.id, load: (...a) => broker(b, ...a) })),
  ].sort((a, b) => (b.id === prefer()) - (a.id === prefer()));

  let tvLast = Promise.resolve();
  let tvFails = 0;
  let tvRestUntil = 0;
  const tvFailed = new Map(); // symbol → when it may be asked again

  /** The newest `count` candles. Throws `offline: true` when the container does not run or is left alone for a while. */
  function tradingview(symbol, interval, count) {
    const turn = tvLast.then(async () => {
      if (Date.now() < tvRestUntil) throw Object.assign(new Error("TradingView gave an error, so requests are paused"), { offline: true });
      if (Date.now() < (tvFailed.get(symbol) ?? 0)) throw new Error(`TradingView had no ${symbol} today`);
      try {
        const bars = await askTradingview(symbol, interval, count);
        tvFails = 0;
        return bars;
      } catch (e) {
        tvRestUntil = Date.now() + Math.min(TV_REST_MS * 2 ** tvFails++, TV_LONGEST_REST_MS);
        if (!e.offline) tvFailed.set(symbol, Date.now() + TV_SYMBOL_REST_MS);
        throw e;
      }
    });
    tvLast = turn.catch(() => undefined).then(() => (Date.now() < tvRestUntil ? undefined : wait(tvGap())));
    return turn;
  }

  async function askTradingview(symbol, interval, count) {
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

  /** Throws when the container does not run. */
  async function pingTradingview() {
    const res = await fetchImpl(`${tvUrl}/health`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }

  return { zerodha, broker, brokers, tradingview, pingTradingview, yahoo: async (...a) => (await yahoo(...a)).filter(usable), hasZerodha: () => !!kiteCreds() };
}
