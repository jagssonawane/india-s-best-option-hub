/** The desk service (services/desk) as the proxy passes it on: stock screen, AI scan and review, forex. */
import { useQuery } from "@tanstack/react-query";
import { PROXY_BASE, proxyGet } from "@/lib/api/proxyClient";
import type { Candle, LabChart, LabMeta, Read, Trade, SmLive, SmStock, Zone } from "@/lib/swing/api";

export interface Past {
  n: number;
  win: number;
  avg: number;
  worst: number;
  pf: number | null;
}
export interface Setup {
  strat: string;
  kind: "trend" | "mr" | "own";
  /** Sessions since it fired; 0 is the last close. */
  ago: number;
  entry: number;
  stop: number;
  /** Twice the risk above the entry. */
  target: number;
  risk_pct: number;
  past: Past | null;
}
export interface StockRow {
  sym: string;
  name: string;
  sector: string;
  close: number;
  chg: number | null;
  m1: number | null;
  m3: number | null;
  y1: number | null;
  rs63: number | null;
  from_high: number | null;
  above200: number | null;
  rsi: number | null;
  adx: number | null;
  atr_pct: number | null;
  vol_ratio: number | null;
  turnover_cr: number | null;
  mcap_cr: number | null;
  pe: number | null;
  spark: number[];
  signals: Setup[];
}
export interface ScreenStrategy {
  name: string;
  /** The user's own strategies have no record here. */
  kind: "trend" | "mr" | "own";
  exit: string | null;
  n: number;
  win: number | null;
  net: number | null;
  /** Average result above owning every stock; null when it has none. */
  edge: number | null;
  unseen: number | null;
  now: number;
}
type Fields = Record<string, { label: string; unit: string }>;
export interface Screen {
  day: string;
  rows: StockRow[];
  strategies: ScreenStrategy[];
  late: string[];
  lookback: number;
  nifty: { close: number; sma200: number; up: boolean };
  cost_pct: number;
  refreshing: { done: number; of: number } | null;
  meta: LabMeta;
}
export interface Company {
  roe: number | null;
  margin: number | null;
  de: number | null;
  sales_growth: number | null;
  profit_growth: number | null;
  fpe: number | null;
  pb: number | null;
  div_yield: number | null;
}
export interface Rule {
  field: string;
  op: ">=" | "<=";
  value: number;
}
export interface AiScanAnswer {
  plan: { strategies: string[]; match: "any" | "all"; rules: Rule[]; sort: string; descending: boolean; explanation: string; not_covered: string[] };
  syms: string[];
  of: number;
  steps: { rule: null | "strategies" | Rule; left: number }[];
  fields: Fields;
  notes: string[];
  day: string;
}
export interface AiReview {
  sym: string;
  verdict: "Worth a closer look" | "Wait" | "Avoid";
  summary: string;
  for_it: string[];
  against: string[];
  watch: string;
  dropped: number;
  time: number;
}

/** One share the reader owns, judged on its results, headlines and trend. */
export interface HoldingReview {
  sym: string;
  verdict: "Buy more" | "Keep" | "Sell";
  summary: string;
  results: string;
  news: string;
  for_it: string[];
  against: string[];
  watch: string;
  dropped: number;
  /** Newest first, in ₹ crore; growth in percent on the same quarter a year before. */
  quarters: { ends: string; sales?: number; profit?: number; sales_growth: number | null; profit_growth: number | null }[];
  headlines: { day: string; title: string; source: string; link: string }[];
  time: number;
}

/** EMA 40/75 cross on 15-minute candles, newest first. */
export interface Cross15Scan {
  rows: { sym: string; sector: string; side: 1 | -1; ago: number; at: number; entry: number; stop: number; target: number; risk_pct: number; price: number; move: number }[];
  checked: number;
  /** When the newest candle closed, in seconds. */
  asOf: number;
}

/** One story about the stock, from headlines that were really found. */
export interface NewsStory {
  heads: { time: string; title: string; source: string; link: string }[];
  effect: "Good" | "Bad" | "Unclear";
  weight: "High" | "Medium" | "Low";
  kind: string;
  why: string;
}
export interface NewsScan {
  /** null: never scanned, and nothing else is set. */
  time: number | null;
  sym: string;
  name: string;
  mood: "Good" | "Bad" | "Mixed" | "Quiet";
  summary: string;
  items: NewsStory[];
  read: number;
  /** From the last daily candle. */
  price: { day: string; close: number; chg: number | null; m1: number | null } | null;
}

