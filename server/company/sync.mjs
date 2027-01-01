/** One run: company figures of all of NSE from one request, the day's candles, and price history where it is missing. */
import { gaps, goodBar, istDay } from "./sources.mjs";

const DAY_MS = 86_400_000;
const FEWEST = 2000; // NSE has about 3,600: far fewer means a broken answer, which must not be saved
const CLOSED = 16 * 60; // TradingView is 15 minutes late
const FIGURES_DAYS = 30; // company figures and statements; prices, names and dividends come every day
const RELOAD_DAYS = 30; // dividends and splits of the followed stocks, and symbols Yahoo did not know
const WORKERS = 2;
const PAUSE_MS = 300;
const SLOT = (18 * 60 + 30 - 330) * 60_000; // 18:30 IST

const back = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) - n * DAY_MS).toISOString().slice(0, 10);
const near = (a, b, by) => Math.abs(a / b - 1) <= by;

/** True when no run succeeded since the last 18:30. */
export const isDue = (last, now) => !last || last.at < Math.floor((now - SLOT) / DAY_MS) * DAY_MS + SLOT;

/** The day most candles are of. */
function sessionOf(list) {
  const count = new Map();
  for (const c of list) count.set(c.bar.day, (count.get(c.bar.day) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * The history to save for a company, or null when it does not fit TradingView's latest candle: then one of
 * the two has not adjusted for a split yet, and it is tried again next time.
 */
export function agreed(bars, c) {
  const upTo = bars.filter((b) => b.day <= c.bar.day);
  const last = upTo.at(-1);
  if (!last) return null;
  if (last.day === c.bar.day) {
    const before = upTo.at(-2);
    return near(last.close, c.bar.close, 0.03) && (!before || near(last.close, before.close, 0.4)) ? upTo : null;
  }
  return c.previousClose && near(last.close, c.previousClose, 0.01) && goodBar(c.bar) ? [...upTo, c.bar] : null;
}

export function createCompanySync({ store, sources, now = () => Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => undefined }) {
  async function run() {
    const started = now();
    const result = { companies: 0, prices: 0, loaded: 0, waiting: 0, held: [], price_day: null, problem: "" };
    try {
      await store.prepare();
      await work(result);
    } catch (e) {
      result.problem = String(e?.message || e).slice(0, 300);
    }
    const sec = (ms) => Math.floor(ms / 1000);
    await store.insert("sync_runs", [{ started_at: sec(started), finished_at: sec(now()), ...result }]).catch((e) => { result.problem ||= e.message; });
    log(result.problem ? `stopped: ${result.problem}` : `${result.companies} companies, ${result.prices} new candles, ${result.loaded} histories, ${result.waiting} waiting, ${result.held.length} held back ${result.held.slice(0, 10).join(" ")}`);
    return result;
  }

  async function work(result) {
    const today = istDay(now() / 1000);
    const saved = await store.lastStatements();
    const figures = !saved || saved <= back(today, FIGURES_DAYS);
    const list = await sources.companies({ figures });
    if (list.length < FEWEST) throw new Error(`TradingView gave only ${list.length} companies`);
    const session = sessionOf(list);
    const minute = Math.floor((now() / 60_000 + 330) % 1440);
    const closed = session < today || minute >= CLOSED;
    const last = await store.lastRun();

    const listed = await sources.listingDates().catch((e) => {
      log(`listing dates: ${e.message}`);
      return store.listed();
    });
    await store.insert("companies", list.map((c) => ({ symbol: c.symbol, name: c.name, kind: c.kind, sector: c.sector, industry: c.industry, isin: c.isin, listed: listed.get(c.symbol) ?? null, next_results: c.nextResults, last_seen: session })));
    await store.insert("index_members", list.flatMap((c) => c.indexes.map((index_name) => ({ index_name, day: session, symbol: c.symbol }))));
    if (figures) await store.insert("company_facts", list.filter((c) => c.facts).map((c) => ({ symbol: c.symbol, day: session, ...c.facts })));
    await store.insert("corporate_actions", list.filter((c) => c.dividend).map((c) => ({ symbol: c.symbol, kind: "dividend", ...c.dividend })));
    // Last: the next run asks for the figures again when this one stops before.
    if (figures) await store.insert("financials", list.flatMap((c) => c.statements.map((s) => ({ symbol: c.symbol, ...s }))));
    result.companies = list.length;
    log(`${list.length} companies, ${figures ? "with" : "without"} figures`);
    if (!closed) return; // today's candle is not finished: the evening run saves prices

    const [followed, closes, loads] = await Promise.all([store.followed(back(today, 10)), store.lastCloses(), store.loads()]);
    // Days without a run leave a hole that yesterday's close alone does not show.
    const missed = last?.priceDay && last.priceDay < session
      ? ((await sources.history("^NSEI", Date.parse(last.priceDay) / 1000))?.bars ?? []).some((b) => b.day > last.priceDay && b.day < session)
      : false;
    await store.insert("corporate_actions", await sources.nseActions(back(today, RELOAD_DAYS + 15), today).catch((e) => {
      log(`NSE actions: ${e.message}`);
      return [];
    }));
    const withBonus = await store.withBonus();
    const save = [];
    const queue = [];
    for (const c of list) {
      const load = loads.get(c.symbol);
      const old = !load || load.day <= back(today, RELOAD_DAYS);
      if (followed.has(c.symbol)) {
        if (old) queue.unshift(c);
        continue;
      }
      if (!load || (old && !load.bars) || (missed && load.bars)) { queue.push(c); continue; }
      if (!goodBar(c.bar)) continue;
      const before = (closes.get(c.symbol) ?? []).filter(([day]) => day < c.bar.day).at(-1);
      const moved = before && c.previousClose && !near(before[1], c.previousClose, 0.01);
      const jump = c.previousClose && !near(c.bar.close, c.previousClose, 0.4);
      if (load.bars && (!before || moved || jump)) { queue.push(c); continue; }
      // Yahoo has no history of this one, so its own candles follow TradingView's scale.
      if (moved) await store.rescale(c.symbol, { factor: c.previousClose / before[1], until: before[0] });
      save.push(c);
    }
    await store.saveBars(save.map((c) => ({ symbol: c.symbol, bars: [c.bar], source: "tradingview" })));
    result.prices = save.length;

    let stop = null;
    const loadOne = async (c) => {
      const h = await sources.history(c.symbol);
      let open = 0;
      if (!followed.has(c.symbol)) {
        const history = h?.bars.length ? await sources.repaired(c.symbol, h.bars) : null;
        const bars = history ? agreed(history, c) : goodBar(c.bar) ? [c.bar] : [];
        if (!bars) return void result.held.push(c.symbol);
        open = gaps(bars);
        await store.saveBars([{ symbol: c.symbol, bars, source: h?.bars.length ? "yahoo" : "tradingview" }]);
      }
      await store.insert("corporate_actions", (h?.actions ?? []).filter((a) => a.kind !== "split" || !withBonus.has(`${c.symbol}|${a.day}`)).map((a) => ({ symbol: c.symbol, ...a })));
      await store.insert("price_loads", [{ symbol: c.symbol, bars: h?.bars.length ?? 0, gaps: open }]);
      result.loaded += 1;
    };
    const total = queue.length;
    let failed = 0;
    let inARow = 0;
    await Promise.all(Array.from({ length: WORKERS }, async () => {
      while (!stop && queue.length) {
        try {
          await loadOne(queue.shift());
          inARow = 0;
        } catch (e) {
          failed += 1;
          if (e.busy || ++inARow >= 5) stop = e;
        }
        if (result.loaded && result.loaded % 250 === 0) log(`price history: ${result.loaded} of ${total}`);
        await wait(PAUSE_MS);
      }
    }));
    result.waiting = queue.length + failed;
    if (stop) log(`price history paused: ${stop.message}`);
    // Not before every history is in: a day counted as done is not looked at again.
    if (!result.waiting) result.price_day = session;
  }

  return { run };
}
