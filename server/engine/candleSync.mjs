/**
 * Keeps the candle store up to date.
 *
 *   live(day)    after every closed 5-minute candle: today's new minutes of every symbol
 *   fill()       twice a day (see runKey): daily candles, splits, and every finished day that is not complete
 */
import { splitOf } from "./candleStore.mjs";
import { NSE_HOLIDAYS } from "./shared/holidays.mjs";
import { istDateOf } from "./store.mjs";

const DAY_MS = 86_400_000;
const WORKERS = 4;
const OPEN = 555;
const CLOSE = 930;
/** A day counts as whole with a candle at 15:10: some feeds leave out the closing auction from 15:15. */
const LAST_NEEDED = 910;
/** Yahoo's 5-minute candles end here, so older holes stay. */
const LOOK_BACK_DAYS = 58;
const MINUTES_BACK_DAYS = 29;
const FIRST_LOAD_DAYS = 800;
const OVERLAP_DAYS = 20; // days compared to find a split
const LIVE_TV_MAX = 20; // a minute of paced requests: more would not be done before the next live run
const OFFLINE_LIMIT = 5; // one refused or unanswered request can be a busy computer
const LIVE_OVERLAP_SEC = 600; // late corrections
const MORNING = 556; // Yahoo has a split of today by now
const EVENING = 960; // TradingView is 15 minutes late

const isoBack = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
const at = (day, minute = 0) => Date.parse(`${day}T00:00:00+05:30`) / 1000 + minute * 60;
const minuteOf = (sec) => Math.floor(((sec + 19_800) % 86_400) / 60);
const dayOf = (sec) => istDateOf(sec * 1000);

