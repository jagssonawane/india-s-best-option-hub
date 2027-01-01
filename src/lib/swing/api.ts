/**
 * The swing engine (services/market-lab) as the proxy passes it on. Numbers arrive ready to show:
 * nothing here or in the pages recalculates them.
 */
import { whileTrading } from "@/lib/marketData/policy";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { proxyGet } from "@/lib/api/proxyClient";
import type { SmFlow } from "./flow";

export interface LabMeta {
  source: string;
  asOf: number | string | null;
  state: "live" | "delayed" | "eod";
  stale: boolean;
  reason: string | null;
}
export type Dir = "bull" | "bear";
type Pt = [number, number];

// ── Smart money ──
export interface Zone {
  dir: 1 | -1;
  lo: number;
  hi: number;
  time: number;
  dist_pct: number;
  tested?: boolean;
  status?: string;
  /** OB, BB, PB, FVG, IFVG, BPR, BAG or SD; missing for a larger timeframe's zones. */
  kind?: string;
  /** A tested zone: how deep price has been in it. */
  left?: number;
}
export interface Liquidity {
  pdh?: number | null;
  pdl?: number | null;
  pdc?: number | null;
  or_hi?: number | null;
  or_lo?: number | null;
  /** Named prices of a larger timeframe. */
  levels?: { label: string; price: number; time?: number }[];
  /** Yesterday's high or low, run and closed back today, and those price is still beyond. */
  swept?: string[];
  beyond?: string[];
}
export interface ShortRead {
  struct?: { type: string; dir: Dir; time: string } | null;
  ob?: Zone | null;
  fvg?: Zone | null;
  liq?: Liquidity;
  ev?: Pt[];
}
export interface SmStock {
  sym: string;
  name: string;
  sector: string;
  ltp: number;
  pct: number;
  from_open: number;
  /** Move since the open ÷ a normal day's range. */
  disp: number;
  path?: Pt[];
  bars?: number[][];
  liq?: string[];
  read?: ShortRead | null;
  trail?: number | null;
  rank: number;
  side: Dir;
  flow?: SmFlow | null;
  /** A currency pair belongs to two groups, its currencies. */
  groups?: string[];
  digits?: number;
}
export interface SmIndex {
  ltp: number;
  pct: number;
  from_open: number;
  path?: Pt[];
  bars?: number[][];
  read?: ShortRead | null;
  expiry?: string | null;
  delay: number;
  digits?: number;
}
export interface SmSector {
  name: string;
  pct: number;
  up: number;
  down: number;
  n: number;
}
export interface SmLive {
  meta: LabMeta;
  indices: Record<string, SmIndex>;
  stocks: SmStock[];
  sectors: SmSector[];
  bull: string[];
  bear: string[];
}

export interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}
export interface Read {
  price: number;
  structure: { last: { type: string; dir: Dir; level: number; time: string } | null; breaks_today: number };
  order_blocks: Zone[];
  fvgs: Zone[];
  supply_demand?: Zone[];
  /** The running move from its start; `pct` is where the price stands in it. */
  range?: { lo: number; hi: number; time: number; dir: 1 | -1; pct: number } | null;
  liquidity: Liquidity | null;
  vwap: number | null;
  /** Missing for an index: it has no volume. */
  buyers_pct?: number | null;
  events: { time: string; text: string }[];
  chart: {
    /** `from`: the swing it broke, when these candles are not the chart's own. */
    events?: { time: number; type: string; dir: Dir; level: number; from?: number }[];
    obs?: Zone[];
    fvgs?: Zone[];
    sds?: Zone[];
    /** Grabs and sweeps of liquidity, CISD and SMT. `minor`: only a swing was run. */
    runs?: { time: number; type: string; dir: Dir; level: number; from: number; minor: boolean }[];
    vwap?: { time: number; value: number }[];
  };
}
export type LabTf = "1m" | "5m" | "15m" | "60m" | "1d";
export interface LabChart {
  sym: string;
  tf: LabTf;
  ltp: number | null;
  prev: number | null;
  meta: LabMeta;
  candles: Candle[];
  read: Read | null;
  /** Stocks and indices: candlestick patterns, and support and resistance from daily candles, highest price first. */
  signs?: { patterns: Pattern[]; levels: PriceLevel[] };
}
export interface Pattern {
  time: number;
  name: string;
  side: 1 | -1;
}
export interface PriceLevel {
  lo: number;
  hi: number;
  /** 1 is a support, -1 a resistance. */
  side: 1 | -1;
  touches: number;
  /** The last turn there. */
  day: string;
  name: string | null;
  dist_pct: number;
}
export type BreakTf = "1d" | "1w" | "1M";
export interface NearBreak {
  sym: string;
  sector: string;
  close: number;
  turnover_cr: number;
  /** Newest candlestick pattern of the last 3 sessions. */
  pattern: { name: string; side: 1 | -1 } | null;
  /** Under its resistance, above it in a candle that is not finished, or through it in one of the last 3. */
  state: "near" | "above" | "broke";
  top: number;
  dist_pct: number;
  age: number;
  ago: number | null;
  atr: number;
  vol: number | null;
}
export interface Signs {
  time: number;
  day: string;
  checked: number;
  look: Record<BreakTf, number>;
  tf: Record<BreakTf, NearBreak[]>;
  momentum: { ranked: string; cash: boolean; stocks: { sym: string; rise: number; since: number | null; new: boolean }[]; sell: string[] } | null;
  mkt_up: boolean;
  meta: LabMeta;
}
export type ShapeKind = "line" | "cup" | "head" | "double" | "candle";
export interface Shape {
  sym: string;
  sector: string;
  close: number;
  kind: ShapeKind;
  name: string;
  /** 1 points up, -1 down. */
  side: 1 | -1;
  /** Through its line in one of the last 3 candles, through it in a candle that is not finished, within one normal range of it, or further away. */
  state: "broke" | "above" | "near" | "forming";
  ago: number | null;
  /** Close of the candle that broke the line, its last day and the trading days since; null until it broke. */
  signal?: number | null;
  signal_day?: string | null;
  signal_days?: number | null;
  /** Price of the line now, or where it was broken. */
  line: number;
  dist_pct: number;
  atr: number;
  stop: number;
  /** None for a candlestick pattern. */
  target: number | null;
  touches: number;
  candles: number;
  vol: number | null;
  /** Its corners and both ends of its line: [time, price]. Of a candlestick pattern: its start and highest price, its end and lowest price. */
  points: [number, number][];
  edge: [number, number][];
}
export interface Shapes {
  /** Missing before the first evening scan. */
  day: string | null;
  checked?: number;
  tf?: Record<BreakTf, Shape[]>;
  /** Candlestick patterns of the last 3 finished candles. */
  candles?: Record<BreakTf, Shape[]>;
  meta: LabMeta;
}
export interface Quote {
  ltp: number | null;
  prev: number | null;
  time: number;
}

