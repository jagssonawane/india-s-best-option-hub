/**
 * Client for the proxy's background engine (/api/x/engine/*, server/engine in the Node proxy).
 *
 * The engine keeps alert rules and paper stops/targets working with no tab open: the browser syncs
 * its rules (and the webhook it already has) and its open paper book; the proxy evaluates them every
 * 30 s in session, notifies Telegram / the webhook and keeps a trigger log the browser reads back.
 *
 * The Telegram bot token goes to the proxy once (saveTelegram) and is never stored in this browser,
 * never exported, and never comes back: status() reports only "connected to chat …1234".
 *
 * Availability is explicit: "no-proxy" (no local proxy answering), "not-ported" (the desktop app's
 * native proxy answers 501 ENGINE_NOT_PORTED), "off" (ENGINE=off on the proxy), "forbidden" (not a
 * trusted client) or "ready".
 */
import type { PickedOption } from "../../../server/engine/shared/alertView.mjs";
import { useSyncExternalStore } from "react";
import * as proxyClient from "@/lib/api/proxyClient";
import type { IntradayRow } from "../../../server/engine/shared/intradayScan.mjs";
import type { ColumnarCandlesDTO } from "@/lib/types/market";
import type { AlertRule, ChannelSettings } from "./types";

export type EngineAvailability = "unknown" | "ready" | "no-proxy" | "not-ported" | "off" | "forbidden" | "error";

export type ScanMessage = "list" | "signals" | "outcomes" | "update" | "warnings" | "summary";
export type NotifyType = "alerts" | "paper" | `${"r1r3" | "fire"}_${ScanMessage}` | "health" | "options" | "evening" | "ict_fx" | "ict_swing" | "playbook" | "fvg" | "portfolio";

/** An alert on a stock of the portfolio (server/engine/stockAlerts.mjs). `value` is a price, a percentage or, for a date, yyyy-mm-dd. */
export interface StockAlert {
  id: string;
  symbol: string;
  kind: "above" | "below" | "move" | "date";
  value: number | string;
  enabled: boolean;
  note: string;
}

export interface HubSettings {
  types: Record<NotifyType, { telegram: boolean; webhook: boolean; /** A bot id; absent or "" is every bot. */ bot?: string }>;
  /** When each scanner starts (IST, "09:30") and how often its update comes (minutes). */
  scans: Record<"r1r3" | "fire", { startAt: string; every: number }>;
  strikes: boolean;
  /** Chart pictures with signals and follow-ups. Absent on older proxies. */
  pictures?: boolean;
  rotation: boolean;
  backtests: boolean;
  eveningAt: string;
}
/** Any part of the settings; `chats` switches the saved Telegram chats, in their order. */
export type HubPatch = Partial<Omit<HubSettings, "types" | "scans">> & {
  scans?: Partial<Record<"r1r3" | "fire", { startAt?: string; every?: number }>>;
  types?: Partial<Record<NotifyType, { telegram?: boolean; webhook?: boolean; bot?: string }>>;
  chats?: boolean[];
};

/** The daily record in ClickHouse. `configured: false` when the proxy has no database. */
export type ScanRecordStatus = { configured: false } | { configured: true; lastSavedAt: number | null; error: string | null; waiting: number };

/** The candle store in ClickHouse: what it holds and how its daily job went. */
export type CandleStatus =
  | { configured: false }
  | {
      configured: true;
      running: boolean;
      done: number;
      total: number;
      lastRunAt: number | null;
      lastLiveAt: number | null;
      /** A broker id, "yahoo" or "tradingview". */
      liveSource: string | null;
      zerodha: boolean;
      /** Days of single stocks no source could complete. */
      open: number;
      coverage: { symbols: number; days: number; from: string; to: string } | null;
      error: string | null;
      note: string | null;
    };

/** One stock on one recorded day: its last state, and its first signal as the screener saw it live. */
export interface ScanRecord {
  row: IntradayRow;
  first: IntradayRow | null;
  seenAt: number | null;
}
export interface ScanRecords {
  days: Array<{ day: string; complete: boolean }>;
  rows: ScanRecord[];
}

