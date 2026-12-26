export interface ScanCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}
export interface SessionBar {
  start: number;
  end: number;
  open: number;
  high: number;
  low: number;
  close: number;
  vwap: number | null;
  /** Shares traded since the open; null when the candles have no volume. */
  volume: number | null;
}
/** Percent, as known when the signal came. */
export interface SignalFacts {
  /** On the day. */
  change: number;
  gap: number;
  /** From the entry to the VWAP, to R3 or S2, and to the stop. */
  vwap: number;
  goal: number;
  risk: number | null;
  /** Of an average day's range and volume. */
  used: number | null;
  volume: number | null;
  /** NIFTY on the day. */
  market: number | null;
}
export interface PivotLevels {
  p: number;
  r1: number;
  r2: number;
  r3: number;
  s1: number;
  s2: number;
  s3: number;
}
export type IntradayScanner = "r1r3" | "fire";
export type IntradayStatus =
  "candidate" | "watching" | "signal" | "target" | "stopped" | "skipped" | "closed" | "invalid" | "no_signal";
export type ScanCheck = [ok: boolean | null, text: string];
export interface ScanMoney {
  qty: number;
  gross: number | null;
  charges: number | null;
  net: number | null;
}
export interface IntradayRow {
  scanner: IntradayScanner;
  symbol: string;
  day: string;
  side: "BUY" | "SELL";
  status: IntradayStatus;
  note: string;
  prevClose: number;
  levels: PivotLevels;
  firstClose: number;
  /** Minutes since IST midnight, like every other `…At`. */
  triggeredAt: number | null;
  triggeredPrice: number | null;
  signalAt: number | null;
  entry: number | null;
  stop: number | null;
  exit: number | null;
  endedAt: number | null;
  /** Half booked at R3 by a strong signal. */
  partial: number | null;
  partialAt: number | null;
  /** Best price since the signal (highest for a buy, lowest for a sell). */
  best: number | null;
  checks: Record<"sector" | "trend" | "room", ScanCheck> | null;
  /** Absent in days saved by an older version. */
  facts?: SignalFacts | null;
  last: number;
  vwap: number | null;
  resultPct: number | null;
  money: ScanMoney | null;
}
export interface DayScan {
  scanner: IntradayScanner;
  day: string;
  over: boolean;
  checked: number;
  skipped: string[];
  rows: IntradayRow[];
}
interface StockDay {
  symbol: string;
  bars: SessionBar[];
  before: readonly ScanCandle[];
  prevLast?: number | null;
  marketAt?: (minute: number) => number | null;
  over?: boolean;
  listed?: boolean;
}

export declare const OPEN: number;
export declare const FIRST_15: number;
export declare const FIRST_HOUR: number;
export declare const POSITION_INR: number;
export declare function pivotLevels(prev: { high: number; low: number; close: number }): PivotLevels;
export declare function sessionBars(candles: readonly ScanCandle[], day: string, nowSec?: number): SessionBar[];
export declare function strong(checks: Record<string, ScanCheck> | null): boolean;
export declare function equityIntradayCharges(
  fills: ReadonlyArray<{ side: "BUY" | "SELL"; price: number; qty: number }>,
): number;
export declare function money(side: "BUY" | "SELL", entry: number, exits: ReadonlyArray<readonly [price: number, share: number]>, capital?: number): ScanMoney;
export declare function scanBreakout(
  o: StockDay & {
    level?: "r1" | "r2";
    require?: boolean;
    sectorAt?: (minute: number) => { name: string; own: number; nifty: number } | null;
  },
): Omit<IntradayRow, "day"> | null;
export declare function scanFire(o: StockDay): Omit<IntradayRow, "day"> | null;
export declare function scanDay(o: {
  scanner: IntradayScanner;
  day: string;
  symbols: readonly string[];
  daily: ReadonlyMap<string, readonly ScanCandle[]>;
  intraday: ReadonlyMap<string, readonly ScanCandle[]>;
  previous?: ReadonlyMap<string, readonly ScanCandle[]>;
  sectors?: Readonly<Record<string, string>>;
  nowSec?: number;
  level?: "r1" | "r2";
  require?: boolean;
  listed?: boolean;
}): DayScan;
export declare function clock(minute: number): string;