export interface FxPast {
  n: number;
  win: number | null;
  avgR: number | null;
  totR: number;
  pf: number | null;
  /** Deepest fall of the running total, in R. */
  dd: number | null;
}
export interface FxSetup {
  strat: string;
  side: 1 | -1;
  ago: number;
  status: "SIGNAL" | "OPEN";
  p_in: number;
  stop: number;
  target: number;
  cost_r: number;
  past: FxPast;
}
export interface FxRow {
  sym: string;
  base: string;
  quote: string;
  group: string;
  digits: number;
  pip: number;
  /** Dollars of a pip on one lot. */
  pip_usd: number | null;
  price: number;
  d1: number | null;
  w1: number | null;
  m1: number | null;
  trend: 1 | 0 | -1;
  rsi: number;
  adx: number;
  range_pct: number | null;
  spread_pct: number;
  spark: number[];
  signals: FxSetup[];
}
export type FxTf = "15m" | "60m" | "4h";
/** A chart also has short candles; the screener and the backtester do not, since those are copied for the open pair only. */
export type FxChartTf = "1m" | "5m" | FxTf;
export interface FxScreen {
  tf: FxTf;
  rows: FxRow[];
  strategies: string[];
  strength: Record<"d1" | "w1" | "m1", Record<string, number>>;
  rules: { hold: number; target_r: number; recent: number; min_trades: number };
  pairs: { sym: string; base: string; quote: string; group: string }[];
  /** Pairs the broker does not offer. */
  absent: string[];
  meta: LabMeta;
}
export interface FxChart extends Omit<LabChart, "tf"> {
  tf: FxChartTf | "1d";
  digits: number;
  pip: number;
  pip_usd: number | null;
}
/** The newest price and the last two candles, from MetaTrader's memory. */
export interface FxLive {
  /** Why there is no answer, or null. */
  reason: string | null;
  /** When the price last changed, Unix seconds. */
  at: number | null;
  bid: number | null;
  ask: number | null;
  candles: Candle[];
}
export interface FxTrades {
  sym: string;
  strat: string;
  trades: Trade[];
  summary: FxPast;
  /** Closed trades on one lot. Null when none has closed. */
  cash: { net: number; pips: number; pf: number | null; dd: number } | null;
  from: number;
}
export interface FxBridge {
  open: boolean;
  installed: boolean;
  synced: number | null;
  server: string | null;
  pairs: number;
  of: number;
  running: boolean;
  /** Pairs copied in the running sync, and how many it will copy (0 until it knows). */
  done: number;
  total: number;
  problem: string | null;
}

/** The Smart money stage of the currency pairs: the newest forex day on 15-minute candles, volume in price changes. */
export interface FxStage extends Omit<SmLive, "stocks"> {
  /** 17:00 New York, Unix seconds. */
  begin: number;
  /** Minutes from there to the newest candle's end. */
  minute: number;
  /** Pairs without a candle on that day. */
  late: string[];
  stocks: (SmStock & { more: Record<"rsi" | "vol" | "pos20" | "spread_pips", number | null> })[];
}

