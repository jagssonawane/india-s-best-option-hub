/**
 * Rules of the two intraday stock scanners, shared by the browser (live view and replay) and the
 * background engine (Telegram). Pure: 5-minute candles in, one row out. The VWAP is built from the
 * candles (typical price × volume). Two sites give two sets of pivots, so each has its own use:
 *   the list    as on Chartink: from the exchange's official close (its screeners "stocks-greater-than-r1"
 *               and "fire-and-forget-pattern"), with more than 99,999 shares traded
 *   the levels  as on Zerodha's intraday chart: from the last price traded in the session before
 *
 * R1→R3 breakout (long): the 09:15–09:30 candle closed above R2 (or R1) with the stock up on the day →
 * watch. A later 15-minute close above R2 and the VWAP, from 09:45 until 15:00 → signal. Stop: the low of
 * that candle. Target: R3. Stop and target are followed on 5-minute candles. Three checks (sector, 20-day average, room to R3) mark it; when
 * they were made and none failed, half is booked at R3, the stop moves to the entry and then trails the
 * 15-minute lows.
 *
 * Fire and Forget (short): the first hour closed above the previous close with an upper wick more than
 * twice the rest of its range; the stock then turns down on the day → watch. A later 1-hour close
 * below S1 and the VWAP, at 11:15, 12:15, 13:15 or 14:15 → signal. S2 and S3 are the goals, followed on
 * 5-minute candles.
 *
 * Both days end at 15:15. A stop and a target inside one candle count as the stop.
 */

/** Minutes since IST midnight. */
export const OPEN = 555;
export const FIRST_15 = 570;
export const FIRST_HOUR = 615;
const LAST_ENTRY = 900;
const END = 915;
const INVALID_MOVE = 0.05;
const MIN_SHARES = 99_999;
export const POSITION_INR = 10_000;

const IST_OFFSET_SEC = 19_800;
const minuteOf = (sec) => Math.floor(((sec + IST_OFFSET_SEC) % 86_400) / 60);
/** 00:00 IST of an ISO day, in seconds. */
const midnight = (day) => Date.parse(`${day}T00:00:00+05:30`) / 1000;
const isoDay = (sec) => new Date((sec + IST_OFFSET_SEC) * 1000).toISOString().slice(0, 10);

/** Pivots, S3 to R3, with Zerodha's formulas (the same as src/lib/levels/pivots.ts). */
export function pivotLevels({ high, low, close }) {
  const p = (high + low + close) / 3;
  return {
    p,
    r1: 2 * p - low,
    r2: p + high - low,
    r3: p + 2 * (high - low),
    s1: 2 * p - high,
    s2: p - (high - low),
    s3: p - 2 * (high - low),
  };
}

/** The session before with the last price traded, when that is known and fits the day's range. */
const chartDay = (prev, last) => (last >= prev.low * 0.999 && last <= prev.high * 1.001 ? { ...prev, close: last } : prev);

/** False when only one of the daily and the intraday prices is adjusted for a split: every level would be wrong. */
function sameScale({ before, prevLast, bars }) {
  const { close } = before[before.length - 1];
  const off = (price, limit) => price / close > 1 + limit || close / price > 1 + limit;
  return !off(bars[0].open, 0.5) && (prevLast === null || !off(prevLast, 0.05));
}

/** The day's completed 5-minute candles with start/end minutes, the running VWAP and volume (null when unknown). */
export function sessionBars(candles, day, nowSec = Infinity) {
  const from = midnight(day);
  const rows = candles
    .filter(
      (c) =>
        c.time >= from &&
        c.time < from + 86_400 &&
        c.time + 300 <= nowSec &&
        minuteOf(c.time) >= OPEN &&
        minuteOf(c.time) < 930,
    )
    .sort((a, b) => a.time - b.time);
  const weighted = rows.some((c) => c.volume > 0);
  let vol = 0;
  let value = 0;
  return rows.map((c) => {
    const w = weighted ? c.volume || 0 : 1;
    vol += w;
    value += ((c.high + c.low + c.close) / 3) * w;
    const start = minuteOf(c.time);
    return {
      start,
      end: start + 5,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      vwap: vol > 0 ? value / vol : null,
      volume: weighted ? vol : null,
    };
  });
}

