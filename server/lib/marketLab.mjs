/**
 * The swing engine (services/market-lab) behind /api/swing/*. Only these read-only routes and checked
 * parameters go through; the answer comes back unchanged inside the usual { data, meta } envelope.
 */
const SYM = /^[A-Z0-9&^.-]{1,20}$/i;
const TEXT = /^[\p{L}\p{N} .,&()+%'/@>_-]{1,60}$/u;
const RANGE = /^(today|w1|m1|m3)$/;
const TF = /^(1m|5m|15m|60m|1d)$/;

const ROUTES = {
  "status": {},
  "sm/live": { paths: /^[01]$/ },
  "sm/chart": { sym: SYM, tf: TF },
  "sm/quote": { sym: SYM },
  "research": { sym: SYM, fresh: /^1$/, days: /^[1-7]$/ },
  "lab/trades": { sym: SYM, tf: TF, strat: TEXT, exit: /^\w{1,12}$/ },
  "lab/swing": {},
  "lab/signs": {},
  "lab/shapes": {},
  "lab/summary": {},
  "lab/journal": {},
  "horizon": { range: RANGE },
  "sector": { name: TEXT, range: RANGE },
  "stock": { sym: SYM },
  "search": { q: TEXT },
  "tick": { syms: /^[A-Z0-9&^.,-]{1,3000}$/i },
};

/** The desk service (services/desk) behind /api/desk/*: stock screen, AI scan and review, forex. */
const SYMS = /^[A-Z0-9&,-]{1,6000}$/;
const PAIR = /^[A-Z]{6}$/;
const MARKET = /^(fx|swing)$/;
const FX_TF = /^(15m|60m|4h|1d)$/;
const LARGE_TF = /^(60m|4h|1d)$/;
const CHART_TF = /^(1m|5m|15m|60m|4h|1d)$/;
const DECIMAL = /^\d{1,5}(\.\d{1,2})?$/;
const LENGTH = /^(1m|5m|15m|30m|60m|4h|1d)$/;
const EXITS = { sl: DECIMAL, unit: /^(pips|usd)$/, trail: /^(none|entry|pips|atr)$/, by: DECIMAL, side: /^(both|buy|sell)$/, lots: DECIMAL, spread: DECIMAL };
const CHECKS = /^(full|trend)$/;
export const DESK_ROUTES = {
  "status": {},
  "screen": {},
  "company": { syms: SYMS },
  "cross15": {},
  "ai/scan": { q: /^[^\p{Cc}]{3,300}$/u, syms: SYMS },
  "ai/review": { sym: SYM },
  "ai/news": { sym: SYM, days: /^(7|30|90)$/, run: /^1$/ },
  "ai/holding": { sym: SYM, fresh: /^1$/ },
  "fx/screen": { tf: FX_TF },
  "fx/chart": { sym: PAIR, tf: CHART_TF },
  "fx/live": { sym: PAIR, tf: CHART_TF },
  "fx/trades": { sym: PAIR, tf: CHART_TF, strat: TEXT },
  "fx/market": {},
  "fx/stage": {},
  "fx/htf": { tf: LARGE_TF },
  "fx/htf/plot": { sym: PAIR, tf: LARGE_TF },
  "fx/pair": { sym: PAIR, tf: CHART_TF },
  "backtest": { market: MARKET, strat: TEXT, tf: FX_TF, sym: SYM, rr: /^\d{1,2}(\.\d)?$/, hold: /^\d{1,3}$/, side: /^(both|buy|sell)$/, lots: DECIMAL, spread: DECIMAL, sl: DECIMAL, tp: DECIMAL, checks: CHECKS },
  "backtest/compare": { sym: PAIR, tf: LENGTH, ...EXITS },
  "backtest/chart": { sym: PAIR, tf: LENGTH, strat: TEXT, view: LENGTH, at: /^\d{9,10}$/, ...EXITS },
  "fx/pairs": {},
  "playbook": {},
  "playbook/table": { checks: CHECKS },
  "strategies": {},
  "ict": { market: MARKET },
  "sectors": {},
  "fx/bridge": {},
  "fx/sync": {},
  "fx/favourites": {},
  "track": {},
};

export const handleDesk = (route, params, opts = {}) =>
  handleMarketLab(route, params, { base: process.env.DESK_URL || "http://127.0.0.1:8811", timeoutMs: 100_000, routes: DESK_ROUTES, off: "desk-off", ...opts });

/** Python writes a missing number as NaN (NIFTY's daily VWAP: an index has no volume), which JSON.parse refuses. */
function parseAnswer(text) {
  try {
    return JSON.parse(text);
  } catch {
    return JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|-?\b(?:NaN|Infinity)\b/g, (m) => (m[0] === '"' ? m : "null")));
  }
}

