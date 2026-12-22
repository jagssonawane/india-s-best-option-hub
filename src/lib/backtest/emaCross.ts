/**
 * EMA 9/21 crossover backtest on real index and stock candles.
 *
 * A signal is known at a bar's close and filled at the next bar's open. The EMAs run on across days.
 * Intraday: entries inside a time window, exit on the opposite cross (which also reverses, inside the
 * window) and square-off at 15:00. Daily: positions are held until the opposite cross.
 *
 * There is no free history of option candles, so option modes are MODELLED: Black-Scholes on the real
 * index price with the previous close of India VIX as the volatility. Pages must say so.
 */
import {
  bsPrice,
  calcCharges,
  getBrokerPreset,
  getExpiries,
  getLotSize,
  getStrikeStep,
  isIndexSymbol,
  timeToExpiryYears,
  toISTDate,
  type OptionType,
  type Side,
} from "@/lib/options";
import { equityIntradayCharges } from "../../../server/engine/shared/intradayScan.mjs";
import { barDay, barMinute, ema, type Bar } from "@/lib/stockScan/indicators";
import { withDrawdown } from "./stats";
import type { EquityPoint } from "./types";

export type EmaTimeframe = "5" | "15" | "30" | "D";
export const EMA_MODES = {
  long_short: "Long and short",
  long_only: "Long only",
  short_only: "Short only",
  atm_buy: "Buy ATM option",
  itm_buy: "Buy deep ITM option",
  atm_sell: "Sell ATM option",
} as const;
export type EmaMode = keyof typeof EMA_MODES;
export const isOptionMode = (m: EmaMode) => m === "atm_buy" || m === "itm_buy" || m === "atm_sell";

export interface EmaConfig {
  symbol: string;
  timeframe: EmaTimeframe;
  mode: EmaMode;
  /** Entry window, minutes since midnight, both ends included (intraday only). */
  start: number;
  cutoff: number;
  lots: number;
  capital: number;
  brokerId: string;
}

export const DEFAULT_EMA: EmaConfig = {
  symbol: "NIFTY",
  timeframe: "15",
  mode: "long_short",
  start: 570,
  cutoff: 870,
  lots: 1,
  capital: 200_000,
  brokerId: "zerodha",
};
export const ENTRY_STARTS = [570, 600, 630] as const;
export const ENTRY_CUTOFFS = [690, 720, 750, 780, 810, 840, 870] as const;
const SQUARE_OFF = 900;
const FAST = 9;
const SLOW = 21;
const RATE = 0.065;
const ITM_STEPS = 5;

/** What the form may run: option modes need an index and an intraday timeframe. Null when fine. */
export function emaProblem(c: EmaConfig): string | null {
  if (!/^[A-Z0-9&-]{1,20}$/.test(c.symbol)) return "Enter an index or an NSE stock symbol.";
  if (isOptionMode(c.mode) && !isIndexSymbol(c.symbol))
    return "Option modes work on indices only: India VIX says nothing about one stock.";
  if (isOptionMode(c.mode) && c.timeframe === "D") return "Option modes work on intraday timeframes only.";
  if (c.timeframe !== "D" && c.start >= c.cutoff) return "The entry window must end after it starts.";
  if (!(c.capital >= 10_000)) return "Capital must be at least ₹10,000.";
  if (!(Number.isInteger(c.lots) && c.lots >= 1 && c.lots <= 100)) return "Lots must be a whole number from 1 to 100.";
  return null;
}

/** 30-minute bars from 15-minute ones (Yahoo's own start at 09:15, so the pairs line up). */
export function pairBars(bars: readonly Bar[]): Bar[] {
  const out: Bar[] = [];
  let slot = "";
  for (const b of bars) {
    const key = `${barDay(b)}|${Math.floor((barMinute(b) - 555) / 30)}`;
    const last = out[out.length - 1];
    if (key !== slot) out.push({ ...b });
    else
      Object.assign(last, {
        high: Math.max(last.high, b.high),
        low: Math.min(last.low, b.low),
        close: b.close,
        volume: (last.volume ?? 0) + (b.volume ?? 0),
      });
    slot = key;
  }
  return out;
}

/** 1 = bullish cross on this bar, −1 = bearish, 0 = none. An exact tie is neither side. */
export function crosses(closes: readonly number[]): Array<1 | -1 | 0> {
  const fast = ema(closes, FAST);
  const slow = ema(closes, SLOW);
  let side = 0;
  return closes.map((_, i) => {
    const f = fast[i];
    const s = slow[i];
    const now = f === null || s === null ? 0 : Math.sign(f - s);
    if (now === 0) return 0;
    const crossed = side !== 0 && now !== side;
    side = now;
    return crossed ? (now as 1 | -1) : 0;
  });
}