export interface TelegramChat {
  label: string;
  kind: "private" | "group";
  on: boolean;
}
export interface TelegramBot {
  id: string;
  name: string;
  /** Telegram's own number of the bot (public, unlike its token). */
  botId: string;
  chats: TelegramChat[];
}

export interface EngineStatus {
  available: boolean;
  enabled: boolean;
  running: boolean;
  intervalSec: number;
  window: { open: boolean; reason: string; istDate: string };
  lastEvalAt: number | null;
  lastFireAt: number | null;
  lastError: string | null;
  alerts: { syncedAt: number | null; rules: number; evaluated: number; browserOnly: number; browserOpen: boolean };
  paper: { syncedAt: number | null; positions: number; orders: number; pendingFills: number; browserOpen: boolean };
  /** Absent on proxies older than the intraday scanners. */
  scanners?: { r1r3: boolean; fire: boolean; level: "r1" | "r2"; require: boolean; symbols: number; lastScanAt: number | null; lastError: string | null; record?: ScanRecordStatus };
  /** Absent on proxies older than the candle store. */
  candles?: CandleStatus;
  /** Absent on proxies older than the notification hub. */
  hub?: HubSettings & { optionNote: string | null; pictureError?: string | null; eveningSentOn: string | null; eveningError: string | null; backtestsWaiting: number };
  /** The last look for smart-money buy setups; null before the first. */
  ict?: Record<"fx" | "swing", { at: number; checked?: number; setups?: number; error: string | null } | null>;
  /** The last look for trade ideas of the forex playbook. */
  playbook?: { at: number | null; checked: number; error: string | null };
  /** Absent on proxies older than the portfolio. `hits`: alert id → the day it came. */
  stocks?: { alerts: StockAlert[]; hits: Record<string, string>; checkedAt: number | null; error: string | null };
  telegram: { configured: boolean; chat?: string; chats?: TelegramChat[]; bots?: TelegramBot[] };
  webhook: { configured: boolean; enabled: boolean; host: string | null };
}

export type EngineDelivery = "sent" | "failed" | "off" | "browser" | "pending" | "duplicate" | "rule-cooldown" | "rate-limited";

export interface EngineLogEntry {
  seq: number;
  id: string;
  kind: "alert" | "paper" | "test" | "scan" | "publish";
  ruleId: string;
  type?: string;
  symbol: string;
  ts: number;
  title: string;
  message: string;
  tone: "bullish" | "bearish" | "warning" | "info";
  /** The option contracts an NK F&O Screener alert picked for its stocks. */
  options?: PickedOption[];
  delivery: Partial<Record<"telegram" | "webhook", EngineDelivery>>;
  browserOpen?: boolean;
  error?: string;
}

/** A paper fill the engine recorded while the Paper page was closed. */
export interface ServerFill {
  id: string;
  kind: "sl" | "trail" | "breakeven" | "target" | "time" | "limit";
  /** Entry orders: which stop type filled (absent for plain limits). */
  orderType?: "SL" | "SL-M";
  origin: "server";
  orderId?: string;
  key: string;
  symbol: string;
  expiry: string;
  strike: number;
  type: "CE" | "PE";
  side: "BUY" | "SELL";
  lots: number;
  lotSize: number;
  price: number;
  mark: number;
  quoteSource: string;
  ts: number;
  trigger: number;
}

export interface EngineSyncResult {
  accepted: number;
  evaluated: number;
  browserOnly: string[];
  rejected: Array<{ id: string | null; reason: string }>;
  syncedAt: number;
}

export interface EngineState {
  availability: EngineAvailability;
  reason?: string;
  status: EngineStatus | null;
  lastSync?: EngineSyncResult;
  lastSyncError?: string;
  log: EngineLogEntry[];
}

const DEFAULT_BASE = "http://localhost:4002";

function proxyBase(): string {
  try {
    return proxyClient.PROXY_BASE || DEFAULT_BASE;
  } catch {
    return DEFAULT_BASE;
  }
}

function credHeaders(): Record<string, string> {
  try {
    return proxyClient.dhanHeaders();
  } catch {
    return {};
  }
}

function sampleMode(): boolean {
  try {
    return proxyClient.SAMPLE_DATA_MODE === true;
  } catch {
    return false;
  }
}