/** NIFTY and the sector indices at Yahoo. Railways has none: it keeps the engine's own record. */
export const SECTOR_TICKERS = {
  "NIFTY 50": "^NSEI", "NIFTY BANK": "^NSEBANK", "NIFTY IT": "^CNXIT", "NIFTY AUTO": "^CNXAUTO", "NIFTY PHARMA": "^CNXPHARMA",
  "NIFTY FMCG": "^CNXFMCG", "NIFTY METAL": "^CNXMETAL", "NIFTY REALTY": "^CNXREALTY", "NIFTY ENERGY": "^CNXENERGY",
  "NIFTY PSU BANK": "^CNXPSUBANK", "NIFTY MEDIA": "^CNXMEDIA", "NIFTY INFRASTRUCTURE": "^CNXINFRA",
  "NIFTY FINANCIAL SERVICES": "NIFTY_FIN_SERVICE.NS", "NIFTY HEALTHCARE INDEX": "NIFTY_HEALTHCARE.NS",
  "NIFTY CONSUMER DURABLES": "NIFTY_CONSR_DURBL.NS", "NIFTY INDIA TOURISM": "NIFTY_IND_TOURISM.NS",
  "NIFTY INDIA DEFENCE": "NIFTY_IND_DEFENCE.NS", "NIFTY CHEMICALS": "NIFTY_CHEMICALS.NS",
  "NIFTY CAPITAL MARKETS": "NIFTY_CAPITAL_MKT.NS", "NIFTY CEMENT": "NIFTY_CEMENT.NS",
};

const SESSION_MIN = 375;
const minuteOf = (sec) => Math.floor(((sec + 19_800) % 86_400) / 60) - 555; // minutes after 09:15 IST
const move = (price, prev) => Math.round((price / prev - 1) * 10_000) / 100;

/** [[minute, move %]] of one day: the open at 0, then each 5-minute candle's close at the minute it ends. */
function dayPath({ time, open, close }, prev, nowMin) {
  const path = new Map();
  time.forEach((t, i) => {
    const start = Math.floor(minuteOf(t) / 5) * 5;
    if (start < 0 || start >= SESSION_MIN || !(close[i] > 0)) return;
    if (start === 0 && open[i] > 0) path.set(0, move(open[i], prev));
    path.set(Math.min(start + 5, Math.max(nowMin, start)), move(close[i], prev));
  });
  return [...path];
}

const ranks = (rows) => new Map([...rows].sort((a, b) => b[1] - a[1]).map(([name], i) => [name, i + 1]));

/**
 * The replay of today from 5-minute candles. The engine's own record has holes for the time it was off, and holds
 * yesterday's move for each minute NSE refused it. A sector without candles keeps its record, less those minutes.
 * @param {(index: string) => null|{time, open, close, previousClose}} candles
 */