export type FxPeriod = "m15" | "h1" | "h4" | "d1" | "w1" | "m1";
export interface FxMove {
  chg: number;
  /** The move in standard deviations of this pair's own moves of the same length. */
  z: number | null;
  pips: number;
}
export interface FxMarketRow {
  sym: string;
  base: string;
  quote: string;
  group: string;
  digits: number;
  price: number;
  moves: Record<FxPeriod, FxMove | null>;
  rsi: number;
  /** Yearly volatility from 20 days, percent. */
  vol: number;
  /** 0 at the 20-day low, 100 at its high. */
  pos20: number | null;
  spread_pips: number;
}
export interface FxMarket {
  periods: { key: FxPeriod; label: string }[];
  strength: Record<FxPeriod, Record<string, number>>;
  meter: { ccy: string; score: number; turn: 1 | 0 | -1 }[];
  rows: FxMarketRow[];
  meta: LabMeta;
}
export interface RuleTrade {
  sym?: string;
  strat?: string;
  side: 1 | -1;
  status: "SIGNAL" | "OPEN" | "CLOSED";
  t_in: number;
  t_out?: number;
  p_in: number;
  stop: number;
  target: number;
  p_out?: number;
  R?: number;
  pips?: number;
  usd?: number;
}
export interface FxPair {
  sym: string;
  digits: number;
  from: number;
  /** Dollars, in the curve too, are for one lot. */
  strategies: { strat: string; summary: FxPast; usd: number; pips: number; curve: number[] }[];
  signals: RuleTrade[];
  rules: { target_r: number; hold: number };
}
interface Cash {
  n: number;
  usd: number;
  pips: number;
}
export interface RuleBacktest {
  /** Forex only: the same trades in dollars and pips for the chosen lots, spread paid. */
  cash: {
    net: number;
    pips: number;
    won: number;
    pf: number | null;
    best: number;
    worst: number;
    dd: number;
    curve: [number, number][];
    months: [string, number][];
    by: Record<string, Cash>;
    sides: Partial<Record<"1" | "-1", Cash>>;
  } | null;
  summary: FxPast;
  curve: [number, number][];
  months: [string, number][];
  years: [string, number][];
  sides: Record<"1" | "-1", FxPast>;
  by: (FxPast & { sym: string })[];
  tested: number;
  from: number | null;
  to: number | null;
  trades: RuleTrade[];
  cost_pct: number | null;
}
/** Every candle length the comparison tests; the other forex pages use fewer. */
export type FxLength = "1m" | "5m" | "15m" | "30m" | "60m" | "4h" | "1d";
export interface BenchRow {
  strat: string;
  n: number;
  won: number;
  lost: number;
  open: number;
  /** Dollars for the chosen lots, spread paid; so are `dd` (deepest fall of the running total) and `worst`. */
  usd: number;
  pips: number;
  avgR: number | null;
  pf: number | null;
  dd: number;
  worst: number | null;
}
export interface Bench {
  sym: string;
  tf: FxLength;
  rows: BenchRow[];
  from: number;
  to: number;
  /** Why the candles could not be renewed today. */
  problem: string | null;
}
export interface BenchChart {
  sym: string;
  tf: FxLength;
  view: FxLength;
  strat: string;
  digits: number;
  pip: number;
  from: number;
  to: number;
  row: BenchRow;
  trades: Trade[];
  /** [time, open, high, low, close] */
  candles: [number, number, number, number, number][];
}
export type RuleMarket = "fx" | "swing";
export interface Condition {
  left: string;
  op: string;
  right: string | number;
}
export interface StrategyDraft {
  id?: string;
  name: string;
  market: RuleMarket;
  conditions: Condition[];
  stop: { kind: "atr" | "low"; x: number };
}
export interface StrategyLogic {
  id: string | null;
  name: string;
  market: RuleMarket;
  logic: string;
  code: string | null;
  /** A setup of the ICT and SMC playbook: it brings its own candles, stop and exits. */
  playbook?: boolean;
  conditions?: Condition[];
  stop?: StrategyDraft["stop"];
}
export interface StrategyBook {
  strategies: StrategyLogic[];
  fields: Record<RuleMarket, { key: string; label: string; kind: "price" | "number" }[]>;
  ops: Record<string, string>;
  stop_bars: number[];
  notes: Record<RuleMarket, string>;
}
export interface IctAnswer {
  checked: number;
  /** Forex: only the starred pairs were looked at. */
  favourites?: boolean;
  setups: { sym: string; tf: string; at: number; concepts: string[]; entry: number; stop: number; target: number; digits: number }[];
}
/** What trades like a signal earned so far, and the dollars a new one may therefore risk. */
export interface FxStrength {
  word: "Strong" | "Medium" | "Weak";
  /** Direction of the 1-hour and 4-hour chart when the signal came. */
  h1: 1 | 0 | -1;
  h4: 1 | 0 | -1;
  /** Past signals like it. */
  n: number;
  /** Null when there are too few. */
  avgR: number | null;
}
/** A trade idea of the playbook on the last closed 5-minute candle. */
export interface PlayIdea {
  sym: string;
  strat: string;
  side: 1 | -1;
  status: "PENDING" | "OPEN";
  at: number;
  order: "limit" | "market";
  entry: number;
  stop: number;
  tp1: number;
  tp2: number;
  rr: number;
  pips: number;
  strength: FxStrength;
  /** Dollars of a pip on one lot. */
  pip_usd: number | null;
  /** When a waiting limit order is cancelled. */
  ends: number | null;
  why: string;
  /** Half is out already. */
  half: boolean;
  R: number | null;
  digits: number;
  past: (FxPast & { err: number | null }) | null;
  news?: { at: number; title: string } | null;
}
export interface Playbook {
  busy: boolean;
  done: number;
  of: number;
  problem: string | null;
  checked: number;
  last: number | null;
  ready: PlayIdea[];
  forming: { sym: string; strat: string; side: 1 | -1; at: number; ends: number; what: string }[];
  states: Record<string, "Uptrend" | "Downtrend" | "Range" | "No trade">;
}
export interface PlayTable {
  rows: { strat: string; logic: string; summary: FxPast; first: number; second: number; err: number | null }[];
  pairs: number;
  from: number;
}
/** The larger timeframe whose ICT levels are followed. */
export type HtfTf = "60m" | "4h" | "1d";
/** A signal of the ICT tracker: a trade the rules took, in at the next 5-minute candle. */
export interface HtfSignal extends Trade {
  sym: string;
  digits: number;
  concepts: string[];
  /** The New York time window it fell into, or null. */
  session: string | null;
  at: number;
  /** Half goes out here, the rest at `target`. */
  tp1: number;
  target: number;
  rr: number;
  pips: number;
  /** Both only while it can be traded or runs. */
  strength?: FxStrength;
  pip_usd?: number | null;
  half: boolean;
  R?: number;
  how?: "stop" | "target" | "time";
}
export interface HtfRow {
  sym: string;
  group: string;
  digits: number;
  price: number;
  bias: 1 | 0 | -1;
  event: { type: string; dir: "bull" | "bear"; time: number } | null;
  /** The nearest level in the trend's direction. */
  zone: (Zone & { kind: string; pips: number }) | null;
  /** A level was touched: until `ends` the smaller candle may confirm it. */
  wait: { kind: string; at: number; ends: number } | null;
  signal: HtfSignal | null;
}
export interface HtfBoard {
  tf: HtfTf;
  /** Minutes of the candle that confirms a touch. */
  confirm: number;
  busy: boolean;
  done: number;
  of: number;
  problem: string | null;
  last: number | null;
  from: number | null;
  rows: HtfRow[];
  signals: HtfSignal[];
  record: { name: string; summary: FxPast; first: number; second: number; err: number | null }[];
}
export interface KeyZone {
  lo: number;
  hi: number;
  /** 1 is a support, -1 a resistance. */
  side: 1 | -1;
  pips: number;
  from: string[];
  /** Fibonacci lines of the 1-hour swing on it, in percent. */
  fib: number[];
  /** In the trend's direction and inside the 61.8 to 79% pullback. */
  entry: boolean;
}
export interface KeyLevels {
  trend: 1 | 0 | -1;
  band: [number, number] | null;
  zones: KeyZone[];
  /** The running trade of the setup "Key Level Reversal". */
  trade: (Pick<HtfSignal, "side" | "status" | "t_in" | "p_in" | "stop" | "tp1" | "target" | "at"> & { why: string }) | null;
}
export interface HtfPlot {
  sym: string;
  tf: HtfTf;
  last: number;
  /** Direction of the 1-hour and 4-hour chart now. */
  h1: 1 | 0 | -1;
  h4: 1 | 0 | -1;
  /** Supports and resistances of the 1-hour and 4-hour chart, highest price first. */
  key?: KeyLevels;
  read: Pick<Read, "price" | "liquidity" | "chart"> & { bias: 1 | 0 | -1; range: { lo: number; hi: number; time?: number } | null };
  trades: HtfSignal[];
}
export type SectorReturns = Record<string, number | null>;
export interface SectorTable {
  day: string;
  periods: { key: string; label: string; yearly: boolean }[];
  groups: { level: "sector" | "industry"; name: string; parent: string; n: number; equal: SectorReturns; cap: SectorReturns; members: string[] }[];
  nifty: SectorReturns;
  all: { n: number; equal: SectorReturns; cap: SectorReturns };
  /** `name` is text, the rest are figures. */
  stocks: Record<string, { name: string; mcap_cr: number } & Record<string, number | null | string>>;
  absent: number;
  meta: LabMeta;
}

