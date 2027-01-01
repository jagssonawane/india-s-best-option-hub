/**
 * The proxy's background engine: alert rules and paper stops/targets that keep working with no
 * browser tab open.
 *
 *   browser ──POST /api/x/engine/alerts──►  rule set (validated, ≤ 200)       ┐
 *   browser ──POST /api/x/engine/paper───►  open paper book + acks           ├─ state.json (0600)
 *   every 30 s in session (IST, holidays) ─► chains from the proxy's caches   ┘
 *        evaluate rules ─► Telegram / webhook (rate-limited, deduped) ─► trigger log (ndjson, 30 d)
 *        check SL / target / limits (only while the Paper page is closed) ─► pending fills
 *   every closed 5-minute candle ─► today's 1-minute candles into the database (candleSync.mjs)
 *                                ─► NK F&O Screener (when switched on) ─► hub messages, daily record, paper trades in options
 *   twice a day ─► daily candles, splits and missing days into the database
 *   once in the evening ─► sector rotation and finished backtests
 *   browser ◄──GET /api/x/engine/log?since= ── what fired while it was closed
 *   browser ◄──POST /api/x/engine/paper (reply) ── pending fills, applied once by id
 *
 * The engine has no order path: it never calls a broker's order API. Paper fills are numbers the
 * browser books into its own paper ledger.
 */
import { evaluateServerRules } from "./evaluate.mjs";
import { describeFill, evaluatePaper, mergePaperSync, paperRatchets, validatePaperSync } from "./paper.mjs";
import { EngineInputError, chainSymbolsFor, validateRuleSet } from "./rules.mjs";
import { engineWindow } from "./schedule.mjs";
import { FIRST_15, FIRST_HOUR, clock, scanDay } from "./shared/intradayScan.mjs";
import { DEFAULT_SCANNERS, MAX_SCAN_SYMBOLS, validateScanners } from "./scanners.mjs";
import { mergeHub, validateHub } from "./hub.mjs";
import { SCAN_NAMES, byMove, listText, optionName, pickOption, playbookText, price, rotationText, scanNotes, signalText, summaryText, updateText } from "./scanReport.mjs";
import { adjustGaps, rotationChanges } from "./shared/rotation.mjs";
import { NSE_HOLIDAYS } from "./shared/holidays.mjs";
import { forexSession } from "./shared/forexHours.mjs";
import { INDEX_SYMBOLS } from "./candleStore.mjs";
import { istDateOf } from "./store.mjs";
import { createOptionTrades } from "./optionTrades.mjs";
import { createPerformance } from "./performance.mjs";
import { evaluateStockAlerts, validateStockAlerts } from "./stockAlerts.mjs";
import { chartOf, ideaChart, drawCharts as drawWithBrowser } from "./chartPicture.mjs";
import { telegramHtml, visible } from "./shared/alertView.mjs";
import { ALBUM_MAX, CAPTION_MAX, createNotifyGate, eventTime, maskChat, parseChats, sendTelegram, sendTelegramPhotos, sendWebhook, validateTelegram, validateWebhookUrl } from "./notify.mjs";

export const DEFAULT_INTERVAL_MS = 30_000;
/** The same list as LIVE_SOURCES in src/lib/preferences.ts. */
const LIVE_SOURCES = ["auto", "kitecli", "zerodha", "dhan"];
/** A browser that has not synced for this long is treated as closed. */
export const BROWSER_IDLE_MS = 90_000;

/** An event older than this was seen too late to act on: remembered, not sent. */
const RECENT_MIN = 20;
const STALE_MIN = 25; // Yahoo can run a quarter of an hour late
const MAX_OPTIONS = 15;
/** After the close, late candles may still complete the day. */
const CLOSE = 930;
const AFTER_CLOSE_MIN = 30;
const MAX_CHATS = 5;
const MAX_BOTS = 5;
const ICT_EVERY_MS = 5 * 60_000;
/** Older candles than this are history, not a setup: forex 1-hour candles, and daily ones over a long weekend. */
const ICT_MAX_AGE_SEC = { fx: 3 * 3600, swing: 4 * 86_400 };
const ICT_NAMES = { fx: "Forex", swing: "Swing stocks" };
/** An idea seen later than this has probably left without us. */
const PLAYBOOK_MAX_AGE_SEC = 15 * 60;
/** Setups of lab/playbook.py that are not in the playbook, without a proven profit: announced for starred pairs only. */
const OWN_SETUPS = new Set(["FVG Intraday", "Key Level Reversal", "Sweep MSS FVG", "Sweep OTE", "Sweep IFVG", "Sweep Breaker Block"]);
const PLAYBOOK_PROBLEMS = {
  "mt5-closed": "MetaTrader 5 is closed, so there are no new forex candles",
  "mt5-not-set-up": "the MetaTrader reader is not installed",
  "mt5-no-answer": "MetaTrader did not answer for some pairs",
};
const FILL_RETRY_MS = 15 * 60_000;
const EVENING_TRIES = 5;
const EVENING_RETRY_MS = 15 * 60_000;