export function replayFromCandles(d, candles, nowSec = Date.now() / 1000) {
  const nowMin = minuteOf(nowSec);
  const pathOf = (index, live, v, last) => {
    const c = candles(index);
    // The engine's previous close is NSE's; Yahoo's can be two sessions old, so it only serves the indices the engine takes from NSE.
    const prev = live && last > 0 && v !== null ? last / (1 + v / 100) : c?.previousClose;
    return c && prev > 0 ? dayPath(c, prev, nowMin) : [];
  };
  const nifty = pathOf("NIFTY 50", true, d.nifty.v, d.nifty.last);
  if (!nifty.length) return d;
  const real = new Map(d.sectors.map((s) => [s.name, pathOf(s.index, s.live, s.v, s.last)]).filter(([, p]) => p.length));
  const wrong = new Set();
  for (const s of d.sectors) {
    const p = real.get(s.name);
    if (p) for (const [m, v] of s.path) if (v !== null && Math.abs(v - (p.findLast(([x]) => x <= m)?.[1] ?? v)) > 0.5) wrong.add(m);
  }
  const sectors = d.sectors.map(({ last: _last, ...s }) => {
    const path = real.get(s.name) ?? s.path.filter(([m]) => !wrong.has(m));
    const end = nifty.at(-1)[0];
    return { ...s, path, trail: path.findLast(([m]) => m <= end - 30)?.[1] ?? null };
  });
  const open = ranks(sectors.filter((s) => s.path[0]?.[0] === 0 && s.v !== null).map((s) => [s.name, s.path[0][1]]));
  const now = ranks(sectors.filter((s) => open.has(s.name)).map((s) => [s.name, s.v]));
  return {
    ...d,
    snaps: nifty.map(([m, v]) => ({ m, nifty: v })),
    sectors: sectors.map((s) => ({ ...s, rank_open: open.get(s.name) ?? null })),
    climb: [...open].map(([name, from]) => ({ name, from, to: now.get(name) })),
  };
}

const empty = (status, reason) => ({ status, body: { data: null, meta: { source: "cache", asOf: Date.now(), stale: true, reason } } });

export async function handleMarketLab(route, params, { base = process.env.MARKET_LAB_URL || "http://127.0.0.1:8810", fetchImpl = fetch, timeoutMs = 60_000, candles = null, body = null, routes = ROUTES, off = "swing-engine-off" } = {}) {
  const allowed = Object.hasOwn(routes, route) ? routes[route] : null;
  if (!allowed) return empty(404, "Unknown route");
  const query = new URLSearchParams();
  for (const [key, shape] of Object.entries(allowed)) {
    const v = params.get(key);
    if (!v) continue;
    if (!shape.test(v)) return empty(400, `Invalid ${key}`);
    query.set(key, v);
  }
  let res;
  try {
    // The first research note of a stock reads several NSE filings: up to 20 s.
    res = await fetchImpl(`${base.replace(/\/+$/, "")}/api/${route}?${query}`, { signal: AbortSignal.timeout(timeoutMs), ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  } catch (e) {
    return empty(503, e?.name === "TimeoutError" ? "The calculation took too long to answer" : off);
  }
  let data = await res.text().then(parseAnswer).catch(() => null);
  if (data === null) return empty(502, "The swing engine sent an unreadable answer");
  if (data.error) return empty(res.ok ? 200 : 502, String(data.error).slice(0, 200));
  if (candles && route === "horizon" && query.get("range") === "today" && data.sectors) {
    const tick = await fetchImpl(`${base.replace(/\/+$/, "")}/api/tick?`, { signal: AbortSignal.timeout(10_000) }).then((r) => r.json()).catch(() => null);
    const names = ["NIFTY 50", ...data.sectors.map((s) => s.index)].filter((n) => Object.hasOwn(SECTOR_TICKERS, n));
    const got = new Map(await Promise.all(names.map(async (n) => [n, await candles(n).catch(() => null)])));
    data = replayFromCandles({ ...data, sectors: data.sectors.map((s) => ({ ...s, last: tick?.sectors?.[s.name]?.last ?? null })) }, (n) => got.get(n) ?? null);
  }
  const asOf = data.meta?.asOf;
  const at = typeof asOf === "number" ? asOf * 1000 : Date.parse(asOf);
  return { status: 200, body: { data, meta: { source: "yahoo", asOf: Number.isFinite(at) ? at : Date.now(), stale: !!data.meta?.stale, ...(data.meta?.reason ? { reason: data.meta.reason } : {}) } } };
}