export interface EmaTrade {
  id: number;
  label: string;
  direction: "Long" | "Short";
  side: Side;
  entryDay: string;
  /** Minutes since midnight; null on daily candles. */
  entryAt: number | null;
  exitDay: string;
  exitAt: number | null;
  entrySpot: number;
  exitSpot: number;
  entry: number;
  exit: number;
  qty: number;
  gross: number;
  charges: number;
  net: number;
  reason: "Opposite cross" | "15:00 square-off" | "End of data";
  /** Closed by the opposite cross within two bars. */
  whipsaw: boolean;
}

export interface EmaResult {
  config: EmaConfig;
  modelled: boolean;
  trades: EmaTrade[];
  equity: EquityPoint[];
  days: number;
  net: number;
  charges: number;
  winRate: number | null;
  profitFactor: number | null;
  payoff: number | null;
  expectancy: number | null;
  maxDrawdown: number;
  maxDrawdownPct: number;
  whipsaws: number;
  /** Signals that could not be priced or did not fit the capital. */
  skipped: number;
}

interface Position {
  direction: 1 | -1;
  label: string;
  side: Side;
  qty: number;
  price: (spot: number, bar: Bar) => number;
  charge: (side: Side, price: number, day: string) => number;
  bar: Bar;
  index: number;
  spot: number;
  fill: number;
}

/** Slipped to the worse side and rounded to the ₹0.05 tick. Options: 0.5% + 0.5 points; others 0.02%. */
function slip(price: number, side: Side, option: boolean): number {
  const cost = option ? price * 0.005 + 0.5 : price * 0.0002;
  return side === "BUY"
    ? Math.ceil((price + cost) / 0.05 - 1e-9) * 0.05
    : Math.max(0.05, Math.floor((price - cost) / 0.05 + 1e-9) * 0.05);
}