const istMinute = (ms) => Math.floor((ms + 330 * 60_000) / 60_000) % 1440;
const minutesOf = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const KNOWN_HOLIDAYS = new Set(Object.values(NSE_HOLIDAYS).flat());
/** Looks for the day itself: a daily list from Yahoo can end with today's candle and still lack the last session. */
const hasDay = (bars, day) => !!bars?.some((b) => istDateOf(b.time * 1000) === day);
/** The last session before `day`. */
function sessionBefore(day) {
  let d = day;
  do d = new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  while ([0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || KNOWN_HOLIDAYS.has(d));
  return d;
}
/** End of the newest finished 5-minute candle of `day`, in minutes since IST midnight; 0 without one. */
function newestMinute(intraday, day, nowSec) {
  const from = Date.parse(`${day}T00:00:00+05:30`) / 1000;
  let newest = 0;
  for (const bars of intraday.values()) {
    for (let i = bars.length - 1; i >= 0; i--) {
      const end = bars[i].time + 300;
      if (end > nowSec) continue;
      if (bars[i].time >= from) newest = Math.max(newest, Math.floor((end - from) / 60));
      break;
    }
  }
  return newest;
}

const ruleSignature = (r) => JSON.stringify({ ...r, label: undefined, snoozeUntil: undefined, channels: undefined });

/**
 * @param {object} o
 * @param {ReturnType<import("./store.mjs").createEngineStore>} o.store
 * @param {ReturnType<import("./store.mjs").createTriggerLog>} o.log
 * @param {(symbol: string, expiry: string|null) => Promise<null|{symbol,expiry,spot,chain,ts,source,stale}>} o.getChain
 * @param {() => Promise<string[]|null>} [o.getBanList]
 * @param {() => Promise<string[]|null>} [o.getHolidays]
 * @param {() => Promise<string[]|null>} [o.getStocks] today's F&O stocks; NSE changes the list several times a year
 * @param {(securityId: string) => null|{ltp,bid?,ask?}} [o.tickFor]
 * @param {(symbol: string) => number|null} [o.spotTick]
 * @param {(symbol: string) => Promise<null|Array<{expiry,strike,type,high,low,close,volume}>>} [o.getOptionDay] a stock's contracts on the last finished day
 * @param {(contracts: Array<object>) => Promise<Array<null|object>>} [o.getOptionQuotes] live quotes of these contracts, in as few requests as possible
 * @param {(symbol: string, expiry: string) => Promise<number|null>} [o.getLotSize]
 * @param {(market: "fx"|"swing") => Promise<{busy?: boolean, checked?: number, setups?: Array<object>}>} [o.getIct] smart-money buy setups on the last closed candle
 * @param {() => Promise<{busy: boolean, problem: string|null, checked: number, ready: Array<object>}>} [o.getPlaybook] trade ideas of the forex playbook on the last closed 5-minute candle
 * @param {(signals: Array<object>) => Promise<Record<string, object>>} [o.trackSignals] what became of sent forex and swing alerts
 * @param {ReturnType<import("./scanRecorder.mjs").createScanRecorder>|null} [o.recorder] daily record of the scans
 * @param {ReturnType<import("./candleSync.mjs").createCandleSync>|null} [o.candles] candles kept in the database; `getCandles` fills in for it
 * @param {(sym: string) => Promise<Array<object>>} [o.getForexCandles] newest 5-minute candles of a pair, for its picture
 * @param {(charts: Array<object>) => Promise<Uint8Array[]>} [o.drawCharts] one picture per chart of chartPicture.mjs
 * @param {(symbol: string, interval: "D"|"5", fromIso: string) => Promise<Array<{time,open,high,low,close,volume}>>} [o.getCandles]
 */
export function createEngine({
  store,
  log,
  getChain,
  getBanList = async () => null,
  getHolidays = async () => null,
  getStocks = async () => null,
  quoteFromChain,
  marketFromChain,
  tickFor = () => null,
  spotTick = () => null,
  getCandles = async () => [],
  getOptionDay = async () => null,
  getOptionQuotes = async (list) => list.map(() => null),
  getLotSize = async () => null,
  getIct = null,
  getPlaybook = null,
  getForexCandles = null,
  trackSignals = null,
  readHoldings = async () => { throw new Error("The database is not set up."); },
  recorder = null,
  candles = null,
  drawCharts = drawWithBrowser,
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  intervalMs = DEFAULT_INTERVAL_MS,
  disabled = false,
  logger = () => undefined,
}) {
  const saved = store.loadState() ?? {};
  const state = {
    enabled: saved.enabled !== false,
    webhookEnabled: saved.webhookEnabled === true,
    rules: Array.isArray(saved.rules) ? saved.rules : [],
    browserOnly: Array.isArray(saved.browserOnly) ? saved.browserOnly : [],
    paper: saved.paper ?? { positions: [], orders: [], pending: [], slippagePct: 0.5, syncedAt: null },
    alertsSyncedAt: saved.alertsSyncedAt ?? null,
    scanners: { ...DEFAULT_SCANNERS, ...saved.scanners },
    hub: mergeHub(saved.hub),
    evening: { sentDay: null, backtests: [], ...saved.evening },
    ict: Array.isArray(saved.ict) ? saved.ict : [],
    playbook: Array.isArray(saved.playbook) ? saved.playbook : [],
    stockAlerts: Array.isArray(saved.stockAlerts) ? saved.stockAlerts : [],
    stockHits: saved.stockHits ?? {},
    liveSource: LIVE_SOURCES.includes(saved.liveSource) ? saved.liveSource : "auto",
  };
  const runtime = {
    memory: {},
    alertsSeenAt: null,
    paperActiveAt: null,
    lastEvalAt: null,
    lastWindow: null,
    lastError: null,
    lastFireAt: null,
    timer: null,
    running: false,
    busy: false,
    scanBusy: false,
    scanSlot: null,
    tradeSlot: null,
    scanDaily: null,
    scanBefore: null,
    stocksDay: null,
    lastScanAt: null,
    scanError: null,
    options: null,
    optionNote: null,
    pictureError: null,
    live: { slot: null, job: null },
    fillAt: 0,
    evening: null,
    eveningBusy: false,
    eveningError: null,
    ict: { busy: false, nextAt: 0, fx: null, swing: null },
    playbook: { busy: false, slot: null, at: null, checked: 0, error: null },
    stocks: { busy: false, slot: null, prev: null, checkedAt: null, error: null },
  };
  const gate = createNotifyGate();
  const optionTrades = createOptionTrades({ store, getChain, getOptionDay, getQuotes: getOptionQuotes, getLotSize, getBanList, getHolidays, getBars: (symbols, from, day) => seriesFor(symbols, "5", from, day), now, logger });
  const performance = createPerformance({ store, log, recorder, trackSignals, scanners: () => state.scanners, now, logger });

  const persist = () => {
    try {
      store.saveState({
        enabled: state.enabled, webhookEnabled: state.webhookEnabled, rules: state.rules, browserOnly: state.browserOnly,
        paper: state.paper, alertsSyncedAt: state.alertsSyncedAt, scanners: state.scanners, hub: state.hub, evening: state.evening, ict: state.ict, playbook: state.playbook, stockAlerts: state.stockAlerts, stockHits: state.stockHits, liveSource: state.liveSource,
      });
    } catch (e) {
      runtime.lastError = `Could not save engine state: ${String(e?.message || e).slice(0, 120)}`;
    }
  };

  const alertsBrowserOpen = (t = now()) => runtime.alertsSeenAt !== null && t - runtime.alertsSeenAt < BROWSER_IDLE_MS;
  const paperBrowserOpen = (t = now()) => runtime.paperActiveAt !== null && t - runtime.paperActiveAt < BROWSER_IDLE_MS;

  // ── Sync from the browser ──

  function syncAlerts(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new EngineInputError("body must be a JSON object");
    const res = validateRuleSet(body.rules);
    const ch = body.channels;
    if (ch && typeof ch === "object") {
      if (typeof ch.webhook === "boolean") state.webhookEnabled = ch.webhook;
      if (typeof ch.webhookUrl === "string") {
        if (ch.webhookUrl.trim() === "") store.setSecrets({ webhookUrl: null });
        else {
          const v = validateWebhookUrl(ch.webhookUrl);
          if (!v.ok) throw new EngineInputError(v.error);
          if (store.secrets().webhookUrl !== v.url) store.setSecrets({ webhookUrl: v.url });
        }
      }
    }
    // Re-arm crossing memory for rules that were edited, so they start from a fresh baseline.
    const before = new Map(state.rules.map((r) => [r.id, ruleSignature(r)]));
    const memory = {};
    for (const r of res.rules) if (before.get(r.id) === ruleSignature(r) && runtime.memory[r.id]) memory[r.id] = runtime.memory[r.id];
    runtime.memory = memory;
    state.rules = res.rules;
    state.browserOnly = res.browserOnly;
    const t = now();
    state.alertsSyncedAt = t;
    if (body.heartbeat !== false) runtime.alertsSeenAt = t;
    persist();
    return { accepted: res.rules.length, evaluated: res.evaluated, browserOnly: res.browserOnly, rejected: res.rejected, syncedAt: t };
  }

  function syncPaper(body) {
    const sync = validatePaperSync(body);
    const t = now();
    state.paper = mergePaperSync(state.paper, sync, t);
    runtime.paperActiveAt = sync.active ? t : null;
    persist();
    return { pendingFills: state.paper.pending, ratchets: paperRatchets(state.paper), watching: { positions: state.paper.positions.length, orders: state.paper.orders.length }, syncedAt: t };
  }

  function setScanners(body) {
    state.scanners = { ...state.scanners, ...validateScanners(body) };
    runtime.scanSlot = null;
    runtime.scanDaily = null;
    runtime.evening = null; // a first stock list: no need to wait for the next try
    persist();
    return status();
  }

  function setHub(body) {
    const hub = validateHub(body, state.hub);
    const ids = botList().map((b) => b.id);
    if (Object.entries(body.types ?? {}).some(([, v]) => v?.bot && !ids.includes(v.bot))) throw new EngineInputError("That bot is not saved any more.");
    if (body.chats !== undefined) {
      const chats = chatList();
      let i = 0;
      if (!Array.isArray(body.chats) || body.chats.length !== chats.length || !body.chats.every((x) => typeof x === "boolean")) throw new EngineInputError("chats must hold one true or false per chat");
      saveBots(botList().map((b) => ({ ...b, chats: b.chats.map((c) => ({ id: c.id, on: body.chats[i++] })) })));
    }
    state.hub = hub;
    persist();
    return status();
  }

  /** The Telegram bots, newest format or the single bot of older versions. */
  function botList() {
    const s = store.secrets();
    if (Array.isArray(s.telegramBots)) return s.telegramBots;
    if (!s.telegramToken) return [];
    const chats = Array.isArray(s.telegramChats) ? s.telegramChats : s.telegramChatId ? [{ id: s.telegramChatId, on: true }] : [];
    return chats.length ? [{ id: "main", name: "Main bot", token: s.telegramToken, chats }] : [];
  }
  const saveBots = (bots) => store.setSecrets({ telegramBots: bots.length ? bots : null, telegramToken: null, telegramChatId: null, telegramChats: null });
  const chatList = () => botList().flatMap((b) => b.chats);
  /** The chats a message goes to: those switched on, of one bot or ("") of every bot. */
  const targets = (bot) => botList().filter((b) => !bot || b.id === bot).flatMap((b) => b.chats.filter((c) => c.on).map((c) => ({ token: b.token, chatId: c.id })));

  /** One alert to every chat that is switched on, under `photos` when there are any. A chat that gets no photo gets the text. */
  async function toTelegram(event, bot = "", photos = []) {
    const text = telegramHtml(event, event.ts ? eventTime(event.ts) : "");
    const results = await Promise.all(
      targets(bot).map(async (t) => {
        if (photos.length) {
          const fits = visible(text).length <= CAPTION_MAX;
          const out = await sendTelegramPhotos({ ...t, photos, caption: fits ? text : "", html: true }, fetchImpl);
          if (!out.ok) runtime.pictureError = out.error; // cleared when the next pictures are drawn
          if (out.ok && fits) return out;
        }
        const out = await sendTelegram({ ...t, text, html: true }, fetchImpl);
        // An alert must not be lost over its looks.
        return !out.ok && /parse entities/.test(out.error) ? sendTelegram({ ...t, text: visible(text) }, fetchImpl) : out;
      }),
    );
    return results.find((r) => !r.ok) ?? { ok: results.length > 0, ...(results.length ? {} : { error: "Every chat is switched off." }) };
  }

  /** Which live source the user wants first, for the candles and option prices read with no page open. */
  function setSource(body) {
    if (!LIVE_SOURCES.includes(body?.live)) throw new EngineInputError(`live must be one of ${LIVE_SOURCES.join(", ")}`);
    state.liveSource = body.live;
    persist();
    return status();
  }

  function setEnabled(on) {
    state.enabled = !!on;
    persist();
    if (state.enabled) start();
    else stop();
    return status();
  }

  function setTelegram(body) {
    const bots = botList();
    if (body?.clear === true) {
      const gone = body.id;
      saveBots(gone ? bots.filter((b) => b.id !== gone) : []);
      // Its messages must not move to another bot, whose chat may be public.
      for (const pref of Object.values(state.hub.types)) if (pref.bot && (!gone || pref.bot === gone)) Object.assign(pref, { bot: "", telegram: false });
      persist();
      return status();
    }
    const adding = body?.id === "new";
    const old = adding ? null : bots.find((b) => b.id === (body?.id ?? bots[0]?.id));
    if (body?.id !== undefined && !adding && !old) throw new EngineInputError("That bot is not saved any more.");
    if (!old && bots.length >= MAX_BOTS) throw new EngineInputError(`At most ${MAX_BOTS} bots.`);
    const token = (typeof body?.token === "string" ? body.token.trim() : "") || (body?.id !== undefined && old?.token) || "";
    const name = (typeof body?.name === "string" ? body.name.trim() : "") || old?.name || (bots.length ? `Bot ${bots.length + 1}` : "Main bot");
    if (name.length > 30) throw new EngineInputError("The name can have 30 letters.");
    const typed = body?.chatId === undefined || body?.chatId === null ? "" : String(body.chatId).trim();
    const chats = !typed && body?.id !== undefined && old ? old.chats : parseChats(typed).map((id) => ({ id, on: true }));
    const problem = chats.length > MAX_CHATS ? `At most ${MAX_CHATS} chats.` : chats.map((c) => validateTelegram({ token, chatId: c.id })).find(Boolean);
    if (problem) throw new EngineInputError(problem);
    const bot = { id: old?.id ?? (bots.length ? `b${now().toString(36)}` : "main"), name, token, chats };
    saveBots(old ? bots.map((b) => (b === old ? bot : b)) : [...bots, bot]);
    return status();
  }

  async function testTelegram(bot = "") {
    if (!botList().some((b) => !bot || b.id === bot)) return { ok: false, error: "Save a bot token and chat id first." };
    const t = now();
    const event = { ts: t, title: "Option Hub test", message: "Background alerts are connected. Alerts will arrive here while the app is closed.", kind: "test" };
    const out = await toTelegram(event, bot);
    await log.append({ id: `test:${t}`, kind: "test", ruleId: "test", symbol: "", ts: t, title: event.title, message: event.message, tone: "info", delivery: { telegram: out.ok ? "sent" : "failed" }, error: out.ok ? undefined : out.error }).catch(() => undefined);
    return out;
  }

  /** Send what the user chose on a page to one bot, or with "" to all of them, right away. */
  async function publish(body) {
    const [bot, title, text] = ["bot", "title", "text"].map((k) => (typeof body?.[k] === "string" ? body[k].trim() : ""));
    if (!title || title.length > 120 || !text || text.length > 3500) throw new EngineInputError("Write a title and a text of up to 3,500 letters.");
    if (bot && !botList().some((b) => b.id === bot)) throw new EngineInputError("That bot is not saved any more.");
    if (!targets(bot).length) return { ok: false, error: botList().length ? "Every chat of this bot is switched off." : "Add a Telegram bot in Settings first." };
    const t = now();
    // The same text twice within a minute is a double click.
    if (gate.admit(`publish:${t}`, `publish:${bot}:${title}:${text}`, t) !== "ok") return { ok: false, error: "This was just sent, or too many messages went out. Wait a minute." };
    const out = await toTelegram({ title, message: text }, bot);
    await log.append({ id: `publish:${t}`, kind: "publish", ruleId: "publish", symbol: "", ts: t, title, message: text, tone: "info", delivery: { telegram: out.ok ? "sent" : "failed" }, error: out.ok ? undefined : out.error }).catch(() => undefined);
    return out;
  }

  // ── Delivery ──

  async function deliver(event, { notify, channels: own = {}, browserOpen = false, pictures = async () => [] }) {
    const s = store.secrets();
    const pref = state.hub.types[notify];
    const channels = { telegram: own.telegram !== false && pref.telegram, webhook: own.webhook !== false && pref.webhook };
    const wantTelegram = targets(pref.bot).length > 0 && channels.telegram;
    const wantWebhook = !!(s.webhookUrl && state.webhookEnabled) && channels.webhook !== false && !browserOpen;
    const delivery = {
      telegram: wantTelegram ? "pending" : "off",
      webhook: !(s.webhookUrl && state.webhookEnabled) || channels.webhook === false ? "off" : browserOpen ? "browser" : "pending",
    };
    let error;
    if (wantTelegram || wantWebhook) {
      const verdict = gate.admit(event.id, event.ruleId, now());
      if (verdict !== "ok") {
        if (wantTelegram) delivery.telegram = verdict;
        if (wantWebhook) delivery.webhook = verdict;
      } else {
        const [tg, wh] = await Promise.all([
          wantTelegram ? pictures().then((photos) => toTelegram(event, pref.bot, photos)) : null,
          wantWebhook ? sendWebhook(s.webhookUrl, event, fetchImpl) : null,
        ]);
        if (tg) delivery.telegram = tg.ok ? "sent" : "failed";
        if (wh) delivery.webhook = wh.ok ? "sent" : "failed";
        error = [tg?.ok === false ? tg.error : null, wh?.ok === false ? wh.error : null].filter(Boolean).join(" ") || undefined;
      }
    }
    runtime.lastFireAt = event.ts;
    return log.append({ ...event, delivery, browserOpen, ...(error ? { error } : {}) });
  }

  // ── One evaluation cycle ──

  async function cycle() {
    const t = now();
    if (!state.enabled || disabled) return { ran: false, reason: disabled ? "disabled" : "off" };
    // Nothing to watch: no upstream call at all (not even the holiday calendar).
    if (!state.rules.some((r) => r.enabled) && !state.paper.positions.length && !state.paper.orders.length) return { ran: false, reason: "idle" };
    const holidays = await getHolidays().catch(() => null);
    const win = engineWindow(new Date(t), holidays);
    runtime.lastWindow = win;
    if (!win.open) return { ran: false, reason: win.reason };

    const enabledRules = state.rules.filter((r) => r.enabled);
    const paperActive = paperBrowserOpen(t);
    const needPaper = !paperActive && (state.paper.positions.length > 0 || state.paper.orders.length > 0);
    // Chains to read: nearest expiry for alert symbols, plus the expiries strike rules and the
    // paper book name. All come through the proxy's caches and queues (getChain).
    const wanted = new Map();
    for (const sym of chainSymbolsFor(enabledRules)) wanted.set(`${sym}@`, [sym, null]);
    for (const r of enabledRules) if (r.type === "strike_level") wanted.set(`${r.symbol}@${r.expiry}`, [r.symbol, r.expiry]);
    if (needPaper) for (const c of [...state.paper.positions, ...state.paper.orders]) wanted.set(`${c.symbol}@${c.expiry}`, [c.symbol, c.expiry]);

    const chains = new Map();
    const markets = {};
    for (const [key, [symbol, expiry]] of wanted) {
      try {
        const c = await getChain(symbol, expiry);
        if (!c) continue;
        chains.set(key, c);
        const live = spotTick(symbol);
        const spot = live && live > 0 ? live : c.spot;
        // A saved (stale) copy is never turned into alert context or a fill price.
        const m = c.stale ? null : marketFromChain({ symbol, expiry: c.expiry, spot, chain: c.chain, ts: c.ts });
        if (!m) continue;
        if (expiry === null) markets[symbol] = m;
        markets[`${symbol}@${c.expiry}`] = m;
        if (expiry !== null && !markets[symbol] && !wanted.has(`${symbol}@`)) markets[symbol] = m;
      } catch (e) {
        runtime.lastError = `${symbol}: ${String(e?.message || "chain unavailable").slice(0, 140)}`;
      }
    }
    const banList = enabledRules.some((r) => r.type === "ban_entry") ? await getBanList().catch(() => null) : null;

    const { events, state: memory } = evaluateServerRules(state.rules, { now: t, markets, banList }, runtime.memory);
    runtime.memory = memory;
    const browserOpen = alertsBrowserOpen(t);
    const byId = new Map(state.rules.map((r) => [r.id, r]));
    const fired = [];
    for (const e of events) fired.push(await deliver({ ...e, kind: "alert" }, { notify: "alerts", channels: byId.get(e.ruleId)?.channels, browserOpen }));

    let fills = [];
    if (needPaper) {
      const quoteFor = (c) => {
        const ch = chains.get(`${c.symbol}@${c.expiry}`);
        if (!ch || ch.stale) return null;
        return quoteFromChain(ch.chain, c.strike, c.type, ch.source, tickFor);
      };
      const res = evaluatePaper(state.paper, quoteFor, t);
      fills = res.fills;
      // Trailing stops move without a fill, so the advanced book is kept (and saved) either way.
      if (res.changed) {
        state.paper = res.book;
        persist();
      }
      if (fills.length) {
        for (const f of fills) {
          const d = describeFill(f);
          fired.push(await deliver({ id: f.id, kind: "paper", ruleId: `paper:${f.key}`, type: `paper_${f.kind}`, symbol: f.symbol, ts: t, ...d, fill: f }, { notify: "paper" }));
        }
      }
    }
    runtime.lastEvalAt = t;
    runtime.lastError = chains.size || wanted.size === 0 ? null : runtime.lastError;
    return { ran: true, markets: Object.keys(markets).length, events: events.length, fills: fills.length, fired };
  }

  // ── Intraday stock scanners ──

  /** Candles of many symbols, four at a time. A symbol that fails is left out. */
  async function candlesFor(symbols, interval, fromIso) {
    const out = new Map();
    const queue = [...symbols];
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
          const bars = await getCandles(s, interval, fromIso).catch(() => []);
          if (bars.length) out.set(s, bars);
        }
      }),
    );
    return out;
  }

  /** Stored candles first. What the database does not have up to `last` (an IST day) is downloaded. */
  async function seriesFor(symbols, interval, fromIso, last) {
    const stored = (await candles?.read(symbols, interval, fromIso, last).catch(() => null)) ?? new Map();
    const missing = symbols.filter((s) => !hasDay(stored.get(s), last));
    // Today's minutes of a few stocks can be late: no reason to load them one by one from elsewhere.
    if (interval !== "D" && missing.length * 2 < symbols.length) return stored;
    for (const [s, bars] of await candlesFor(missing, interval, fromIso)) stored.set(s, bars);
    return stored;
  }

  /** Save today's new minutes, once per closed 5-minute candle; scans of that candle wait for it. */
  function refreshToday(day, slot) {
    if (candles && runtime.live.slot !== slot) {
      const job = candles.live(day).catch((e) => logger(`[engine] today's candles: ${String(e?.message || e).slice(0, 160)}`));
      runtime.live = { slot, job };
    }
    return runtime.live.job;
  }

  /** The 5-minute slot, a minute after each close for the feed to catch up. */
  const slotOf = (day, minute) => `${day}:${Math.floor((minute - 1) / 5)}`;

  /** Once a day: the scanned stocks are the ones in F&O today. A list that cannot be right is not used. */
  async function refreshStocks(day) {
    if (runtime.stocksDay === day || !state.scanners.symbols.length) return;
    runtime.stocksDay = day;
    const list = await getStocks().catch(() => null);
    if (!list || list.length < 150 || list.length > MAX_SCAN_SYMBOLS) return;
    const symbols = [...list].sort();
    if (symbols.join() === [...state.scanners.symbols].sort().join()) return;
    state.scanners = { ...state.scanners, symbols };
    runtime.scanDaily = null;
    persist();
  }

  /** Today's candles are kept also when no scanner runs, and finished days are completed twice a day. */
  async function candleTick() {
    if (!candles || disabled || !state.enabled) return;
    const t = now();
    await refreshStocks(istDateOf(t));
    if (candles.due() && t >= runtime.fillAt) {
      runtime.fillAt = t + FILL_RETRY_MS;
      void candles.fill();
    }
    const minute = istMinute(t);
    const day = istDateOf(t);
    const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
    if (weekend || KNOWN_HOLIDAYS.has(day) || minute <= 560 || minute > CLOSE + 6) return;
    const slot = slotOf(day, minute);
    await refreshToday(day, slot);
    if (runtime.tradeSlot === slot) return;
    runtime.tradeSlot = slot;
    await optionTrades.onCandles(day);
  }

  /**
   * Scan once after every closed 5-minute candle and send what is new (see scanReport.mjs).
   * Each scanner starts at its own time (hub.scans). The candles come from the database, which is
   * brought up to date first.
   */
  async function scanTick() {
    const cfg = state.scanners;
    if (runtime.scanBusy || disabled || !state.enabled || !(cfg.r1r3 || cfg.fire) || !cfg.symbols.length) return { ran: false, reason: "off" };
    runtime.scanBusy = true;
    let today = null;
    try {
      const t = now();
      const minute = istMinute(t);
      const grace = minute >= CLOSE && minute <= CLOSE + AFTER_CLOSE_MIN ? (AFTER_CLOSE_MIN + 1) * 60_000 : 0;
      const win = engineWindow(new Date(t - grace), await getHolidays().catch(() => null));
      if (!win.open) return { ran: false, reason: win.reason };
      const day = win.istDate;
      const seen = new Set(cfg.sent.day === day ? cfg.sent.keys : []);
      const kinds = ["r1r3", "fire"].filter((k) => cfg[k] && minute > minutesOf(state.hub.scans[k].startAt) && !seen.has(`summary:${k}`));
      const slot = slotOf(day, minute);
      if (!kinds.length || runtime.scanSlot === slot) return { ran: false, reason: "waiting" };
      runtime.scanSlot = slot;
      today = { day, minute, seen };
      const symbols = ["NIFTY", ...cfg.symbols];
      if (runtime.scanDaily?.day !== day) {
        const from = new Date(t - 60 * 86_400_000).toISOString().slice(0, 10);
        const map = await seriesFor(symbols, "D", from, sessionBefore(day));
        if (map.size < symbols.length / 2) throw new Error("daily candles are not available");
        runtime.scanDaily = { day, map };
      } else {
        // Stocks whose last session was not there yet: the candle job may have saved it since.
        const { map } = runtime.scanDaily;
        const late = symbols.filter((s) => !hasDay(map.get(s), sessionBefore(day)));
        if (late.length) for (const [s, bars] of await seriesFor(late, "D", new Date(t - 60 * 86_400_000).toISOString().slice(0, 10), sessionBefore(day))) map.set(s, bars);
      }
      const before = sessionBefore(day);
      // The last price traded in the session before sets the levels; the next scan tries again without it.
      if (runtime.scanBefore?.day !== before) {
        const map = await seriesFor(symbols, "5", before, before).catch(() => new Map());
        runtime.scanBefore = { day: map.size * 2 > symbols.length ? before : null, map };
      }
      await refreshToday(day, slot);
      const intraday = await seriesFor(symbols, "5", day, day);
      if (!intraday.size) throw new Error("5-minute candles are not available");
      const nowSec = now() / 1000;
      if (state.scanners !== cfg) return { ran: false, reason: "changed" };

      const scans = kinds.map((scanner) => ({
        scanner,
        ...scanDay({ scanner, day, symbols: cfg.symbols, daily: runtime.scanDaily.map, intraday, previous: runtime.scanBefore.map, sectors: cfg.sectors, nowSec, level: cfg.level, require: cfg.require }),
      }));
      const newest = newestMinute(intraday, day, nowSec);
      const finished = (x) => x.over && x.checked * 2 >= cfg.symbols.length && newest >= 915;
      for (const x of scans) void recorder?.save({ ...x, at: nowSec * 1000, level: cfg.level, require: cfg.require, complete: finished(x) });
      void optionTrades.onScan(scans.flatMap((x) => x.rows), { day, minute, recent: RECENT_MIN });
      const options = await optionsFor(scans.flatMap((x) => x.rows), day);
      const out = []; // [type, title, message, symbol, tone, charts]
      const at = Math.floor((minute - 1) / 5) * 5;
      /** True once a day per key. */
      const first = (key) => !seen.has(key) && !!seen.add(key);

      for (const scan of scans) {
        const { scanner, rows, checked } = scan;
        const name = SCAN_NAMES[scanner];
        const { startAt, every } = state.hub.scans[scanner];
        const start = minutesOf(startAt);
        const notes = { outcomes: [], warnings: [] };
        const results = new Map(); // symbol → { row, detail }, for the pictures
        // Started in the middle of the day: what already happened is remembered, not sent.
        const late = first(`start:${scanner}`) && minute > (scanner === "fire" ? FIRST_HOUR : FIRST_15) + 25;
        const complete = checked * 2 >= cfg.symbols.length; // delayed candles: wait before saying "no stock"
        const listNow = complete && minute <= 900 && first(`list:${scanner}`);
        if (listNow) out.push([`${scanner}_list`, `${name}: the ${startAt} list`, listText(scanner, rows, options), "", "info", byMove(rows).map((row) => ({ row, detail: listText(scanner, [row], options) }))]);
        const fresh = rows.filter((r) => r.signalAt !== null && first(`${scanner}:${r.symbol}`) && minute - r.signalAt <= RECENT_MIN);
        if (fresh.length) out.push([`${scanner}_signals`, `${name}: ${fresh.length} new signal${fresh.length === 1 ? "" : "s"}`, signalText(fresh, options), fresh[0].symbol, scanner === "r1r3" ? "bullish" : "bearish", fresh.map((row) => ({ row, detail: signalText([row], options) }))]);
        for (const row of rows)
          for (const n of scanNotes(row)) {
            if (!first(n.key) || late || (n.at !== null && minute - n.at > RECENT_MIN)) continue;
            notes[n.type].push(n.text);
            if (n.type === "outcomes" && row.entry !== null) results.set(row.symbol, { row, detail: n.text });
          }
        if (notes.outcomes.length) out.push([`${scanner}_outcomes`, `${name}: follow-up`, notes.outcomes.join("\n"), "", "info", [...results.values()]]);
        if (notes.warnings.length) out.push([`${scanner}_warnings`, `${name}: early warnings`, notes.warnings.slice(0, 25).join("\n")]);
        const round = Math.floor((at - start) / every);
        if (round > 0 && at <= 915 && !scan.over && !listNow && first(`update:${scanner}:${round}`)) {
          const text = updateText(scanner, rows);
          const behind = newest && at - newest > 5 ? `\nPrices up to ${clock(newest)}` : "";
          if (text) out.push([`${scanner}_update`, `${name}: update ${clock(at)}`, text + behind]);
        }
        if (finished(scan) && first(`summary:${scanner}`)) out.push([`${scanner}_summary`, `${name}: day complete`, summaryText(rows)]);
      }
      if (minute > 600 && minute <= 915 && minute - newest > STALE_MIN) out.push(staleMessage(minute, first, newest ? `The newest candle is from ${clock(newest)}.` : "No candle came today."));
      saveSeen(day, seen);

      const fired = [];
      for (const m of out) if (m) fired.push(...(await announce(slot, m, (charts) => picturesOf(charts, { day, nowSec, intraday }), pickedFor(m[0].split("_")[0], m[2], options))));
      if (wanted("options")) fired.push(...(await optionLevels(scans.flatMap((x) => x.rows), { slot, day, seen })));
      runtime.lastScanAt = now();
      runtime.scanError = null;
      return { ran: true, fired };
    } catch (e) {
      runtime.scanError = String(e?.message || e).slice(0, 160);
      logger(`[engine] scanner: ${runtime.scanError}`);
      if (today && today.minute > 600 && today.minute <= 915) {
        const m = staleMessage(today.minute, (key) => !today.seen.has(key) && !!today.seen.add(key), `Reason: ${runtime.scanError}.`);
        saveSeen(today.day, today.seen);
        if (m) await announce(`${today.day}:${today.minute}`, m).catch(() => undefined);
      }
      return { ran: false, reason: "error" };
    } finally {
      runtime.scanBusy = false;
    }
  }

  const wanted = (type) => state.hub.types[type].telegram || state.hub.types[type].webhook;

  function saveSeen(day, seen) {
    state.scanners.sent = { day, keys: [...seen] };
    persist();
  }

  /** At most once an hour. */
  const staleMessage = (minute, first, why) =>
    first(`stale:${Math.floor(minute / 60)}`) ? ["health", "Scanner prices have stopped", `${why} Signals cannot be seen until prices come again.`, "", "warning"] : null;

  /** Send one hub message. Signals and follow-ups are logged even with both channels off. */
  async function announce(slot, [type, title, message, symbol = "", tone = "info", charts = []], draw = async () => [], options = []) {
    if (!wanted(type) && !/_(signals|outcomes)$/.test(type)) return [];
    const id = `hub:${type}:${title}:${slot}`;
    return [await deliver({ id, kind: "scan", ruleId: `hub:${type}:${title}`, type: `scan_${type}`, symbol, ts: now(), title, message, tone, ...(options.length ? { options } : {}) }, { notify: type, pictures: () => draw(charts) })];
  }

  /** Pictures of the first ten charts; none when the switch is off or they cannot be drawn, so the text always goes out. */
  async function photosOf(prepare) {
    if (!state.hub.pictures) return [];
    try {
      const photos = await drawCharts(await prepare());
      runtime.pictureError = null;
      return photos;
    } catch (e) {
      runtime.pictureError = String(e?.message || e).split("\n")[0].slice(0, 160);
      logger(`[engine] chart pictures: ${runtime.pictureError}`);
      return [];
    }
  }

  async function picturesOf(charts, { day, nowSec, intraday }) {
    if (!charts.length) return [];
    return photosOf(async () => {
      const shown = charts.slice(0, ALBUM_MAX);
      const symbols = shown.map((x) => x.row.symbol);
      // A few earlier days for context, from the database only.
      const stored = await candles?.read(symbols, "5", istDateOf(now() - 5 * 86_400_000), day).catch(() => null);
      return shown.map(({ row, detail }) => {
        const today = intraday.get(row.symbol);
        const older = (stored?.get(row.symbol) ?? []).filter((b) => b.time < today[0].time);
        return chartOf(row, { detail, bars: [...older, ...today], day, nowSec });
      });
    });
  }

  // ── Options of the scanned stocks ──

  /** `scanner:symbol` → its option, chosen once a day from yesterday's contract file. */
  async function optionsFor(rows, day) {
    if (runtime.options?.day !== day) runtime.options = { day, map: new Map() };
    const { map } = runtime.options;
    if (!state.hub.strikes && !wanted("options")) return new Map();
    for (const r of rows) {
      const key = `${r.scanner}:${r.symbol}`;
      if (map.has(key)) continue;
      const contracts = await getOptionDay(r.symbol).catch(() => null);
      if (!contracts) break; // no file: try again with the next scan
      map.set(key, pickOption(contracts, { symbol: r.symbol, side: r.side, price: r.entry ?? r.last, day }));
    }
    return state.hub.strikes ? map : new Map();
  }

  /** The options of the stocks a message names, for the links to their charts. */
  function pickedFor(scanner, message, options) {
    const named = new Set(message.split(/[\s:,]+/));
    return [...options].filter(([key, o]) => o && key.startsWith(`${scanner}:`) && named.has(o.symbol)).map(([, { symbol, strike, type, expiry }]) => ({ symbol, strike, type, expiry }));
  }

  /** Live option prices above their own R1 or R3 of the previous day. The VWAP is not checked: no source gives it. */
  async function optionLevels(rows, { slot, day, seen }) {
    const live = rows.filter((r) => r.status === "signal" || r.status === "watching").sort((a, b) => (a.status === "signal" ? 0 : 1) - (b.status === "signal" ? 0 : 1));
    const lines = [];
    const picked = [];
    let missing = 0;
    let read = 0;
    for (const r of live.slice(0, MAX_OPTIONS)) {
      const o = runtime.options.map.get(`${r.scanner}:${r.symbol}`);
      if (!o?.levels) continue;
      const c = await getChain(r.symbol, o.expiry).catch(() => null);
      const row = c && !c.stale ? c.chain.find((x) => x.strikePrice === o.strike) : null;
      const ltp = (o.type === "CE" ? row?.ce : row?.pe)?.ltp;
      if (!(ltp > 0)) {
        if (++missing >= 3 && read === 0) break; // no live source: do not keep asking
        continue;
      }
      read++;
      const hit = ltp > o.levels.r3 ? "r3" : ltp > o.levels.r1 ? "r1" : null;
      const key = `option:${r.scanner}:${r.symbol}:${hit}`;
      if (!hit || seen.has(key)) continue;
      seen.add(key);
      if (hit === "r3") seen.add(`option:${r.scanner}:${r.symbol}:r1`);
      lines.push(`${optionName(o)} above its ${hit.toUpperCase()} ${price(o.levels[hit])}, last ${price(ltp)}`);
      picked.push({ symbol: o.symbol, strike: o.strike, type: o.type, expiry: o.expiry });
    }
    if (missing + read > 0) runtime.optionNote = read === 0 ? "No live option prices. Add Dhan keys or another broker in Broker settings." : null;
    if (!lines.length) return [];
    saveSeen(day, seen);
    return announce(slot, ["options", "Option levels", lines.join("\n")], undefined, picked);
  }

  // ── The evening message ──

  function addBacktest(body) {
    const title = typeof body?.title === "string" ? body.title.trim().slice(0, 120) : "";
    const summary = typeof body?.summary === "string" ? body.summary.trim().slice(0, 300) : "";
    if (!title || !summary) throw new EngineInputError("title and summary are needed");
    state.evening.backtests = [...state.evening.backtests, { at: now(), title, summary }].slice(-20);
    persist();
    return { waiting: state.evening.backtests.length };
  }

  /** Once a day, at the chosen time or as soon after it as the proxy runs. */
  async function eveningTick() {
    const t = now();
    const day = istDateOf(t);
    const { hub, evening } = state;
    const [h, m] = hub.eveningAt.split(":").map(Number);
    if (runtime.eveningBusy || disabled || !state.enabled || !wanted("evening") || evening.sentDay === day || istMinute(t) < h * 60 + m) return { ran: false, reason: "waiting" };
    if (runtime.evening?.day !== day) runtime.evening = { day, tries: 0, nextAt: 0 };
    if (t < runtime.evening.nextAt) return { ran: false, reason: "waiting" };
    runtime.eveningBusy = true;
    try {
      const parts = [];
      const weekend = [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
      const holidays = await getHolidays().catch(() => null);
      if (hub.rotation && !weekend && !holidays?.includes(day)) {
        const text = await rotationSection(t, day);
        if (text) parts.push(text);
        else if (++runtime.evening.tries < EVENING_TRIES) {
          runtime.evening.nextAt = t + EVENING_RETRY_MS;
          return { ran: false, reason: "no prices yet" };
        }
      }
      const tests = hub.backtests ? evening.backtests : [];
      if (tests.length) parts.push(["Finished backtests:", ...tests.map((b) => `${b.title}: ${b.summary}`)].join("\n"));
      state.evening = { sentDay: day, backtests: hub.backtests ? evening.backtests.filter((b) => !tests.includes(b)) : [] };
      persist();
      const fired = parts.length ? await announce(day, ["evening", "Evening update", parts.join("\n\n")]) : [];
      return { ran: true, fired };
    } finally {
      runtime.eveningBusy = false;
    }
  }

  /** Null when today's daily candles are not there: not published yet, or no session today. */
  async function rotationSection(t, day) {
    try {
      const { symbols, sectors } = state.scanners;
      if (!symbols.length) throw new Error("no stock list yet: save the scanners once");
      const from = new Date(t - 800 * 86_400_000).toISOString().slice(0, 10);
      const daily = await seriesFor(["NIFTY", ...symbols], "D", from, day);
      const nifty = daily.get("NIFTY") ?? [];
      daily.delete("NIFTY");
      if (daily.size < symbols.length / 2) throw new Error("daily candles are not available");
      const r = rotationChanges(adjustGaps(daily).series, nifty, (s) => sectors[s] ?? "Other");
      if (r?.day !== day) throw new Error("today's daily candles are not there yet");
      runtime.eveningError = null;
      return `Sector rotation:\n${rotationText(r)}`;
    } catch (e) {
      runtime.eveningError = String(e?.message || e).slice(0, 160);
      return null;
    }
  }

  /**
   * After each closed 5-minute candle of the forex week: one message per new trade idea of the playbook. A setup that enters on a
   * fair value gap or a key level sends its own message with a chart, for starred pairs only, once it can be entered: at once for an order at
   * market, at the fill for one that waited.
   */
  async function playbookTick() {
    const t = now();
    const slot = Math.floor((t - 5000) / 300_000);
    if (!getPlaybook || runtime.playbook.busy || disabled || !state.enabled || !(wanted("playbook") || wanted("fvg")) || runtime.playbook.slot === slot || forexSession(t) !== "open") return { ran: false, reason: "waiting" };
    runtime.playbook.busy = true;
    const fired = [];
    try {
      const got = await getPlaybook();
      // While candles arrive, the favourites are ready first: they are announced now and the rest is asked for on the next round.
      if (!got.busy) Object.assign(runtime.playbook, { slot, at: t, checked: got.checked, error: got.problem ? (PLAYBOOK_PROBLEMS[got.problem] ?? got.problem) : null });
      const key = (s) => `${s.sym}:${s.strat}:${s.side}:${s.at}`;
      const recent = (sec) => sec !== null && t / 1000 - sec < PLAYBOOK_MAX_AGE_SEC;
      const known = new Set(state.playbook);
      const fresh = [];
      for (const s of got.ready) {
        const entered = wanted("fvg") && s.fav && !!(s.gap || s.level) && recent(s.status === "OPEN" ? s.filled : s.order === "market" ? s.at : null);
        const keys = [key(s), ...(entered ? [`fvg:${key(s)}`] : [])];
        if (known.has(keys.at(-1)) || !(entered || recent(s.at))) continue;
        // An order at market was told about when it was found; the next candle only fills it.
        if (entered && s.order === "market" && known.has(key(s))) continue;
        if (!entered && !s.fav && OWN_SETUPS.has(s.strat)) continue;
        for (const k of keys) known.add(k);
        fresh.push({ s, entered });
      }
      if (fresh.length) {
        state.playbook = [...known].slice(-500);
        persist();
      }
      for (const { s, entered } of fresh) {
        const side = s.side > 0 ? "buy" : "sell";
        const title = `${s.sym} ${side}, ${s.strat}`;
        const pictures = () => photosOf(async () => [ideaChart(s, await getForexCandles(s.sym))]);
        fired.push(...(await announce(key(s), [entered ? "fvg" : "playbook", title, playbookText(s, entered), s.sym, s.side > 0 ? "bullish" : "bearish"], entered && getForexCandles ? pictures : undefined)));
      }
      return got.busy ? { ran: false, reason: "copying", fired } : { ran: true, fired };
    } catch (e) {
      Object.assign(runtime.playbook, { slot, at: t, error: String(e?.message || e).slice(0, 160) });
      return { ran: false, reason: "error" };
    } finally {
      runtime.playbook.busy = false;
    }
  }

  /** Every 5 minutes: one message per market with the pairs or stocks that just gave a smart-money buy setup. */
  async function ictTick() {
    const t = now();
    if (!getIct || runtime.ict.busy || disabled || !state.enabled || t < runtime.ict.nextAt) return { ran: false, reason: "waiting" };
    runtime.ict.busy = true;
    runtime.ict.nextAt = t + ICT_EVERY_MS;
    const fired = [];
    try {
      const weekend = [0, 6].includes(new Date(t).getUTCDay());
      for (const market of ["fx", "swing"]) {
        if (!wanted(`ict_${market}`) || (market === "fx" && weekend)) continue;
        try {
          const got = await getIct(market);
          if (got.busy) continue; // candles are being copied: next time
          runtime.ict[market] = { at: t, checked: got.checked, setups: got.setups.length, error: null };
          const fresh = got.setups.filter((x) => t / 1000 - x.at < ICT_MAX_AGE_SEC[market] && !state.ict.includes(`${market}:${x.sym}:${x.at}`));
          if (!fresh.length) continue;
          state.ict = [...state.ict, ...fresh.map((x) => `${market}:${x.sym}:${x.at}`)].slice(-1000);
          persist();
          const lines = fresh.slice(0, 20).map((x) => `${x.sym}: ${x.concepts.join(" + ")}\nBuy ${x.entry.toFixed(x.digits)}, stop ${x.stop.toFixed(x.digits)}, target ${x.target.toFixed(x.digits)}`);
          if (fresh.length > 20) lines.push(`and ${fresh.length - 20} more`);
          fired.push(...(await announce(String(t), [`ict_${market}`, `${ICT_NAMES[market]}: ${fresh.length} ICT/SMC buy setup${fresh.length === 1 ? "" : "s"}`, lines.join("\n"), fresh[0].sym, "bullish"])));
        } catch (e) {
          runtime.ict[market] = { ...runtime.ict[market], at: t, error: String(e?.message || e).slice(0, 160) };
        }
      }
      return { ran: true, fired };
    } finally {
      runtime.ict.busy = false;
    }
  }

  // ── Alerts on portfolio stocks ──

  function setStockAlerts(body) {
    const alerts = validateStockAlerts(body?.alerts);
    const before = new Map(state.stockAlerts.map((a) => [a.id, `${a.symbol}${a.kind}${a.value}`]));
    state.stockHits = Object.fromEntries(alerts.filter((a) => state.stockHits[a.id] && before.get(a.id) === `${a.symbol}${a.kind}${a.value}`).map((a) => [a.id, state.stockHits[a.id]]));
    state.stockAlerts = alerts;
    runtime.stocks.slot = null;
    persist();
    return status();
  }

  async function stockTick() {
    const on = state.stockAlerts.filter((a) => a.enabled);
    if (runtime.stocks.busy || disabled || !state.enabled || !on.length) return { ran: false, reason: "off" };
    runtime.stocks.busy = true;
    try {
      const t = now();
      const win = engineWindow(new Date(t), await getHolidays().catch(() => null));
      const [day, minute] = [win.istDate, istMinute(t)];
      if (!win.open || runtime.stocks.slot === slotOf(day, minute)) return { ran: false, reason: "waiting" };
      runtime.stocks.slot = slotOf(day, minute);
      const symbols = [...new Set(on.filter((a) => a.kind !== "date").map((a) => a.symbol))];
      const last = sessionBefore(day);
      if (runtime.stocks.prev?.day !== day) runtime.stocks.prev = { day, map: new Map() };
      const prev = runtime.stocks.prev.map;
      const unknown = symbols.filter((s) => !prev.has(s));
      if (unknown.length) for (const [s, bars] of await seriesFor(unknown, "D", istDateOf(t - 15 * 86_400_000), last)) prev.set(s, bars.filter((b) => istDateOf(b.time * 1000) <= last).at(-1)?.close ?? null);
      const quotes = new Map();
      for (const [s, bars] of symbols.length ? await seriesFor(symbols, "5", day, day) : []) {
        const bar = bars.at(-1);
        if (bar && istDateOf(bar.time * 1000) === day) quotes.set(s, { ltp: bar.close, prev: prev.get(s) ?? null });
      }
      const { fired, hits } = evaluateStockAlerts(state.stockAlerts, quotes, state.stockHits, day);
      state.stockHits = hits;
      runtime.stocks.checkedAt = t;
      const missing = symbols.filter((s) => !quotes.has(s));
      runtime.stocks.error = missing.length ? `No price today for ${missing.slice(0, 5).join(", ")}` : null;
      persist();
      const out = [];
      for (const { alert, text, tone } of fired) out.push(await deliver({ id: `stock:${alert.id}:${t}`, kind: "alert", ruleId: `stock:${alert.id}`, type: `stock_${alert.kind}`, symbol: alert.symbol, ts: t, title: `Portfolio: ${alert.symbol}`, message: text, tone }, { notify: "portfolio" }));
      return { ran: true, fired: out };
    } catch (e) {
      runtime.stocks.error = String(e?.message || e).slice(0, 160);
      return { ran: false, reason: "error" };
    } finally {
      runtime.stocks.busy = false;
    }
  }

  async function tick() {
    if (runtime.busy) return { ran: false, reason: "busy" };
    runtime.busy = true;
    try {
      return await cycle();
    } catch (e) {
      runtime.lastError = String(e?.message || e).slice(0, 160);
      logger(`[engine] ${runtime.lastError}`);
      return { ran: false, reason: "error" };
    } finally {
      runtime.busy = false;
    }
  }

  function start() {
    if (runtime.running || disabled) return false;
    runtime.running = true;
    const loop = async () => {
      await tick();
      void candleTick();
      void scanTick(); // may take a minute: never holds up alerts and paper stops
      void optionTrades.tick();
      void eveningTick();
      void stockTick();
      void playbookTick();
      void ictTick(); // the desk service may calculate for half a minute
      void recorder?.flush();
      if (state.enabled) void performance.tick();
      if (runtime.running) {
        runtime.timer = setTimeout(loop, intervalMs);
        runtime.timer.unref?.();
      }
    };
    runtime.timer = setTimeout(loop, 3000);
    runtime.timer.unref?.();
    return true;
  }

  function stop() {
    runtime.running = false;
    if (runtime.timer) clearTimeout(runtime.timer);
    runtime.timer = null;
  }

  const shownChat = (c) => ({ label: maskChat(c.id), kind: /^[-@]/.test(c.id) ? "group" : "private", on: c.on });

  function status() {
    const s = store.secrets();
    const t = now();
    let webhookHost = null;
    try { webhookHost = s.webhookUrl ? new URL(s.webhookUrl).host : null; } catch { webhookHost = null; }
    return {
      available: !disabled,
      enabled: state.enabled && !disabled,
      liveSource: state.liveSource,
      running: runtime.running,
      intervalSec: Math.round(intervalMs / 1000),
      window: runtime.lastWindow ?? engineWindow(new Date(t), null),
      lastEvalAt: runtime.lastEvalAt,
      lastFireAt: runtime.lastFireAt,
      lastError: runtime.lastError,
      alerts: {
        syncedAt: state.alertsSyncedAt,
        rules: state.rules.length,
        evaluated: state.rules.length - state.browserOnly.length,
        browserOnly: state.browserOnly.length,
        browserOpen: alertsBrowserOpen(t),
      },
      paper: {
        syncedAt: state.paper.syncedAt,
        positions: state.paper.positions.length,
        orders: state.paper.orders.length,
        pendingFills: state.paper.pending.length,
        browserOpen: paperBrowserOpen(t),
      },
      scanners: {
        r1r3: state.scanners.r1r3, fire: state.scanners.fire, level: state.scanners.level, require: state.scanners.require,
        symbols: state.scanners.symbols.length, lastScanAt: runtime.lastScanAt, lastError: runtime.scanError,
        record: recorder?.status() ?? { configured: false },
      },
      candles: candles?.status() ?? { configured: false },
      hub: { ...state.hub, optionNote: runtime.optionNote, pictureError: runtime.pictureError, eveningSentOn: state.evening.sentDay, eveningError: runtime.eveningError, backtestsWaiting: state.evening.backtests.length },
      ict: { fx: runtime.ict.fx, swing: runtime.ict.swing },
      playbook: { at: runtime.playbook.at, checked: runtime.playbook.checked, error: runtime.playbook.error },
      stocks: { alerts: state.stockAlerts, hits: state.stockHits, checkedAt: runtime.stocks.checkedAt, error: runtime.stocks.error },
      telegram: chatList().length
        ? { configured: true, chat: chatList().map((c) => maskChat(c.id)).join(", "), chats: chatList().map(shownChat), bots: botList().map((b) => ({ id: b.id, name: b.name, botId: b.token.split(":")[0], chats: b.chats.map(shownChat) })) }
        : { configured: false },
      webhook: { configured: !!s.webhookUrl, enabled: state.webhookEnabled, host: webhookHost },
    };
  }

  /** Stored candles for the pages, by columns. A symbol without any is absent. */
  async function readCandles({ symbols, interval, from, to }) {
    if (!candles) throw new Error("The database is not set up.");
    const map = await candles.read(symbols, interval, from, to);
    const column = (bars, k) => bars.map((b) => b[k]);
    return { series: Object.fromEntries([...map].map(([s, bars]) => [s, { timestamp: column(bars, "time"), open: column(bars, "open"), high: column(bars, "high"), low: column(bars, "low"), close: column(bars, "close"), volume: column(bars, "volume") }])) };
  }

  /** What the candle store keeps: the scanned stocks and the indices. */
  const candleSymbols = () => [...new Set([...INDEX_SYMBOLS, ...state.scanners.symbols])];

  return { performanceTick: performance.tick, readPerformance: performance.read, readOptionTrades: optionTrades.read, setOptionTrades: optionTrades.setOn, readHoldings, setStockAlerts, stockTick, readCandles, candleSymbols, candleTick, syncAlerts, syncPaper, setEnabled, setSource, liveSource: () => state.liveSource, setTelegram, testTelegram, publish, ictTick, playbookTick, setScanners, setHub, addBacktest, scanTick, eveningTick, tick, start, stop, status, readLog: (q) => log.read(q), readRecords: async (q) => (recorder ? recorder.read(q) : { error: "The database is not set up.", days: [], rows: [] }) };
}