/** The day itself when NSE trades on it, else the trading day before. */
function lastSession(day) {
  const closed = (d) => [0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || !!NSE_HOLIDAYS[d.slice(0, 4)]?.includes(d);
  while (closed(day)) day = isoBack(day, 1);
  return day;
}

/** Which of the two daily runs is due: "2026-12-23 am" from 09:16, "… pm" from 16:00 until the next morning. */
export function runKey(ms) {
  const minute = Math.floor((ms + 330 * 60_000) / 60_000) % 1440;
  const day = istDateOf(ms);
  return minute < MORNING ? `${isoBack(day, 1)} pm` : `${day} ${minute < EVENING ? "am" : "pm"}`;
}

/**
 * Whole days among the wanted ones: candles from the open to 15:15, and the high of the daily
 * candle. After a split Yahoo leaves the minutes of the days before it on the old scale.
 */
export function pickDays(bars, wanted, highs = new Map()) {
  const byDay = new Map();
  for (const b of bars) {
    const m = minuteOf(b.time);
    const day = dayOf(b.time);
    if (m >= OPEN && m < CLOSE && wanted.has(day)) (byDay.get(day) ?? byDay.set(day, []).get(day)).push(b);
  }
  const whole = [...byDay].filter(([day, list]) => {
    const high = Math.max(...list.map((b) => b.high));
    return minuteOf(list[0].time) < OPEN + 15 && minuteOf(list[list.length - 1].time) >= LAST_NEEDED && Math.abs(high / (highs.get(day) ?? high) - 1) < 0.04;
  });
  return { bars: whole.flatMap(([, list]) => list), days: whole.map(([day, list]) => ({ day, bars: list.length })) };
}

/** An overnight move no share makes by trading: a split, or a demerger, that the source did not adjust for. */
const hasGap = (bars) => bars.some((b, i) => i > 0 && Math.abs(Math.log(b.open / bars[i - 1].close)) > 0.4);

export function createCandleSync({ store, sources, getSymbols, now = () => Date.now(), logger = () => undefined }) {
  const state = { running: false, done: 0, total: 0, key: null, lastRunAt: null, lastLiveAt: null, liveSource: null, filled: {}, open: 0, coverage: null, error: null, note: null };

  /** TradingView's newest candles, [] when it has none. After some requests in a row without an answer it is left alone. */
  function tvReader(onGivenUp = () => undefined, max = Infinity) {
    let silent = 0;
    let asked = 0;
    return async (symbol, interval, count) => {
      if (silent >= OFFLINE_LIMIT || ++asked > max) return [];
      try {
        const bars = await sources.tradingview(symbol, interval, count);
        silent = 0;
        return bars;
      } catch (e) {
        if (e?.offline !== undefined && ++silent === OFFLINE_LIMIT) onGivenUp(); // undefined: it answered with an error
        return [];
      }
    };
  }

  async function each(items, job) {
    const queue = [...items];
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      for (let x = queue.shift(); x !== undefined; x = queue.shift()) await job(x);
    }));
  }

  /** The first connected broker that answers, else Yahoo. */
  async function fresh(symbol, interval, from, to, priority) {
    for (const b of sources.brokers()) {
      const bars = await b.load(symbol, interval, from, to).catch(() => []);
      if (bars.length) return { bars, source: b.id };
    }
    return { bars: await sources.yahoo(symbol, interval, from, to, priority).catch(() => []), source: "yahoo" };
  }

  /** Today's new minutes. Throws when the database refuses them or no source answers. */
  async function live(day) {
    const symbols = getSymbols();
    const newest = await store.newestMinutes(symbols, day);
    const nowSec = now() / 1000;
    const got = [];
    const tv = tvReader(undefined, LIVE_TV_MAX);
    await each(symbols, async (symbol) => {
      const from = Math.max(at(day, OPEN), (newest.get(symbol) ?? 0) - LIVE_OVERLAP_SEC);
      let r = await fresh(symbol, "1m", from, Math.floor(nowSec), "focus");
      // The last backup: a quarter of an hour late, so only when neither a broker nor Yahoo answers.
      if (!r.bars.length) r = { bars: await tv(symbol, "1m", Math.ceil((nowSec - from) / 60) + 1), source: "tradingview" };
      const bars = r.bars.filter((b) => b.time >= from && b.time + 60 <= nowSec && minuteOf(b.time) < CLOSE);
      if (bars.length) got.push({ symbol, bars, source: r.source });
    });
    if (!got.length) throw new Error("no source gave today's 1-minute candles");
    await store.saveMinutes(got);
    state.lastLiveAt = now();
    const count = (s) => got.filter((g) => g.source === s).length;
    state.liveSource = [...new Set(got.map((g) => g.source))].sort((a, b) => count(b) - count(a))[0];
    return got.length;
  }

  /** Daily candles since the last stored one, and the splits they show. */
  async function daily(symbols, today, last, tv) {
    const stored = await store.lastDays(symbols);
    const oldest = isoBack([...stored.values()].reduce((a, d) => (d < a ? d : a), today), OVERLAP_DAYS);
    const [inDaily, inMinutes] = await Promise.all([store.dailyHighs(symbols, oldest), store.minuteHighs(symbols, oldest)]);
    const loaded = new Map();
    await each(symbols, async (symbol) => {
      const from = stored.has(symbol) ? isoBack(stored.get(symbol), OVERLAP_DAYS) : isoBack(today, FIRST_LOAD_DAYS);
      let r = { bars: await tv(symbol, "1d", Math.round((at(today) - at(from)) / 86_400) + 1), source: "tradingview" };
      if (!r.bars.length) r = await fresh(symbol, "1d", at(from), Math.floor(now() / 1000));
      else if (hasGap(r.bars)) {
        // TradingView can give a split stock on the old scale for a while; saved prices must not go back to it.
        const other = await fresh(symbol, "1d", at(from), Math.floor(now() / 1000));
        if (!other.bars.length) return; // nobody to compare with: next run
        if (!hasGap(other.bars)) r = other;
      }
      const byDay = new Map(r.bars.map((b) => [dayOf(b.time), b]).filter(([day]) => day >= from && day <= last)); // Yahoo can add a second, live one for today
      loaded.set(symbol, { from, byDay, source: r.source });
    });
    const newestOf = (x) => [...x.byDay.keys()].sort().pop() ?? "";
    const session = [...loaded.values()].map(newestOf).sort().pop() ?? "";
    // A source can lack the last session of some stocks, and that day sets today's levels: ask the others.
    await each([...loaded].filter(([, x]) => x.source === "tradingview" && newestOf(x) < session), async ([symbol, x]) => {
      for (const b of (await fresh(symbol, "1d", at(x.from), Math.floor(now() / 1000))).bars) {
        const day = dayOf(b.time);
        if (day >= x.from && day <= last && !x.byDay.has(day)) x.byDay.set(day, b);
      }
    });
    const got = [];
    await each([...loaded], async ([symbol, { byDay, source }]) => {
      const bars = [...byDay].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, b]) => ({ ...b, day }));
      if (!bars.length) return;
      const freshHighs = new Map(bars.map((b) => [b.day, b.high]));
      // Each table is checked by itself, so a run that stopped half way never scales one of them twice.
      for (const [table, map] of [["candles_1m", inMinutes], ["candles_1d", inDaily]]) {
        const split = splitOf(map.get(symbol) ?? new Map(), freshHighs);
        if (!split) continue;
        await store.rescale(table, symbol, split);
        logger(`[candles] ${symbol}: ${table} up to ${split.until} multiplied by ${split.factor.toFixed(4)}`);
      }
      got.push({ symbol, bars, source });
    });
    await store.saveDaily(got);
    return got.length;
  }

  /** One symbol's incomplete days, best source first. */
  async function fillSymbol(symbol, missing, today, sessionsSince, highs, tv) {
    const oldest = [...missing].sort()[0];
    const nowSec = Math.floor(now() / 1000);
    const count = (perDay) => (sessionsSince(oldest) + 1) * perDay;
    const recent = isoBack(today, MINUTES_BACK_DAYS);
    const chunks = async (interval, from, days) => {
      const out = [];
      for (let t = at(from); t < nowSec; t += days * 86_400) out.push(...(await sources.yahoo(symbol, interval, t, Math.min(nowSec, t + days * 86_400 - 1)).catch(() => [])));
      return out;
    };
    const steps = [
      ["tradingview", 1, () => tv(symbol, "1m", count(375))],
      ...sources.brokers().map((b) => [b.id, 1, () => b.load(symbol, "1m", at([...missing].sort()[0]), nowSec)]),
      ["yahoo", 1, () => ([...missing].some((d) => d > recent) ? chunks("1m", oldest > recent ? oldest : recent, 7) : [])],
      ["tradingview", 5, () => tv(symbol, "5m", count(75))],
      ["yahoo", 5, () => chunks("5m", oldest, LOOK_BACK_DAYS)],
    ];
    for (const [source, step, load] of steps) {
      if (!missing.size) return;
      const bars = await Promise.resolve().then(load).catch(() => []);
      const got = pickDays(bars, missing, highs);
      if (!got.days.length) continue;
      const whole = new Set(got.days.map((d) => d.day));
      await store.saveMinutes([{ symbol, source, step, days: got.days, bars: got.bars }]);
      for (const day of whole) missing.delete(day);
      const name = `${source} ${step}-minute`;
      state.filled[name] = (state.filled[name] ?? 0) + whole.size;
    }
  }

  /** Everything up to yesterday, or up to today once the day is over. Resumes by itself: only what is missing is read. */
  async function fill() {
    if (state.running) return false;
    const key = runKey(now());
    const tv = tvReader(() => { state.note = "The TradingView container does not answer, so other sources were used."; });
    Object.assign(state, { running: true, error: null, note: null, filled: {}, done: 0, total: 0, open: 0 });
    try {
      state.coverage = await store.coverage(); // the page offers saved days while the gaps are filled
      const symbols = getSymbols();
      const today = istDateOf(now());
      const last = key === `${today} pm` ? today : isoBack(today, 1);
      // After a restart, on weekends and holidays: ask only for the symbols whose last session is not saved.
      // The morning of a trading day always asks, because a split of that day changes the older prices.
      const morning = key.endsWith("am") && lastSession(today) === today;
      const saved = morning ? new Map() : await store.lastDays(symbols);
      const late = symbols.filter((s) => !(saved.get(s) >= lastSession(last)));
      const got = symbols.length - late.length + (late.length ? await daily(late, today, last, tv) : 0);
      if (got < symbols.length / 2) throw new Error("daily candles are not available");
      const from = isoBack(today, LOOK_BACK_DAYS);
      const [highs, complete] = await Promise.all([store.dailyHighs(symbols, from), store.completeDays(symbols, from)]);
      const sessions = [...(highs.get("NIFTY") ?? new Map()).keys()];
      const jobs = [...highs].map(([symbol, list]) => [symbol, new Set([...list.keys()].filter((d) => d <= last && !complete.get(symbol)?.has(d)))]).filter(([, m]) => m.size);
      state.total = jobs.length;
      await each(jobs, async ([symbol, missing]) => {
        await fillSymbol(symbol, missing, today, (day) => sessions.filter((d) => d >= day).length, highs.get(symbol), tv);
        state.open += missing.size;
        state.done += 1;
      });
      state.coverage = await store.coverage();
      state.key = key;
      state.lastRunAt = now();
      logger(`[candles] ${key}: ${got} daily, filled ${JSON.stringify(state.filled)}, ${state.open} days still open`);
      return true;
    } catch (e) {
      state.error = String(e?.message || e).slice(0, 200);
      logger(`[candles] ${state.error}`);
      return false;
    } finally {
      state.running = false;
    }
  }

  return {
    live,
    fill,
    due: () => !state.running && state.key !== runKey(now()),
    read: store.read,
    status: () => ({ configured: true, ...state, zerodha: sources.hasZerodha() }),
  };
}