/** The candle [start, end) built from 5-minute ones; null when its last part is missing. */
function merge(bars, start, end) {
  const parts = bars.filter((b) => b.start >= start && b.end <= end);
  if (!parts.length || parts[parts.length - 1].end !== end) return null;
  const last = parts[parts.length - 1];
  return {
    start,
    end,
    open: parts[0].open,
    high: Math.max(...parts.map((b) => b.high)),
    low: Math.min(...parts.map((b) => b.low)),
    close: last.close,
    vwap: last.vwap,
  };
}

const endsCandle = (bar, size) => (bar.end - OPEN) % size === 0;

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** What was known when the signal came, in percent, for the study of failed signals. Null: not known. */
function circumstances({ bar, bars, before, goal, stop = null, side, market }) {
  const prev = before[before.length - 1];
  const past = bars.filter((b) => b.end <= bar.end);
  const recent = before.slice(-14);
  const range = mean(recent.map((d) => d.high - d.low));
  const volume = mean(recent.map((d) => d.volume ?? 0));
  const dir = side === "BUY" ? 1 : -1;
  const from = (x) => (bar.close / x - 1) * 100;
  return {
    change: from(prev.close),
    gap: (past[0].open / prev.close - 1) * 100,
    vwap: from(bar.vwap),
    goal: (goal / bar.close - 1) * 100 * dir,
    risk: stop === null ? null : (1 - stop / bar.close) * 100 * dir,
    used: range && recent.length >= 5 ? ((Math.max(...past.map((b) => b.high)) - Math.min(...past.map((b) => b.low))) / range) * 100 : null,
    volume: volume && bar.volume !== null ? (bar.volume / volume) * 100 : null,
    market,
  };
}

/**
 * The three checks at `price`. Each is [true | false | null, text]; null means its data is missing,
 * which never blocks a signal.
 */
