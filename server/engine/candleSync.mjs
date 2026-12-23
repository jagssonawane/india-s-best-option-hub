/**
 * Keeps the candle store up to date.
 *
 *   live(day)    after every closed 5-minute candle: today's new minutes of every symbol
 *   fill()       twice a day (see runKey): daily candles, splits, and every finished day that is not complete
 */
import { splitOf } from "./candleStore.mjs";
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
const OFFLINE_LIMIT = 5; // one refused connection can be a busy computer
const LIVE_OVERLAP_SEC = 600; // late corrections
const MORNING = 556; // Yahoo has a split of today by now
const EVENING = 960; // TradingView is 15 minutes late

const isoBack = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
const at = (day, minute = 0) => Date.parse(`${day}T00:00:00+05:30`) / 1000 + minute * 60;
const minuteOf = (sec) => Math.floor(((sec + 19_800) % 86_400) / 60);
const dayOf = (sec) => istDateOf(sec * 1000);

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

export function createCandleSync({ store, sources, getSymbols, now = () => Date.now(), logger = () => undefined }) {
  const state = { running: false, done: 0, total: 0, key: null, lastRunAt: null, lastLiveAt: null, liveSource: null, filled: {}, open: 0, coverage: null, error: null, note: null };

  let offline = 0; // refused connections to the TradingView container in a row

  async function each(items, job) {
    const queue = [...items];
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      for (let x = queue.shift(); x !== undefined; x = queue.shift()) await job(x);
    }));
  }

  /** Zerodha while it answers, else Yahoo. */
  async function fresh(symbol, interval, from, to, priority) {
    if (sources.hasZerodha()) {
      const bars = await sources.zerodha(symbol, interval, from, to).catch(() => []);
      if (bars.length) return { bars, source: "zerodha" };
    }
    return { bars: await sources.yahoo(symbol, interval, from, to, priority), source: "yahoo" };
  }

  /** Today's new minutes. Throws when the database refuses them or no source answers. */
  async function live(day) {
    const symbols = getSymbols();
    const newest = await store.newestMinutes(symbols, day);
    const nowSec = now() / 1000;
    const got = [];
    await each(symbols, async (symbol) => {
      const from = Math.max(at(day, OPEN), (newest.get(symbol) ?? 0) - LIVE_OVERLAP_SEC);
      const r = await fresh(symbol, "1m", from, Math.floor(nowSec), "focus").catch(() => null);
      const bars = r?.bars.filter((b) => b.time >= from && b.time + 60 <= nowSec && minuteOf(b.time) < CLOSE);
      if (bars?.length) got.push({ symbol, bars, source: r.source });
    });
    if (!got.length) throw new Error("no source gave today's 1-minute candles");
    await store.saveMinutes(got);
    state.lastLiveAt = now();
    state.liveSource = got.some((g) => g.source === "zerodha") ? "zerodha" : "yahoo";
    return got.length;
  }

  /** Daily candles since the last stored one, and the splits they show. */
  async function daily(symbols, today, last) {
    const stored = await store.lastDays(symbols);
    const oldest = isoBack([...stored.values()].reduce((a, d) => (d < a ? d : a), today), OVERLAP_DAYS);
    const [inDaily, inMinutes] = await Promise.all([store.dailyHighs(symbols, oldest), store.minuteHighs(symbols, oldest)]);
    const loaded = new Map();
    await each(symbols, async (symbol) => {
      const from = stored.has(symbol) ? isoBack(stored.get(symbol), OVERLAP_DAYS) : isoBack(today, FIRST_LOAD_DAYS);
      const r = await fresh(symbol, "1d", at(from), Math.floor(now() / 1000)).catch(() => null);
      const byDay = new Map(r?.bars.map((b) => [dayOf(b.time), b]).filter(([day]) => day <= last)); // Yahoo can add a second, live one for today
      loaded.set(symbol, { from, byDay, source: r?.source ?? "tradingview" });
    });
    const newestOf = (x) => [...x.byDay.keys()].sort().pop() ?? "";
    const session = [...loaded.values()].map(newestOf).sort().pop() ?? "";
    // Yahoo can return an empty candle for the last session of many stocks, and that day sets today's levels.
    await each([...loaded].filter(([, x]) => newestOf(x) < session), async ([symbol, x]) => {
      const days = Math.round((at(today) - at(x.from)) / 86_400) + 1;
      for (const b of await sources.tradingview(symbol, "1d", days).catch(() => [])) {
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
  async function fillSymbol(symbol, missing, today, sessionsSince, highs) {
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
      ["zerodha", 1, () => (sources.hasZerodha() ? sources.zerodha(symbol, "1m", at(oldest), nowSec) : [])],
      ["tradingview", 1, () => sources.tradingview(symbol, "1m", count(375))],
      ["yahoo", 1, () => ([...missing].some((d) => d > recent) ? chunks("1m", oldest > recent ? oldest : recent, 7) : [])],
      ["tradingview", 5, () => sources.tradingview(symbol, "5m", count(75))],
      ["yahoo", 5, () => chunks("5m", oldest, LOOK_BACK_DAYS)],
    ];
    for (const [source, step, load] of steps) {
      if (!missing.size) return;
      if (source === "tradingview" && state.note) continue;
      const bars = await Promise.resolve().then(load).catch((e) => {
        if (e?.offline && ++offline >= OFFLINE_LIMIT) state.note = "The TradingView container is not running, so Yahoo was used.";
        return [];
      });
      if (source === "tradingview" && bars.length) offline = 0;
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
    offline = 0;
    Object.assign(state, { running: true, error: null, note: null, filled: {}, done: 0, total: 0, open: 0 });
    try {
      state.coverage = await store.coverage(); // the page offers saved days while the gaps are filled
      const symbols = getSymbols();
      const today = istDateOf(now());
      const last = key === `${today} pm` ? today : isoBack(today, 1);
      const got = await daily(symbols, today, last);
      if (got < symbols.length / 2) throw new Error("daily candles are not available");
      const from = isoBack(today, LOOK_BACK_DAYS);
      const [highs, complete] = await Promise.all([store.dailyHighs(symbols, from), store.completeDays(symbols, from)]);
      const sessions = [...(highs.get("NIFTY") ?? new Map()).keys()];
      const jobs = [...highs].map(([symbol, list]) => [symbol, new Set([...list.keys()].filter((d) => d <= last && !complete.get(symbol)?.has(d)))]).filter(([, m]) => m.size);
      state.total = jobs.length;
      await each(jobs, async ([symbol, missing]) => {
        await fillSymbol(symbol, missing, today, (day) => sessions.filter((d) => d >= day).length, highs.get(symbol));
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