// ── Swing lab ──
export interface Trade {
  side: 1 | -1;
  t_in: number;
  p_in: number;
  stop: number;
  target: number | null;
  t_out?: number;
  p_out?: number;
  R?: number;
  pct?: number;
  /** Forex only: dollars won or lost on one lot. */
  usd?: number;
  /** Forex only: pips won or lost. */
  pips?: number;
  days?: number;
  reason?: string;
  status: "SIGNAL" | "OPEN" | "CLOSED";
  sym?: string;
  rs63?: number;
}
export interface SetupState {
  state: "FORMING" | "SIGNAL" | "OPEN" | "NONE";
  from_high: number | null;
  trend: boolean;
  tight: boolean;
  near_high: boolean;
  mkt_up: boolean;
  trigger?: number;
  stop?: number;
  target?: number;
  dist_pct?: number;
  p_in?: number;
}
export interface TradesAnswer {
  sym?: string;
  tf?: string;
  trades: Trade[];
  note?: string;
  swing?: boolean;
  candidate?: boolean;
  strat?: string;
  exit?: string;
  exit_name?: string;
  cost_pct?: number;
  days_held?: number[];
  state?: SetupState | null;
  summary?: { n: number; win: number | null; avgR: number | null; totR: number; pct?: number };
}
export interface Metrics {
  "CAGR%": number;
  "maxDD%": number;
  Sharpe: number;
  "years%": Record<string, number | null>;
}
export interface LabStrategy {
  exit: string;
  exit_name: string;
  n: number;
  win: number;
  net: number;
  excess: number;
  days: number;
  OOS_exc: number;
  years: Record<string, number>;
}
export interface Forming extends SetupState {
  sym: string;
  close: number;
  rs63: number;
  risk_pct: number;
  /** Live price, and when it was first seen above the trigger today. Only in market hours. */
  now?: number;
  crossed?: number;
  trigger: number;
  stop: number;
  target: number;
  dist_pct: number;
}
export interface SwingLab {
  built: string;
  cost_pct: number;
  stocks: number;
  trades: number;
  strategies: Record<string, LabStrategy>;
  removed: string[];
  profile: Record<string, { k: string; n: number; avg: number; win: number }[]>;
  best_stocks: { sym: string; n: number; avg: number; tot: number; win: number; sector: string }[];
  candidate: {
    strat: string;
    label: string;
    rules: string[];
    metrics: Metrics;
    nifty: Metrics;
    ew: Metrics;
    curve: [string, number][];
    curve_ew: [string, number][];
    curve_nifty: [string, number][];
    regime: [string, boolean][];
    skipped: { n: number; avg: number | null };
    trades: number;
    win: number | null;
  };
  robust: [string, string][];
  live: {
    time: number;
    /** The candles' day and how many stocks have it. A separately started Market Lab does not say. */
    day?: string;
    checked?: number;
    of?: number;
    /** Last comparison with live prices. */
    live_at?: number;
    nifty: number;
    nifty_200: number;
    mkt_up: boolean;
    signals: (Trade & { sym: string; now?: number })[];
    open: (Trade & { sym: string; now?: number })[];
    forming: Forming[];
    recent?: (Trade & { sym: string })[];
  } | null;
  list: string[];
  exits: Record<string, string>;
  meta: LabMeta;
}

// ── Sector map ──
export type MapRange = "today" | "w1" | "m1" | "m3";
export interface NewsItem {
  time: string;
  title: string;
  source: string;
  link: string;
  tag: string;
  sector?: string;
  since?: number | null;
}
export interface PinChart {
  dates: string[];
  a: (number | null)[];
  b?: (number | null)[];
  pins?: Record<string, { tag: string; title: string; source: string; link: string }[]>;
}
export interface HorizonSector {
  name: string;
  index: string;
  group: string;
  v: number | null;
  size: number;
  n: number;
  rank: number | null;
  rank_open: number | null;
  trail: number | null;
  path: [number, number | null][];
}
export interface HorizonData {
  range: MapRange;
  nifty: { v: number | null; last: number | null };
  sectors: HorizonSector[];
  groups: string[];
  climb: { name: string; from: number; to: number }[];
  themes: { name: string; parent: string | null; n: number; beat: number; pct: number }[];
  news: NewsItem[];
  chart: PinChart | null;
  snaps: { m: number; nifty: number | null }[];
}
export interface StockRow {
  sym: string;
  name: string;
  group: string;
  basic: string | null;
  ltp: number | null;
  pct: number | null;
  mcap: number | null;
  w1: number | null;
  m1: number | null;
  m3: number | null;
  above50: boolean | null;
  near_high: boolean;
  vol_ratio: number | null;
  high52: number | null;
}
export interface SectorData {
  name: string;
  index: string;
  ix: { last: number | null; pct: number | null; w1: number | null; m1: number | null; m3: number | null; pe: number | null; live: boolean };
  nifty: { pct: number | null; w1: number | null; m1: number | null; m3: number | null; pe: number | null };
  rank: number | null;
  rank_open: number | null;
  n: number;
  middle: number | null;
  groups: { name: string; n: number; mid: number | null; above50: number; stocks: StockRow[] }[];
  others: { sym: string; sector: string; ltp: number | null; pct: number | null }[];
  rank_hist: { date: string; rank: number }[];
  inside: { above50: number; above50_wk: number; rose_week: number; near_high: number; busy: number; n: number };
  movers: StockRow[];
  laggards: StockRow[];
  news: NewsItem[];
  chart: PinChart | null;
}
export interface StockData {
  sym: string;
  row: StockRow;
  cls: { sector?: string; basic?: string; pe?: number; mcap?: number; name?: string };
  sector: { name: string; index: string } | null;
  peers: StockRow[];
  against: { label: string; stock: number | null; sector: number | null; gap: number | null }[];
  rank: { pos: number | null; of: number } | null;
  lines: {
    stock: (number | null)[];
    sector?: (number | null)[];
    nifty?: (number | null)[];
    m3: { stock: number | null; sector: number | null; nifty: number | null };
  } | null;
  news: NewsItem[];
  volume: { ratio: number | null };
  delivery: number | null;
  chart: PinChart | null;
}
export interface Tick {
  stocks: Record<string, { ltp: number | null; pct: number | null; live: boolean }>;
  sectors: Record<string, { v: number | null; last: number | null }>;
  nifty: { v: number | null; last: number | null };
  meta: LabMeta;
}
export type SearchHit = { type: "sector"; name: string } | { type: "stock"; sym: string; name: string | null; pct: number | null };