export function judge({ price, r3, before = [], sector = null }) {
  const closes = before.slice(-20).map((d) => d.close);
  const sma = closes.length === 20 ? closes.reduce((a, b) => a + b, 0) / 20 : null;
  const highs = before.slice(-10).map((d) => d.high);
  const ceilings = highs.filter((h) => h > price && h < r3);
  const f = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(2)}%`;
  return {
    sector: sector
      ? [sector.own >= 1 && sector.own >= sector.nifty, `${sector.name} ${f(sector.own)}, NIFTY ${f(sector.nifty)}`]
      : [null, "No sector data"],
    trend:
      sma === null
        ? [null, "Fewer than 20 daily candles"]
        : [price > sma, `Price ${price > sma ? "above" : "below"} its 20-day average ${sma.toFixed(2)}`],
    room: !highs.length
      ? [null, "No daily candles"]
      : ceilings.length
        ? [false, `A 10-day high of ${Math.min(...ceilings).toFixed(2)} is under R3`]
        : [true, "No 10-day high between the price and R3"],
  };
}

/** Checks were made and none failed. All missing is not strong. */
export const strong = (checks) => {
  const v = Object.values(checks ?? {}).map((c) => c[0]);
  return v.some((x) => x !== null) && !v.includes(false);
};

/** Charges of equity intraday orders: ₹20 or 0.03% brokerage, STT, NSE, SEBI, stamp duty and GST. */
export function equityIntradayCharges(fills) {
  let brokerage = 0;
  let levies = 0;
  let taxed = 0;
  for (const { side, price, qty } of fills) {
    const t = price * qty;
    brokerage += Math.min(20, t * 0.0003);
    taxed += t * (0.0000307 + 0.000001);
    levies += side === "SELL" ? t * 0.00025 : t * 0.00003;
  }
  return brokerage + levies + taxed + 0.18 * (brokerage + taxed);
}

/** Whole shares for `capital` at the entry; `exits` are [price, share of the position]. */
export function money(side, entry, exits, capital = POSITION_INR) {
  const qty = Math.floor(capital / entry);
  if (qty < 1) return { qty: 0, gross: null, charges: null, net: null };
  let left = qty;
  const parts = exits
    .map(([price, share], i) => {
      const q = i === exits.length - 1 ? left : Math.floor(qty * share);
      left -= q;
      return { price, qty: q };
    })
    .filter((p) => p.qty > 0);
  const dir = side === "BUY" ? 1 : -1;
  const gross = parts.reduce((a, p) => a + (p.price - entry) * p.qty * dir, 0);
  const charges = equityIntradayCharges([
    { side, price: entry, qty },
    ...parts.map((p) => ({ ...p, side: side === "BUY" ? "SELL" : "BUY" })),
  ]);
  return { qty, gross, charges, net: gross - charges };
}

/**
 * One stock's day under the R1→R3 rules, or null when it is not on the 09:30 list.
 * `before`: daily candles before the day, oldest first. `sectorAt(minute)` → { name, own, nifty } | null.
 * `over`: the day is finished, so whatever is still open closes at the last price. `listed`: follow it
 * even when its first candle does not qualify (a pasted list). `prevLast`: the last price traded in the
 * session before. `marketAt(minute)` → NIFTY's change on the day in percent | null.
 */
export function scanBreakout({
  symbol,
  bars,
  before,
  level = "r2",
  require = false,
  sectorAt = () => null,
  marketAt = () => null,
  prevLast = null,
  over = false,
  listed = false,
}) {
  const prev = before[before.length - 1];
  const first = merge(bars, OPEN, FIRST_15);
  if (!prev || !first) return null;
  const L = pivotLevels(chartDay(prev, prevLast));
  if (!listed && !(first.close > pivotLevels(prev)[level] && first.close > prev.close)) return null;

  const s = {
    scanner: "r1r3",
    symbol,
    side: "BUY",
    status: "watching",
    note: "",
    prevClose: prev.close,
    levels: L,
    firstClose: first.close,
    triggeredAt: null,
    triggeredPrice: null,
    signalAt: null,
    entry: null,
    stop: null,
    exit: null,
    endedAt: null,
    partial: null,
    partialAt: null,
    best: null,
    checks: null,
    facts: null,
    last: first.close,
    vwap: first.vwap,
  };
  const trigger = (q) => {
    if (s.triggeredPrice === null && q.vwap !== null && q.close > Math.max(L.r1, q.vwap)) {
      s.triggeredAt = q.end;
      s.triggeredPrice = q.close;
    }
  };
  trigger(first);

  for (const bar of bars) {
    if (bar.start < FIRST_15 || bar.start >= END) continue;
    if (s.status === "signal") outcome(s, bar, L.r3);
    if (s.status !== "watching" && s.status !== "signal") break;
    s.last = bar.close;
    s.vwap = bar.vwap;

    const quarter = endsCandle(bar, 15) ? merge(bars, bar.end - 15, bar.end) : null;
    if (quarter) {
      trigger(quarter);
      const goal = [L.r2, L.r3].find((x) => x > (s.triggeredPrice ?? Infinity));
      if (
        s.status === "watching" &&
        s.triggeredPrice !== null &&
        quarter.vwap !== null &&
        quarter.close < quarter.vwap &&
        quarter.close <= s.triggeredPrice * (1 - INVALID_MOVE) &&
        !(goal && bars.some((b) => b.start >= s.triggeredAt && b.end <= bar.end && b.high >= goal))
      ) {
        s.status = "invalid";
        s.endedAt = quarter.end;
        s.note = "Closed below the VWAP, 5% under its first close above R1";
        break;
      }
      // A strong signal's stop trails the 15-minute lows once half is booked, or if it came above R3.
      if (
        s.status === "signal" &&
        strong(s.checks) &&
        (s.partial !== null || s.entry >= L.r3) &&
        quarter.end > s.signalAt
      )
        s.stop = Math.max(s.stop, quarter.low);
    }

    if (s.status !== "watching") continue;
    s.checks = judge({ price: bar.close, r3: L.r3, before, sector: sectorAt(bar.end) });
    if (!quarter || bar.end > LAST_ENTRY || bar.vwap === null || bar.close <= L.r2 || bar.close <= bar.vwap || (bar.volume !== null && bar.volume <= MIN_SHARES)) continue;
    if (bar.close >= L.r3 && !strong(s.checks)) {
      s.status = "skipped";
      s.endedAt = bar.end;
      s.note = "Already at or above R3";
      break;
    }
    if (quarter.low >= bar.close) {
      s.note = "Waiting: the 15-minute candle closed at its low, no room for the stop";
      continue;
    }
    if (require && Object.values(s.checks).some((c) => c[0] === false)) {
      s.note = "Held back by the checks";
      continue;
    }
    Object.assign(s, {
      status: "signal",
      note: "",
      signalAt: bar.end,
      entry: bar.close,
      stop: quarter.low,
      best: bar.close,
      facts: circumstances({ bar, bars, before, goal: L.r3, stop: quarter.low, side: "BUY", market: marketAt(bar.end) }),
    });
  }

  if (over && s.status === "signal") {
    s.status = s.partial === null ? "closed" : "target";
    s.exit = s.last;
    s.endedAt = END;
    s.note = s.partial === null ? "Neither R3 nor the stop by 15:15" : "Half booked at R3, the rest closed at 15:15";
  } else if (over && s.status === "watching") {
    s.status = "no_signal";
    s.note ||= "No 15-minute close above R2 and the VWAP after the first candle";
  }
  if (s.entry === null) return { ...s, resultPct: null, money: null };
  const out = s.exit ?? s.last;
  const move = (x) => (x / s.entry - 1) * 100;
  return {
    ...s,
    resultPct: s.partial === null ? move(out) : 0.5 * move(s.partial) + 0.5 * move(out),
    money: money(
      "BUY",
      s.entry,
      s.partial === null
        ? [[out, 1]]
        : [
            [s.partial, 0.5],
            [out, 0.5],
          ],
    ),
  };
}

function outcome(s, bar, r3) {
  s.best = Math.max(s.best, bar.high);
  if (bar.low <= s.stop) {
    s.status = s.partial === null ? "stopped" : "target";
    s.exit = Math.min(s.stop, bar.open); // gapped through: the stop price was never there
    s.endedAt = bar.end;
    s.last = bar.close;
    if (s.partial !== null) s.note = "Half booked at R3, the rest left at the trailed stop";
  } else if (bar.high >= r3 && !strong(s.checks)) {
    s.status = "target";
    s.exit = r3;
    s.endedAt = bar.end;
    s.last = bar.close;
  } else if (bar.high >= r3 && s.partial === null && s.entry < r3) {
    s.partial = r3;
    s.partialAt = bar.end;
    s.stop = Math.max(s.stop, s.entry);
  }
}

/** One stock's day under the Fire and Forget rules, or null when its first hour does not fit. */
export function scanFire({ symbol, bars, before, marketAt = () => null, prevLast = null, over = false, listed = false }) {
  const prev = before[before.length - 1];
  const hour = merge(bars, OPEN, FIRST_HOUR);
  if (!prev || !hour) return null;
  if (!listed && !(hour.close > prev.close && hour.high - hour.close > 2 * (hour.close - hour.low))) return null;
  const L = pivotLevels(chartDay(prev, prevLast));
  const s = {
    scanner: "fire",
    symbol,
    side: "SELL",
    status: listed ? "watching" : "candidate",
    note: "",
    prevClose: prev.close,
    levels: L,
    firstClose: hour.close,
    triggeredAt: null,
    triggeredPrice: null,
    signalAt: null,
    entry: null,
    stop: null,
    exit: null,
    endedAt: null,
    partial: null,
    partialAt: null,
    best: null,
    checks: null,
    facts: null,
    last: hour.close,
    vwap: hour.vwap,
  };
  for (const bar of bars) {
    if (bar.start < FIRST_HOUR || bar.start >= END) continue;
    s.last = bar.close;
    s.vwap = bar.vwap;
    if (s.entry !== null) s.best = Math.min(s.best, bar.low);
    if (s.status === "candidate" && bar.close < prev.close) s.status = "watching";
    const h = endsCandle(bar, 60) ? merge(bars, bar.end - 60, bar.end) : null;
    if (h && s.triggeredPrice === null && h.vwap !== null && h.close < Math.min(L.s1, h.vwap)) {
      s.triggeredAt = h.end;
      s.triggeredPrice = h.close;
    }
    const q = endsCandle(bar, 15) ? merge(bars, bar.end - 15, bar.end) : null;
    const goal = [L.s2, L.s3].find((x) => x < (s.triggeredPrice ?? -Infinity));
    if (
      q &&
      s.triggeredPrice !== null &&
      q.vwap !== null &&
      q.close > q.vwap &&
      q.close >= s.triggeredPrice * (1 + INVALID_MOVE) &&
      !(goal && bars.some((b) => b.start >= s.triggeredAt && b.end <= bar.end && b.low <= goal))
    ) {
      s.status = "invalid";
      s.endedAt = q.end;
      s.note = "Closed above the VWAP, 5% over its first hourly close below S1";
      break;
    }
    if (s.entry === null && h && h.end <= LAST_ENTRY && h.vwap !== null && h.close < L.s1 && h.close < h.vwap) {
      Object.assign(s, { status: "signal", signalAt: bar.end, entry: bar.close, best: bar.close, facts: circumstances({ bar, bars, before, goal: L.s2, side: "SELL", market: marketAt(bar.end) }) });
    }
  }
  if (s.entry !== null && s.status === "signal") {
    // A goal the price had already passed at the signal was not reached by the trade.
    const next = s.entry > L.s2 ? "S2" : s.entry > L.s3 ? "S3" : null;
    const reached = next !== null && s.best <= (next === "S2" ? L.s2 : L.s3);
    if (reached) s.note = s.best <= L.s3 ? "Reached S3" : "Reached S2";
    if (over) {
      s.status = reached ? "target" : "closed";
      s.note ||= next ? `${next} was not reached by 15:15` : "Already at or below S3 at the signal";
      s.endedAt = END;
    }
  } else if (over && s.entry === null && s.status !== "invalid") {
    s.note =
      s.status === "candidate"
        ? "Its first hour fits, but it never turned down on the day"
        : "No 1-hour close below S1 and the VWAP by 14:15";
    s.status = "no_signal";
  }
  if (s.entry === null) return { ...s, resultPct: null, money: null };
  if (over || s.status === "invalid") s.exit = s.last;
  return { ...s, resultPct: (1 - s.last / s.entry) * 100, money: money("SELL", s.entry, [[s.last, 1]]) };
}

/**
 * The whole list for one day. `daily` and `intraday` map a symbol to its candles; `sectors` maps a
 * symbol to its sector name. `previous` maps a symbol to intraday candles of the session before, for the last
 * price traded; without them the official close is used. Sector moves are the plain average of the members' change on the day.
 */
export function scanDay({
  scanner,
  day,
  symbols,
  daily,
  intraday,
  previous = new Map(),
  sectors = {},
  nowSec = Infinity,
  level,
  require,
  listed = false,
}) {
  const over = nowSec >= Date.parse(`${day}T15:15:00+05:30`) / 1000;
  const stocks = new Map();
  const skipped = [];
  const needed = scanner === "fire" ? FIRST_HOUR : FIRST_15;
  const from = midnight(day);
  const dailyBefore = new Map([...new Set(["NIFTY", ...symbols])].map((s) => [s, (daily.get(s) ?? []).filter((d) => d.time < from)]));
  const lastDay = (list) => (list.length ? Math.floor((list[list.length - 1].time + 19_800) / 86_400) : 0);
  let session = 0;
  for (const list of dailyBefore.values()) session = Math.max(session, lastDay(list));
  const load = (symbol) => {
    // Levels of an older day would be wrong without anyone noticing: a stock without the last session is left out.
    const own = dailyBefore.get(symbol);
    const before = lastDay(own) === session ? own : [];
    const last = previous.get(symbol)?.findLast((b) => b.time < from);
    // Only a candle from the end of that very session holds its last price.
    const isLast = last && before.length && last.time >= midnight(isoDay(before[before.length - 1].time)) + 925 * 60;
    return { before, prevLast: isLast ? last.close : null, bars: sessionBars(intraday.get(symbol) ?? [], day, nowSec) };
  };
  for (const symbol of symbols) {
    const x = load(symbol);
    if (x.before.length && merge(x.bars, OPEN, needed) && sameScale(x)) stocks.set(symbol, x);
    else skipped.push(symbol);
  }

  const closeBy = (x, minute) => {
    let c = null;
    for (const b of x.bars) if (b.end <= minute) c = b.close;
    const prev = x.before[x.before.length - 1]?.close;
    return c === null || !prev ? null : (c / prev - 1) * 100;
  };
  const nifty = load("NIFTY");
  const marketAt = (minute) => closeBy(nifty, minute);
  const memo = new Map();
  const sectorAt = (name) => (minute) => {
    if (!name) return null;
    const key = `${name}@${minute}`;
    if (!memo.has(key)) {
      const own = [...stocks]
        .filter(([s]) => sectors[s] === name)
        .map(([, x]) => closeBy(x, minute))
        .filter((v) => v !== null);
      const n = closeBy(nifty, minute);
      memo.set(
        key,
        own.length >= 3 && n !== null ? { name, own: own.reduce((a, b) => a + b, 0) / own.length, nifty: n } : null,
      );
    }
    return memo.get(key);
  };

  const rows = [];
  for (const [symbol, x] of stocks) {
    const row =
      scanner === "fire"
        ? scanFire({ symbol, ...x, marketAt, over, listed })
        : scanBreakout({ symbol, ...x, marketAt, level, require, over, listed, sectorAt: sectorAt(sectors[symbol]) });
    if (row) rows.push({ ...row, day });
  }
  rows.sort((a, b) => (a.signalAt ?? 9999) - (b.signalAt ?? 9999) || a.symbol.localeCompare(b.symbol));
  return { scanner, day, over, checked: stocks.size, skipped, rows };
}

/** "09:35" from minutes since midnight. */
export const clock = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