/** False while the app's proxy gate is backing off after failures (saves pointless requests). */
export function proxyWorthTrying(): boolean {
  try {
    return proxyClient.shouldTryProxy();
  } catch {
    return true;
  }
}

// ── Store ──

let state: EngineState = { availability: "unknown", status: null, log: [] };
const listeners = new Set<() => void>();

function setState(patch: Partial<EngineState>): void {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export const engineStore = {
  getState: (): EngineState => state,
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  resetForTests(): void {
    state = { availability: "unknown", status: null, log: [] };
    for (const l of listeners) l();
  },
};

export function useEngineState(): EngineState {
  return useSyncExternalStore(engineStore.subscribe, engineStore.getState, engineStore.getState);
}

// ── Transport ──

/** How an engine answer maps to availability (pure, for tests). */
export function classifyEngineResponse(httpStatus: number | null, body: unknown): { availability: EngineAvailability; reason?: string } {
  const b = (body && typeof body === "object" ? body : {}) as { code?: string; meta?: { reason?: string } };
  const reason = typeof b.meta?.reason === "string" ? b.meta.reason : undefined;
  if (httpStatus === null) return { availability: "no-proxy", reason: "The local proxy is not running." };
  if (httpStatus === 501 || b.code === "ENGINE_NOT_PORTED") return { availability: "not-ported", reason };
  if (httpStatus === 503 && b.code === "ENGINE_OFF") return { availability: "off", reason };
  if (httpStatus === 403) return { availability: "forbidden", reason };
  if (httpStatus === 404) return { availability: "not-ported", reason: "This proxy has no background engine (older version)." };
  if (httpStatus >= 200 && httpStatus < 300) return { availability: "ready" };
  if (httpStatus === 400) return { availability: "ready", reason };
  return { availability: "error", reason: reason ?? `Proxy answered HTTP ${httpStatus}` };
}

interface EngineCall<T> {
  ok: boolean;
  data: T | null;
  availability: EngineAvailability;
  reason?: string;
}

async function call<T>(route: string, init?: { method?: "GET" | "POST"; body?: unknown; keepalive?: boolean }): Promise<EngineCall<T>> {
  if (sampleMode()) return { ok: false, data: null, availability: "no-proxy", reason: "Sample data mode: the proxy is not used." };
  const method = init?.method ?? "GET";
  let res: Response;
  try {
    res = await fetch(`${proxyBase()}/api/x/engine/${route}`, {
      method,
      headers: method === "POST" ? { "Content-Type": "application/json", ...credHeaders() } : undefined,
      body: method === "POST" ? JSON.stringify(init?.body ?? {}) : undefined,
      keepalive: init?.keepalive,
    });
  } catch {
    const c = classifyEngineResponse(null, null);
    setState({ availability: c.availability, reason: c.reason });
    return { ok: false, data: null, ...c };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const c = classifyEngineResponse(res.status, body);
  setState({ availability: c.availability, reason: c.availability === "ready" ? undefined : c.reason });
  const data = res.ok ? ((body as { data?: T } | null)?.data ?? null) : null;
  return { ok: res.ok, data, availability: c.availability, reason: c.reason };
}

// ── Actions ──

export async function refreshEngineStatus(): Promise<EngineStatus | null> {
  const r = await call<EngineStatus>("status");
  if (r.ok && r.data) setState({ status: r.data });
  else if (r.availability !== "ready") setState({ status: null });
  return r.data;
}

export interface ScannerAlertSettings {
  r1r3: boolean;
  fire: boolean;
  level: "r1" | "r2";
  require: boolean;
  symbols: readonly string[];
  sectors: Readonly<Record<string, string>>;
}

/** Choose which intraday stock scanners the engine runs and reports. */
export async function saveScannerAlerts(body: ScannerAlertSettings): Promise<{ ok: boolean; error?: string }> {
  const r = await call<EngineStatus>("scanners", { method: "POST", body });
  if (r.ok && r.data) setState({ status: r.data });
  return r.ok ? { ok: true } : { ok: false, error: r.reason ?? "The proxy did not accept the scanner settings." };
}

/** Recorded scans of the NK F&O Screener. Throws a readable reason. */
export async function fetchScanRecords(q: { scanner: string; level: string; require: boolean; from: string; to: string }): Promise<ScanRecords> {
  const r = await call<ScanRecords & { error: string | null }>(`records?${new URLSearchParams({ ...q, require: String(q.require) })}`);
  if (!r.ok || !r.data) throw new Error(r.reason ?? "The proxy did not send the saved days.");
  if (r.data.error) throw new Error(r.data.error);
  return r.data;
}

/** Stored candles by symbol; one without any is absent. Null when the proxy or its database has none to give. */
export async function fetchStoredCandles(q: { symbols: readonly string[]; interval: string; from: string; to: string }, signal?: AbortSignal): Promise<Record<string, ColumnarCandlesDTO> | null> {
  if (sampleMode()) return null;
  try {
    const res = await fetch(`${proxyBase()}/api/x/engine/candles?${new URLSearchParams({ ...q, symbols: q.symbols.join() })}`, { signal });
    return res.ok ? ((await res.json()) as { data: { series: Record<string, ColumnarCandlesDTO> } }).data.series : null;
  } catch (e) {
    if (signal?.aborted) throw e;
    return null;
  }
}

/** Change part of the notification hub. */
export async function saveHub(patch: HubPatch): Promise<{ ok: boolean; error?: string }> {
  const r = await call<EngineStatus>("hub", { method: "POST", body: patch });
  if (r.ok && r.data) setState({ status: r.data });
  return r.ok ? { ok: true } : { ok: false, error: r.reason ?? "The proxy did not accept the setting." };
}

/** Replaces the alerts on portfolio stocks. */
export async function saveStockAlerts(alerts: StockAlert[]): Promise<{ ok: boolean; error?: string }> {
  const r = await call<EngineStatus>("stock-alerts", { method: "POST", body: { alerts } });
  if (r.ok && r.data) setState({ status: r.data });
  return r.ok ? { ok: true } : { ok: false, error: r.reason ?? "The proxy did not accept the alerts." };
}

/** Tell the engine a backtest finished, for its evening message. Quiet when there is no engine. */
export function reportBacktest(title: string, o: { trades: number; winRate: number | null; result: string }): void {
  if (!proxyWorthTrying()) return;
  const win = o.winRate !== null && Number.isFinite(o.winRate) ? `, ${Math.round(o.winRate)}% won` : "";
  void call("backtests", { method: "POST", body: { title, summary: `${o.trades} trade${o.trades === 1 ? "" : "s"}${win}, ${o.result}` } });
}

/** The rule fields the engine reads (notes stay in the browser). */
export function toServerRules(rules: AlertRule[]): Array<Record<string, unknown>> {
  return rules.map((r) => {
    const out: Record<string, unknown> = { ...r };
    delete out.note;
    return out;
  });
}

/** Push the rule set (and the webhook the user set here) to the engine. */
export async function syncAlertRules(rules: AlertRule[], settings: Pick<ChannelSettings, "webhook" | "webhookUrl">): Promise<EngineSyncResult | null> {
  const r = await call<EngineSyncResult>("alerts", {
    method: "POST",
    body: { rules: toServerRules(rules), channels: { webhook: !!settings.webhook, webhookUrl: settings.webhookUrl ?? "" } },
  });
  if (r.ok && r.data) setState({ lastSync: r.data, lastSyncError: undefined });
  else if (r.availability === "ready") setState({ lastSyncError: r.reason ?? "The proxy refused the rules." });
  return r.data;
}

/** Read the trigger log (newest last). With `since`, only newer entries are appended. */
export async function fetchEngineLog(since = 0, limit = 200): Promise<EngineLogEntry[]> {
  const r = await call<{ entries: EngineLogEntry[]; next: number | null }>(`log?since=${encodeURIComponent(String(since))}&limit=${limit}${since > 0 ? "" : "&newest=1"}`);
  if (!r.ok || !r.data) return [];
  const entries = r.data.entries;
  const merged = since > 0 ? [...state.log, ...entries] : entries;
  setState({ log: merged.slice(-200) });
  return entries;
}

/** The last messages the engine wrote, newest first; only of these types when given. Throws a readable reason. */
export async function fetchSentAlerts({ types, limit, updates = false }: { types?: readonly string[]; limit: number; updates?: boolean }): Promise<EngineLogEntry[]> {
  const r = await call<{ entries: EngineLogEntry[] }>(`log?${new URLSearchParams({ newest: "1", limit: String(limit), updates: updates ? "1" : "0", ...(types ? { types: types.join() } : {}) })}`);
  if (!r.ok || !r.data) throw new Error(r.reason ?? "The proxy did not send the alerts.");
  return r.data.entries.reverse();
}

/** A paper trade the engine made for a signal of the NK F&O Screener (server/engine/optionTrades.mjs). */
interface OptionTradeBase {
  id: string;
  /** IST day of the signal. */
  day: string;
  scanner: "r1r3" | "fire";
  symbol: string;
  type: "CE" | "PE";
  ts: number;
  /** Minutes since IST midnight. */
  signalAt: number;
  signalPrice: number;
  note: string;
}
export type OptionTrade = OptionTradeBase &
  (
    | { status: "skipped" }
    | {
        /** `lost`: no live price at its end, so no result. */
        status: "open" | "closed" | "lost";
        expiry: string;
        strike: number;
        lot: number;
        spot: number;
        entry: number;
        stop: number;
        last: number;
        lastAt: number;
        exit: number | null;
        endedAt: number | null;
        /** "screener" and "time": trades of 30 December 2026 and before, which ended with the day. */
        reason: "stop" | "trail" | "level" | "expiry" | "screener" | "time" | null;
        /** Low (call) or high (put) of the stock's first 15 minutes on the signal day. */
        level?: number;
        /** At the last look: the stock's price, and sessions until the expiry. */
        now?: { spot: number | null; left: number };
        /** What to watch while it is open, warnings first. */
        watch?: Array<["warning" | "info", string]>;
      }
  );
export interface OptionTrades {
  on: boolean;
  stopPct: number;
  error: string | null;
  rows: OptionTrade[];
}

/** The screener's paper trades in options, newest first. Throws a readable reason. */
export async function fetchOptionTrades(days: number): Promise<OptionTrades> {
  const r = await call<OptionTrades>(`option-trades?days=${days}`);
  if (!r.ok || !r.data) throw new Error(r.reason ?? "The proxy did not send the paper trades.");
  return r.data;
}
export async function setOptionTrades(on: boolean): Promise<void> {
  const r = await call<OptionTrades>("option-trades", { method: "POST", body: { on } });
  if (!r.ok) throw new Error(r.reason ?? "The proxy did not save the switch.");
}

/** Tell the background engine which live source to ask first; it also works with no page open. */
export async function saveLiveSource(live: string): Promise<boolean> {
  const r = await call<EngineStatus>("source", { method: "POST", body: { live } });
  if (r.ok && r.data) setState({ status: r.data });
  return r.ok;
}

export async function setEngineEnabled(enabled: boolean): Promise<EngineStatus | null> {
  const r = await call<EngineStatus>("enable", { method: "POST", body: { enabled } });
  if (r.ok && r.data) setState({ status: r.data });
  return r.data;
}

/** Save the Telegram bot on the proxy. The token is sent once and never kept in this browser. */
export async function saveTelegram(token: string, chatId: string): Promise<{ ok: boolean; error?: string }> {
  const r = await call<EngineStatus>("telegram", { method: "POST", body: { token: token.trim(), chatId: chatId.trim() } });
  if (r.ok && r.data) {
    setState({ status: r.data });
    return { ok: true };
  }
  return { ok: false, error: r.reason ?? "The proxy did not accept the Telegram settings." };
}

/** Add a bot (id "new") or change one; an empty token or chat list keeps the saved one. */
export async function saveBot(body: { id: string; name: string; token: string; chatId: string }): Promise<{ ok: boolean; error?: string }> {
  const r = await call<EngineStatus>("telegram", { method: "POST", body });
  if (r.ok && r.data) setState({ status: r.data });
  return r.ok ? { ok: true } : { ok: false, error: r.reason ?? "The proxy did not accept the bot." };
}

/** Remove one bot, or without an id all of them. */
export async function clearTelegram(id?: string): Promise<boolean> {
  const r = await call<EngineStatus>("telegram", { method: "POST", body: { clear: true, id } });
  if (r.ok && r.data) setState({ status: r.data });
  return r.ok;
}

export async function sendTelegramTest(bot?: string): Promise<{ ok: boolean; error?: string }> {
  const r = await call<{ ok: boolean; error?: string }>("telegram/test", { method: "POST", body: { bot } });
  if (r.ok && r.data) return r.data;
  return { ok: false, error: r.reason ?? "The proxy could not send the test message." };
}

/** Send a message now to one bot, or with "" to all of them. */
export async function publishTelegram(body: { bot: string; title: string; text: string }): Promise<{ ok: boolean; error?: string }> {
  const r = await call<{ ok: boolean; error?: string }>("telegram/publish", { method: "POST", body });
  if (r.ok && r.data) return r.data;
  return { ok: false, error: r.reason ?? "The proxy could not send the message." };
}

export interface PaperBookPayload {
  active: boolean;
  slippagePct: number;
  positions: unknown[];
  orders: unknown[];
  ackFillIds: string[];
}

/** Sync the open paper book; returns the fills the engine recorded while the page was closed. */
/** A trailing-stop ratchet the engine advanced while the page was closed. */
export interface ServerRatchet {
  key: string;
  netLots: number;
  avgPrice: number;
  peak?: number;
  trailStop?: number;
  trailKind?: "trail" | "breakeven";
}

export async function syncPaperBook(payload: PaperBookPayload, o: { keepalive?: boolean } = {}): Promise<{ ok: boolean; fills: ServerFill[]; ratchets: ServerRatchet[]; availability: EngineAvailability }> {
  const r = await call<{ pendingFills: ServerFill[]; ratchets?: ServerRatchet[] }>("paper", { method: "POST", body: payload, keepalive: o.keepalive });
  return {
    ok: r.ok,
    fills: r.ok && Array.isArray(r.data?.pendingFills) ? r.data.pendingFills : [],
    ratchets: r.ok && Array.isArray(r.data?.ratchets) ? r.data.ratchets : [],
    availability: r.availability,
  };
}

/** One plain sentence for an unavailable engine. */
export function engineUnavailableText(a: EngineAvailability): string | null {
  switch (a) {
    case "no-proxy":
      return "Background alerts need the local proxy. Run the Option Hub proxy on this computer (see Setup), or use the desktop app.";
    case "not-ported":
      return "Background alerts need the desktop/Node proxy. The desktop app's built-in proxy does not run them yet, so alerts and paper stops only work while the app is open.";
    case "off":
      return "The background engine is turned off in this proxy's settings.";
    case "forbidden":
      return "The proxy only lets this computer (or networks it trusts) use the background engine.";
    case "error":
      return "The background engine did not answer correctly. Check the proxy's console.";
    default:
      return null;
  }
}

export type AlertTradeKind = "ict_fx" | "playbook" | "ict_swing" | "r1r3" | "fire";
/** One trade an alert told about (server/engine/performance.mjs). */
export interface AlertTrade {
  id: string;
  kind: AlertTradeKind;
  symbol: string;
  strat: string | null;
  side: 1 | -1;
  /** When it was sent, ms. */
  ts: number;
  entry: number;
  stop: number | null;
  target: number;
  digits: number;
  /** The first price after the message, when it is known to differ from the entry. */
  fill: number | null;
  status: "active" | "waiting" | "target" | "stop" | "closed" | "missed" | "cancelled" | "unknown";
  r: number | null;
  exit: number | null;
  /** Start of the candle it ended in, seconds. */
  endedAt: number | null;
  note: string;
}

/** Every trade alert of the last `days`, newest first, and how it ended. Throws a readable reason. */
export async function fetchAlertPerformance(days: number): Promise<{ rows: AlertTrade[]; at: number | null; error: string | null }> {
  const r = await call<{ rows: AlertTrade[]; at: number | null; error: string | null }>(`performance?days=${days}`);
  if (!r.ok || !r.data) throw new Error(r.reason ?? "The proxy did not send the results.");
  return r.data;
}