// ── Research note ──
export interface Research {
  sym: string;
  name: string;
  built: number;
  macro?: string;
  sector?: string;
  industry?: string;
  basic?: string;
  index?: string;
  what: string;
  summary: string[];
  wiki?: { text: string; url: string } | null;
  mcap_cr: number | null;
  pe: number | null;
  sector_pe: number | null;
  delivery: number | null;
  high52: number | null;
  low52: number | null;
  ltp: number | null;
  results: { label: string; income: number | null; profit: number | null }[];
  ttm: Partial<Record<"income" | "profit" | "margin" | "g_inc" | "g_pat" | "norm" | "profit_q" | "n_q", number | null>>;
  balance: { de: number | null; as_of?: string | null };
  financial: boolean;
  peers: { sym: string; name: string; mcap_cr: number | null; pe: number | null }[];
  sector_strength: { sector?: string; sector_3m?: number | null; nifty_3m?: number | null };
  economy: { factor: string; name: string; effect: number; why: string; reading?: { chg3m: number } | null; push: number | null }[];
  tech: { rs63?: number | null; ret1y?: number | null };
  scores: Record<string, number | null>;
  weights: Record<string, number>;
  total: number | null;
  grade: string | null;
  swot: Partial<Record<"Strengths" | "Weaknesses" | "Opportunities" | "Threats", string[]>>;
  sources: string[];
}

export const ENGINE_OFF = "swing-engine-off";

export async function labGet<T>(route: string, params?: Record<string, string | undefined>, signal?: AbortSignal): Promise<T> {
  const { data, meta } = await proxyGet<T>(`/api/swing/${route}`, params, { signal, timeoutMs: 65_000 });
  if (data === null) throw new Error(meta.reason ?? "no answer");
  return data;
}

const WAIT_READY_MS = 15_000;
/** Polls in the session only; outside it just until the engine, when it has just started, has a complete answer. */
export const labInterval = <T,>(every: number, ready?: (d: T) => boolean) => (q: { state: { data?: T } }) =>
  whileTrading(every)() || (ready && !(q.state.data && ready(q.state.data)) ? WAIT_READY_MS : false);

/** One engine route. While a refresh runs, or a refresh of the same question fails, the last answer stays. */
export function useLab<T>(route: string, params?: Record<string, string | undefined>, opts: { every?: number; ready?: (d: T) => boolean; enabled?: boolean; keep?: boolean } = {}) {
  return useQuery({
    queryKey: ["swing", route, params ?? {}],
    queryFn: ({ signal }) => labGet<T>(route, params, signal),
    refetchInterval: opts.every ? labInterval(opts.every, opts.ready) : false,
    enabled: opts.enabled,
    placeholderData: opts.keep ? keepPreviousData : undefined,
    retry: false,
  });
}