/** `bars`: finished candles of the timeframe, oldest first. `vix`: daily India VIX (option modes). */
export function runEma(config: EmaConfig, bars: readonly Bar[], vix: readonly Bar[] = []): EmaResult {
  const daily = config.timeframe === "D";
  const option = isOptionMode(config.mode);
  const broker = getBrokerPreset(config.brokerId);
  const index = isIndexSymbol(config.symbol);
  const signals = crosses(bars.map((b) => b.close));
  const step = daily ? 0 : Number(config.timeframe);
  const trades: EmaTrade[] = [];
  let pos: Position | null = null;
  let skipped = 0;
  let realised = 0;

  const volOn = (day: string): number | null => {
    let v: number | null = null;
    for (const b of vix) {
      if (barDay(b) >= day) break;
      v = b.close / 100;
    }
    return v;
  };

  const build = (direction: 1 | -1, bar: Bar): Omit<Position, "bar" | "index" | "spot" | "fill"> | null => {
    const day = barDay(bar);
    if (!option) {
      // An index is traded as its future at the index price. A stock is whole shares for the capital.
      const lot = index
        ? getLotSize(config.symbol, getExpiries(config.symbol, toISTDate(day, "15:30"), 1)[0]?.date)
        : undefined;
      const qty = index ? (lot ?? 0) * config.lots : Math.floor(config.capital / bar.open);
      return {
        direction,
        qty,
        label: config.symbol,
        side: direction === 1 ? "BUY" : "SELL",
        price: (spot) => spot,
        charge: (side, price, on) =>
          index || daily
            ? calcCharges([{ type: "FUT", side, price, qty }], { broker, onDate: on }).total
            : equityIntradayCharges([{ side, price, qty }]),
      };
    }
    const sigma = volOn(day);
    const expiry = getExpiries(config.symbol, toISTDate(day, "15:30"), 1)[0]; // strictly after the trade day
    const lot = expiry && getLotSize(config.symbol, expiry.date);
    if (!sigma || !expiry || !lot) return null;
    const type: OptionType = (direction === 1) !== (config.mode === "atm_sell") ? "CE" : "PE";
    const gap = getStrikeStep(config.symbol);
    const atm = Math.round(bar.open / gap) * gap;
    const strike = config.mode === "itm_buy" ? atm + (type === "CE" ? -1 : 1) * ITM_STEPS * gap : atm;
    const qty = lot * config.lots;
    return {
      direction,
      qty,
      label: `${config.symbol} ${strike} ${type}`,
      side: config.mode === "atm_sell" ? "SELL" : "BUY",
      price: (spot, b) =>
        Math.max(
          0.05,
          bsPrice({
            S: spot,
            K: strike,
            T: timeToExpiryYears(expiry.date, new Date(b.time * 1000)),
            r: RATE,
            sigma,
            type,
          }),
        ),
      charge: (side, price, on) => calcCharges([{ type, side, price, qty }], { broker, onDate: on }).total,
    };
  };

  const open = (direction: 1 | -1, bar: Bar, i: number) => {
    if ((config.mode === "long_only" && direction < 0) || (config.mode === "short_only" && direction > 0)) return;
    const p = build(direction, bar);
    if (!p || p.qty < 1) {
      skipped += 1;
      return;
    }
    pos = { ...p, bar, index: i, spot: bar.open, fill: slip(p.price(bar.open, bar), p.side, option) };
  };

  const close = (bar: Bar, spot: number, i: number, reason: EmaTrade["reason"]) => {
    if (!pos) return;
    const out: Side = pos.side === "BUY" ? "SELL" : "BUY";
    const exit = slip(pos.price(spot, bar), out, option);
    const gross = (exit - pos.fill) * pos.qty * (pos.side === "BUY" ? 1 : -1);
    const charges = pos.charge(pos.side, pos.fill, barDay(pos.bar)) + pos.charge(out, exit, barDay(bar));
    realised += gross - charges;
    trades.push({
      id: trades.length + 1,
      label: pos.label,
      direction: pos.direction === 1 ? "Long" : "Short",
      side: pos.side,
      entryDay: barDay(pos.bar),
      entryAt: daily ? null : barMinute(pos.bar),
      exitDay: barDay(bar),
      exitAt: daily ? null : barMinute(bar),
      entrySpot: pos.spot,
      exitSpot: spot,
      entry: pos.fill,
      exit,
      qty: pos.qty,
      gross,
      charges,
      net: gross - charges,
      reason,
      whipsaw: reason === "Opposite cross" && i - pos.index <= 2,
    });
    pos = null;
  };

  const points: Array<Omit<EquityPoint, "drawdown" | "drawdownPct">> = [];
  bars.forEach((bar, i) => {
    const prev = bars[i - 1];
    const sameDay = !!prev && barDay(prev) === barDay(bar);
    const at = barMinute(bar);
    // Square off at 15:00, or at the last price of a day that has no 15:00 bar.
    if (!daily && pos && !sameDay) close(prev, prev.close, i - 1, "15:00 square-off");
    if (!daily && pos && at >= SQUARE_OFF) close(bar, bar.open, i, "15:00 square-off");
    const signal = prev && (daily || sameDay) ? signals[i - 1] : 0;
    if (signal && (daily || at < SQUARE_OFF)) {
      const held = pos as Position | null;
      if (held && held.direction !== signal) close(bar, bar.open, i, "Opposite cross");
      const known = prev ? barMinute(prev) + step : 0; // when the signal bar closed
      if (!pos && (daily || (known >= config.start && known <= config.cutoff))) open(signal, bar, i);
    }
    const last = i === bars.length - 1;
    if (last) close(bar, bar.close, i, "End of data");
    if (last || barDay(bars[i + 1]) !== barDay(bar)) {
      const held = pos as Position | null;
      const mark = held ? (held.price(bar.close, bar) - held.fill) * held.qty * (held.side === "BUY" ? 1 : -1) : 0;
      points.push({
        date: barDay(bar),
        pnl: realised + mark,
        equity: config.capital + realised + mark,
        inTrade: held !== null,
      });
    }
  });

  const won = trades.filter((t) => t.net > 0);
  const lost = trades.filter((t) => t.net < 0);
  const sum = (xs: EmaTrade[]) => xs.reduce((a, t) => a + t.net, 0);
  const equity = withDrawdown(points);
  return {
    config,
    modelled: option,
    trades,
    equity,
    days: points.length,
    net: realised,
    skipped,
    charges: trades.reduce((a, t) => a + t.charges, 0),
    winRate: trades.length ? (won.length / trades.length) * 100 : null,
    profitFactor: won.length && lost.length ? sum(won) / -sum(lost) : null,
    payoff: won.length && lost.length ? sum(won) / won.length / (-sum(lost) / lost.length) : null,
    expectancy: trades.length ? realised / trades.length : null,
    maxDrawdown: Math.min(0, ...equity.map((p) => p.drawdown)),
    maxDrawdownPct: Math.min(0, ...equity.map((p) => p.drawdownPct)),
    whipsaws: trades.filter((t) => t.whipsaw).length,
  };
}