async function deskPost<T>(route: string, body: unknown): Promise<T> {
  const res = await fetch(`${PROXY_BASE}/api/desk/${route}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const answer = (await res.json().catch(() => null)) as { data: T | null; meta?: { reason?: string }; error?: string } | null;
  if (!answer?.data) throw new Error(answer?.meta?.reason ?? answer?.error ?? "The desk service did not answer");
  return answer.data;
}

/** Save or remove one of the user's own strategies; answers with the whole list. */
export const saveStrategy = (body: StrategyDraft | { remove: string }) => deskPost<StrategyBook>("strategies", body);
export const saveFavourites = (list: string[]) => deskPost<{ list: string[] }>("fx/favourites", { list });

export async function deskGet<T>(route: string, params?: Record<string, string | undefined>, signal?: AbortSignal): Promise<T> {
  const { data, meta } = await proxyGet<T>(`/api/desk/${route}`, params, { signal, timeoutMs: 105_000 });
  if (data === null) throw new Error(meta.reason ?? "no answer");
  return data;
}

export function useDesk<T>(route: string, params?: Record<string, string | undefined>, opts: { every?: number | ((d?: T) => number | false); enabled?: boolean; keep?: boolean } = {}) {
  const { every, enabled, keep } = opts;
  return useQuery({
    queryKey: ["desk", route, params ?? {}],
    queryFn: ({ signal }) => deskGet<T>(route, params, signal),
    refetchInterval: typeof every === "function" ? (q) => every(q.state.data) : every,
    enabled,
    // An AI answer costs a request: it is not asked for again by itself.
    ...(keep ? { staleTime: Infinity, gcTime: Infinity } : {}),
    retry: false,
  });
}
