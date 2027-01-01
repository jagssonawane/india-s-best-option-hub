import { chartOf } from "./chartPicture.mjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeHub } from "./hub.mjs";
import { visible } from "./shared/alertView.mjs";
import { createEngine, BROWSER_IDLE_MS } from "./engine.mjs";
import { contractQuote, marketFromChain } from "./market.mjs";
import { handleEngineRoute } from "./routes.mjs";
import { createEngineStore, createTriggerLog } from "./store.mjs";

/** A message as its reader sees it: without tags and with ordinary spaces. */
const sentRaw = [];
const seen = (body) => {
  sentRaw.push(body.text ?? body.caption ?? "");
  const out = { ...body };
  for (const k of ["text", "caption"]) if (out.parse_mode === "HTML" && typeof out[k] === "string") out[k] = visible(out[k]).replaceAll("\u00a0", " ");
  return out;
};

const OPEN = Date.parse("2026-12-17T05:00:00Z"); // Thursday 10:30 IST
const TOKEN = "123456789:AAH-very_secret_token_value_0123456789xyz";
const leg = (ltp, oi = 1000) => ({ ltp, oi, oiChange: 0, iv: 14, bidPrice: ltp - 0.5, askPrice: ltp + 0.5, securityId: "4242" });

const dirs = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function setup({ holidays = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "engine-"));
  dirs.push(dir);
  const clock = { t: OPEN };
  const spot = { NIFTY: 24990 };
  const ce = { v: 100 };
  const sent = [];
  const fetchImpl = vi.fn(async (url, init) => {
    sent.push({ url: String(url), body: seen(JSON.parse(init.body)) });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  });
  const store = createEngineStore(join(dir, "engine"));
  const make = () =>
    createEngine({
      store,
      log: createTriggerLog(store.logDir, { now: () => clock.t }),
      getChain: async (symbol, expiry) => ({
        symbol, expiry: expiry ?? "2026-12-23", spot: spot[symbol], ts: clock.t, source: "dhan", stale: false,
        chain: [{ strikePrice: 25000, ce: leg(ce.v), pe: leg(90) }],
      }),
      getHolidays: async () => holidays,
      marketFromChain,
      quoteFromChain: contractQuote,
      fetchImpl,
      now: () => clock.t,
    });
  return { dir, clock, spot, ce, sent, fetchImpl, store, engine: make(), make };
}

const RULE = { id: "p", type: "price_level", symbol: "NIFTY", direction: "above", level: 25000, cooldownMin: 0 };

describe("Telegram bots", () => {
  const SECOND = "987654321:BBH-another_secret_token_value_0123456789xy";
  const two = () => {
    const x = setup();
    x.store.setSecrets({ telegramToken: TOKEN, telegramChats: [{ id: "42", on: true }] }); // as an older version saved it
    x.engine.setTelegram({ id: "new", name: "Forex", token: SECOND, chatId: "-1005" });
    x.second = x.engine.status().telegram.bots[1].id;
    return x;
  };

  it("keeps the bot of an older version, adds a second and never shows a token", () => {
    const { engine } = two();
    expect(engine.status().telegram.bots.map((b) => [b.name, b.botId])).toEqual([["Main bot", "123456789"], ["Forex", "987654321"]]);
    expect(JSON.stringify(engine.status())).not.toMatch(/very_secret|another_secret/);
    engine.setTelegram({ id: "main", name: "Shares" }); // token and chats stay
    expect(engine.status().telegram.bots[0]).toMatchObject({ name: "Shares", chats: [{ label: "…42", on: true }] });
  });

  it("publishes to the chosen bot only, and not twice for a double click", async () => {
    const { engine, sent, second } = two();
    const post = (body) => handleEngineRoute(engine, { method: "POST", route: "telegram/publish", params: new URLSearchParams(), body });
    expect((await post({ bot: second, title: "EURUSD", text: "Buy" })).body.data.ok).toBe(true);
    expect((await post({ bot: second, title: "EURUSD", text: "Buy" })).body.data.ok).toBe(false);
    expect(sent.map((s) => [s.url.includes(SECOND), s.body.chat_id, s.body.text])).toEqual([[true, "-1005", "EURUSD\n\nBuy"]]);
    expect((await post({ bot: "nope", title: "x", text: "y" })).status).toBe(400);
    expect((await post({ bot: "", title: "x", text: "" })).status).toBe(400);
  });

  it("switches off the messages of a removed bot instead of moving them to another chat", () => {
    const { engine, second } = two();
    engine.setHub({ types: { ict_fx: { bot: second } } });
    expect(() => engine.setHub({ types: { ict_fx: { bot: "nope" } } })).toThrow();
    engine.setTelegram({ clear: true, id: second });
    expect(engine.status().hub.types.ict_fx).toMatchObject({ bot: "", telegram: false });
    expect(engine.status().telegram.bots).toHaveLength(1);
  });
});

describe("ICT/SMC buy alerts", () => {
  it("sends each new setup once, to its bot, and nothing for old candles", async () => {
    const x = setup();
    const pair = (sym, age) => ({ sym, at: OPEN / 1000 - age, concepts: ["Order block"], entry: 1.1, stop: 1.09, target: 1.12, digits: 5 });
    let answer = { checked: 57, setups: [pair("EURUSD", 3600), pair("GBPUSD", 9 * 3600)] };
    const engine = createEngine({ store: x.store, log: createTriggerLog(x.store.logDir, { now: () => x.clock.t }), getChain: async () => null, marketFromChain, quoteFromChain: contractQuote, fetchImpl: x.fetchImpl, now: () => x.clock.t, getIct: async (m) => (m === "fx" ? answer : { checked: 0, setups: [] }) });
    engine.setTelegram({ token: TOKEN, chatId: "42" });
    await engine.ictTick();
    x.clock.t += 6 * 60_000;
    await engine.ictTick();
    expect(x.sent).toHaveLength(1);
    expect(x.sent[0].body.text).toContain("EURUSD Buy 1.10000\nStop 1.09000 (−0.9%)\nTarget 1.12000 (+1.8%)\nOrder block");
    expect(x.sent[0].body.text).not.toContain("GBPUSD");
    answer = { busy: true };
    x.clock.t += 6 * 60_000;
    expect((await engine.ictTick()).fired).toEqual([]);
  });
});

describe("forex playbook", () => {
  it("sends each new idea once, with its stop, exits and size, and says why it could not look", async () => {
    const x = setup();
    const idea = (sym, age, o) => ({ sym, strat: "Unicorn", side: 1, at: OPEN / 1000 - age, order: "limit", entry: 1.1, stop: 1.099, tp1: 1.101, tp2: 1.103, rr: 3, pips: 10, pip_usd: 10, strength: { word: "Medium", h1: 1, h4: -1 }, ends: OPEN / 1000 + 3600, why: "gap in a breaker", digits: 5, past: { n: 35, win: 37.1, avgR: 0.27 }, news: null, ...o });
    let answer = { busy: true, ready: [idea("XAUUSD", 300)] };
    let calls = 0;
    const make = () => createEngine({ store: x.store, log: createTriggerLog(x.store.logDir, { now: () => x.clock.t }), getChain: async () => null, marketFromChain, quoteFromChain: contractQuote, fetchImpl: x.fetchImpl, now: () => x.clock.t, getPlaybook: async () => (calls++, answer) });
    const engine = make();
    engine.setTelegram({ token: TOKEN, chatId: "42" });
    expect((await engine.playbookTick()).reason).toBe("copying");
    expect(x.sent.splice(0)).toHaveLength(1); // a favourite is announced while the other pairs are still being copied
    answer = { busy: false, problem: null, checked: 30, ready: [idea("EURUSD", 300, { news: { at: OPEN + 1800_000, title: "CPI m/m" } }), idea("GBPUSD", 3600)] };
    await engine.playbookTick(); // the same candle again, now that the copy is done
    expect(x.sent).toHaveLength(1);
    const { text } = x.sent[0].body;
    for (const part of ["EURUSD buy, Unicorn", "Buy limit 1.10000", "cancel at", "Stop 1.09900 (10 pips)", "Half out 1.10100 · Rest out 1.10300 (3R)", "Strength Medium · Trend 1H up, 4H down", "Risk $1.00 at 0.01 lots", "35 past trades, 37.1% won, average +0.27R", "Stand aside: US news at"]) expect(text).toContain(part);
    expect((await engine.playbookTick()).ran).toBe(false); // one look per candle
    x.clock.t += 5 * 60_000;
    await engine.playbookTick();
    expect(x.sent).toHaveLength(1);
    answer = { busy: false, problem: "mt5-closed", checked: 30, ready: [] };
    x.clock.t += 5 * 60_000;
    await engine.playbookTick();
    expect(engine.status().playbook.error).toContain("MetaTrader 5 is closed");
    const before = calls;
    x.clock.t = Date.parse("2026-12-26T10:00:00Z"); // Saturday
    expect((await engine.playbookTick()).ran).toBe(false);
    expect(calls).toBe(before);
  });
});

describe("fair value gap entries", () => {
  it("tells about a starred pair once it can be entered, with a chart, and never twice", async () => {
    const x = setup();
    const at = OPEN / 1000 - 300;
    const idea = (sym, o) => ({ sym, strat: "Unicorn", side: 1, status: "PENDING", at, order: "market", entry: 1.1, stop: 1.099, tp1: 1.101, tp2: 1.103, rr: 3, pips: 10, pip_usd: 10, strength: { word: "Medium", h1: 1, h4: -1 }, ends: null, filled: null, gap: [1.098, 1.0995], fav: true, why: "gap", digits: 5, past: null, news: null, ...o });
    let ready = [
      idea("EURUSD"),
      idea("USDCAD", { fav: false }), // not starred: only the general message
      idea("USDCHF", { fav: false, strat: "FVG Intraday" }), // our own setups: starred pairs only
      idea("USDCHF", { fav: false, strat: "Sweep Breaker Block" }),
      idea("USDJPY", { fav: false, strat: "Key Level Reversal", gap: null, level: [1.098, 1.099] }),
      idea("XAUUSD", { strat: "Key Level Reversal", gap: null, level: [1.098, 1.098] }),
      idea("GBPUSD", { order: "limit", ends: OPEN / 1000 + 3600 }),
    ];
    const drawCharts = vi.fn(async (charts) => charts.map(() => new Uint8Array([1])));
    const bars = [{ time: at - 300, open: 1.1, high: 1.1, low: 1.1, close: 1.1 }, { time: at, open: 1.1, high: 1.1, low: 1.1, close: 1.1 }];
    const engine = createEngine({ store: x.store, log: createTriggerLog(x.store.logDir, { now: () => x.clock.t }), getChain: async () => null, marketFromChain, quoteFromChain: contractQuote, fetchImpl: x.fetchImpl, now: () => x.clock.t, getPlaybook: async () => ({ busy: false, problem: null, checked: 30, ready }), getForexCandles: async () => bars, drawCharts });
    engine.setTelegram({ token: TOKEN, chatId: "42" });
    engine.setHub({ pictures: true });
    const types = (r) => r.fired.map((e) => `${e.type} ${e.symbol}`);
    const first = await engine.playbookTick();
    expect(types(first)).toEqual(["scan_fvg EURUSD", "scan_playbook USDCAD", "scan_fvg XAUUSD", "scan_playbook GBPUSD"]);
    expect(first.fired[0].message).toMatch(/^Good to enter now\nBuy now, near 1\.10000/);
    expect(drawCharts).toHaveBeenCalledTimes(2);
    expect(drawCharts.mock.calls[1][0][0].lines.map((l) => l.label)).toEqual(["Entry", "Stop", "Half out", "Rest out", "Level bottom"]);
    expect(drawCharts.mock.calls[0][0][0]).toMatchObject({ symbol: "EURUSD", digits: 5, markers: [{ text: "Buy" }] });
    // The next candle fills all of them: only the order that waited is news.
    x.clock.t += 5 * 60_000;
    ready = ready.map((s) => ({ ...s, status: "OPEN", ends: null, filled: OPEN / 1000 }));
    const second = await engine.playbookTick();
    expect(types(second)).toEqual(["scan_fvg GBPUSD"]);
    expect(second.fired[0].message).toMatch(/^Entry reached at \d\d:\d\d: the trade is active\nBuy limit 1\.10000/);
    x.clock.t += 5 * 60_000;
    expect((await engine.playbookTick()).fired).toEqual([]);
  });
});

describe("background engine", () => {
  it("fires a crossing to Telegram and the webhook while the browser is closed, and logs it", async () => {
    const { engine, clock, spot, sent } = setup();
    engine.setTelegram({ token: TOKEN, chatId: "-1001234567890" });
    engine.syncAlerts({ rules: [RULE], channels: { webhook: true, webhookUrl: "https://discord.com/api/webhooks/1/abc" }, heartbeat: false });
    expect((await engine.tick()).events).toBe(0);
    clock.t += 30_000;
    spot.NIFTY = 25010;
    const r = await engine.tick();
    expect(r.events).toBe(1);
    expect(sent.map((s) => new URL(s.url).host).sort()).toEqual(["api.telegram.org", "discord.com"]);
    expect(sent.find((s) => s.url.includes("telegram")).body.text).toContain("NIFTY crossed above 25,000");
    const { entries } = await engine.readLog({ since: 0 });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "alert", ruleId: "p", delivery: { telegram: "sent", webhook: "sent" }, browserOpen: false });
  });

  it("leaves the webhook to an open browser but still sends Telegram", async () => {
    const { engine, clock, spot, sent } = setup();
    engine.setTelegram({ token: TOKEN, chatId: "42" });
    engine.syncAlerts({ rules: [RULE], channels: { webhook: true, webhookUrl: "https://hooks.example.com/a" } });
    await engine.tick();
    clock.t += 30_000;
    spot.NIFTY = 25010;
    await engine.tick();
    expect(sent.map((s) => new URL(s.url).host)).toEqual(["api.telegram.org"]);
    const { entries } = await engine.readLog({});
    expect(entries[0].delivery).toEqual({ telegram: "sent", webhook: "browser" });
    // Once the browser has been quiet for BROWSER_IDLE_MS it counts as closed.
    expect(engine.status().alerts.browserOpen).toBe(true);
    clock.t += BROWSER_IDLE_MS;
    expect(engine.status().alerts.browserOpen).toBe(false);
  });

  it("does nothing outside market hours, on holidays, or when switched off", async () => {
    const a = setup();
    a.engine.syncAlerts({ rules: [RULE] });
    a.clock.t = Date.parse("2026-12-17T11:00:00Z"); // 16:30 IST
    expect(await a.engine.tick()).toMatchObject({ ran: false });
    const b = setup({ holidays: ["2026-12-17"] });
    expect(await b.engine.tick()).toEqual({ ran: false, reason: "idle" }); // nothing to watch: no upstream call
    b.engine.syncAlerts({ rules: [RULE] });
    expect(await b.engine.tick()).toEqual({ ran: false, reason: "Exchange holiday" });
    const c = setup();
    c.engine.setEnabled(false);
    c.engine.stop();
    expect(await c.engine.tick()).toEqual({ ran: false, reason: "off" });
    expect(c.engine.status().enabled).toBe(false);
  });

  it("keeps the chosen live source over a restart, and refuses an unknown one", () => {
    const { engine, store } = setup();
    expect(engine.liveSource()).toBe("auto");
    expect(engine.setSource({ live: "kitecli" }).liveSource).toBe("kitecli");
    expect(() => engine.setSource({ live: "evil" })).toThrow(/live must be one of/);
    expect(createEngine({ store, log: createTriggerLog(store.logDir), getChain: async () => null, marketFromChain, quoteFromChain: contractQuote }).liveSource()).toBe("kitecli");
  });

  it("never returns the token in status, and keeps it only in the 0600 secrets file", () => {
    const { engine, store } = setup();
    const st = engine.setTelegram({ token: TOKEN, chatId: "-1001234567890" });
    expect(st.telegram).toEqual({ configured: true, chat: "…7890", chats: [{ label: "…7890", kind: "group", on: true }], bots: [{ id: "main", name: "Main bot", botId: "123456789", chats: [{ label: "…7890", kind: "group", on: true }] }] });
    expect(JSON.stringify(engine.status())).not.toContain(TOKEN.split(":")[1]);
    expect(readFileSync(store.secretsFile, "utf8")).toContain(TOKEN);
    expect(() => engine.setTelegram({ token: "bad", chatId: "1" })).toThrow(/bot token/);
    expect(engine.setTelegram({ clear: true }).telegram).toEqual({ configured: false });
  });

  it("fills a paper stop once, only while the Paper page is closed, and survives a restart", async () => {
    const { engine, ce, make } = setup();
    const position = { key: "NIFTY|2026-12-23|25000|CE", symbol: "NIFTY", expiry: "2026-12-23", strike: 25000, type: "CE", netLots: 1, lotSize: 75, avgPrice: 100, sl: 80 };
    engine.syncPaper({ active: true, positions: [position] });
    ce.v = 75;
    expect((await engine.tick()).fills).toBe(0); // the page is open: the browser fills it
    engine.syncPaper({ active: false, positions: [position] });
    const r = await engine.tick();
    expect(r.fills).toBe(1);
    expect(await engine.tick()).toEqual({ ran: false, reason: "idle" }); // the filled position is no longer watched
    // A restarted proxy still holds the pending fill and hands it over.
    const again = make();
    const reply = again.syncPaper({ active: true, positions: [position] });
    expect(reply.pendingFills).toHaveLength(1);
    expect(reply.pendingFills[0]).toMatchObject({ kind: "sl", origin: "server", price: 74.6 });
    const ack = again.syncPaper({ active: true, positions: [], ackFillIds: [reply.pendingFills[0].id] });
    expect(ack.pendingFills).toHaveLength(0);
    const log = await again.readLog({});
    expect(log.entries.map((e) => e.kind)).toEqual(["paper"]);
  });
});

describe("engine routes", () => {
  it("routes, validates and checks methods", async () => {
    const { engine } = setup();
    const p = new URLSearchParams();
    expect((await handleEngineRoute(engine, { method: "GET", route: "status", params: p })).status).toBe(200);
    expect((await handleEngineRoute(engine, { method: "GET", route: "alerts", params: p })).status).toBe(405);
    expect((await handleEngineRoute(engine, { method: "POST", route: "alerts", params: p, body: { rules: "x" } }))).toMatchObject({ status: 400, body: { code: "INVALID" } });
    expect((await handleEngineRoute(engine, { method: "GET", route: "log", params: new URLSearchParams("since=-1") })).status).toBe(400);
    expect((await handleEngineRoute(engine, { method: "GET", route: "nope", params: p })).status).toBe(404);
    expect((await handleEngineRoute(null, { method: "GET", route: "status", params: p })).body.code).toBe("ENGINE_OFF");
    const tg = await handleEngineRoute(engine, { method: "POST", route: "telegram/test", params: p, body: {} });
    expect(tg.body.data).toEqual({ ok: false, error: "Save a bot token and chat id first." });
  });
});

const titles = (sent) => sent.map((s) => s.body.text.split(/ · |\n/)[0]);

describe("scanner alerts", () => {
  const DAY = "2026-12-17";
  const t0 = Date.parse(`${DAY}T09:15:00+05:30`) / 1000;
  const c = (time, close, low = close, high = close) => ({ time, open: close, high, low, close, volume: 100_000 });
  const BODY = { r1r3: true, fire: false, level: "r2", require: false, symbols: ["AAA"], sectors: { AAA: "IT" } };

  function scanSetup(over = {}) {
    const x = setup();
    const five = [121, 121, 122, 122, 123, 124].map((p, i) => c(t0 + i * 300, p, p - 1, p));
    const getCandles = vi.fn(async (_s, interval) => (interval === "D" ? [c(t0 - 86400, 100, 90, 110)] : five));
    const engine = createEngine({
      store: x.store, log: createTriggerLog(x.store.logDir, { now: () => x.clock.t }), getChain: async () => null, getHolidays: async () => [],
      marketFromChain, quoteFromChain: contractQuote, getCandles, fetchImpl: x.fetchImpl, now: () => x.clock.t, ...over,
    });
    engine.setTelegram({ token: TOKEN, chatId: "42" });
    x.clock.t = (t0 + 31 * 60) * 1000; // 09:46
    return { ...x, engine, getCandles, five };
  }

  it("sends the alert without formatting when Telegram refuses the formatted one", async () => {
    const bodies = [];
    const fetchImpl = async (_url, init) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return body.parse_mode ? new Response(JSON.stringify({ ok: false, description: "Bad Request: can't parse entities" }), { status: 400 }) : new Response(JSON.stringify({ ok: true }));
    };
    const { engine } = scanSetup({ fetchImpl });
    expect((await engine.testTelegram()).ok).toBe(true);
    expect(bodies.map((b) => [b.parse_mode, b.text.split(" · ")[0]])).toEqual([["HTML", "<b>Option Hub test</b>"], [undefined, "Option Hub test"]]);
  });

  it("is off until switched on, then sends each signal once, also after a restart", async () => {
    const { engine, sent, clock, getCandles, make } = scanSetup();
    expect((await engine.scanTick()).ran).toBe(false);
    expect(getCandles).not.toHaveBeenCalled();
    engine.setScanners(BODY);
    expect((await engine.scanTick()).ran).toBe(true);
    expect(titles(sent)).toEqual(["R1 to R3 breakout: the 09:30 list", "R1 to R3 breakout: 1 new signal"]);
    expect(sent[1].body.text).toContain("AAA Buy 124.00 at 09:45");
    expect(await engine.scanTick()).toMatchObject({ ran: false, reason: "waiting" }); // same candle
    clock.t += 300_000;
    await engine.scanTick();
    expect(titles(sent).filter((t) => t.includes("signal"))).toHaveLength(1);
    expect(make().status().scanners).toMatchObject({ r1r3: true, symbols: 1 });
  });

  it("trades a signal on paper: one lot of the nearest option, with no message of its own", async () => {
    const quote = (v) => ({ bidPrice: v, askPrice: v, ltp: v, volume: 5 });
    const { engine, sent } = scanSetup({
      getChain: async () => ({ spot: 124, stale: false, chain: [120, 125].map((strikePrice) => ({ strikePrice, ce: quote(4), pe: quote(3) })) }),
      getOptionDay: async () => [{ expiry: "2026-12-29", strike: 125, type: "CE" }],
      getLotSize: async () => 500,
    });
    engine.setScanners(BODY);
    await engine.scanTick();
    const get = () => handleEngineRoute(engine, { method: "GET", route: "option-trades", params: new URLSearchParams("days=7") });
    await vi.waitFor(async () => expect((await get()).body.data.rows).toMatchObject([{ symbol: "AAA", type: "CE", strike: 125, lot: 500, entry: 4, stop: 3.8, status: "open" }]));
    expect(titles(sent).filter((t) => /paper/i.test(t))).toEqual([]);
    const post = (body) => handleEngineRoute(engine, { method: "POST", route: "option-trades", params: new URLSearchParams(), body });
    expect((await post({ on: false })).body.data.on).toBe(false);
    expect((await post({})).status).toBe(400);
  });

  it("does not send signals that are already old when it starts", async () => {
    const { engine, sent, clock } = scanSetup();
    clock.t = (t0 + 90 * 60) * 1000;
    engine.setScanners(BODY);
    expect((await engine.scanTick()).ran).toBe(true);
    expect(titles(sent).filter((t) => /signal|Follow/.test(t))).toEqual([]);
  });

  it("puts chart pictures over signals and results when switched on, and falls back to the text", async () => {
    const calls = [];
    let refuse = false;
    const fetchImpl = async (url, init) => {
      const method = String(url).split("/").at(-1);
      calls.push({ method, body: seen(method === "sendMessage" ? JSON.parse(init.body) : Object.fromEntries(init.body)) });
      return refuse && method !== "sendMessage" ? { ok: false, status: 400, json: async () => ({ ok: false, description: "PHOTO_INVALID" }) } : { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    const drawCharts = vi.fn(async (charts) => charts.map(() => new Uint8Array([1])));
    const start = (over = {}) => {
      calls.length = 0;
      const x = scanSetup({ fetchImpl, drawCharts, ...over });
      x.engine.setScanners(BODY);
      return x;
    };
    const signal = () => calls.filter((x) => (x.body.text ?? x.body.caption).includes("new signal"));

    await start().engine.scanTick(); // off to begin with
    expect(drawCharts).not.toHaveBeenCalled();
    expect(signal().map((x) => x.method)).toEqual(["sendMessage"]);

    const x = start();
    x.engine.setHub({ pictures: true });
    await x.engine.scanTick();
    expect(calls.map((y) => y.method)).toEqual(["sendPhoto", "sendPhoto"]); // the list and the signal
    expect(signal()[0].body.caption).toContain("AAA Buy 124.00 at 09:45");
    const [listed] = drawCharts.mock.calls[0][0];
    expect(listed).toMatchObject({ symbol: "AAA", detail: expect.stringContaining("AAA 124.00") });
    const [chart] = drawCharts.mock.calls[1][0];
    expect(chart).toMatchObject({ symbol: "AAA", title: "R1 to R3 breakout, signal at 09:45", markers: [{ text: "Buy", time: t0 + 1500 + 19_800 }] });
    expect(chart.lines.map((l) => [l.label, l.price])).toEqual([["Entry", 124], ["Stop", 121], ["R2", 120], ["R3", 140]]);
    x.five.push(c(t0 + 1800, 141, 125, 141));
    x.clock.t += 300_000;
    await x.engine.scanTick();
    expect(calls.find((y) => y.body.caption?.includes("AAA R3 reached"))?.method).toBe("sendPhoto");

    const L = { r2: 120, r3: 140, s1: 90, s2: 85, s3: 80 };
    const waiting = { symbol: "BBB", scanner: "fire", levels: L, signalAt: null, partialAt: null, endedAt: null, exit: null, entry: null, stop: null };
    const plain = chartOf(waiting, { detail: "", bars: [c(t0, 100, 99, 100)], day: "2026-12-24", nowSec: t0 + 600 });
    expect([plain.title, plain.markers, plain.lines.map((l) => l.label)]).toEqual(["Fire and Forget, on the list, no signal yet", [], ["S1", "S2", "S3"]]);

    refuse = true; // Telegram refuses the picture
    const no = start();
    no.engine.setHub({ pictures: true });
    await no.engine.scanTick();
    expect(signal().map((y) => y.method)).toEqual(["sendPhoto", "sendMessage"]);
    expect(no.engine.status().hub.pictureError).toContain("PHOTO_INVALID");

    refuse = false; // the chart cannot be drawn
    const broken = start({ drawCharts: async () => { throw new Error("no browser"); } });
    broken.engine.setHub({ pictures: true });
    await broken.engine.scanTick();
    expect(signal().map((y) => y.method)).toEqual(["sendMessage"]);
    expect(broken.engine.status().hub.pictureError).toBe("no browser");
  });

  it("records every scan, and completes the day with candles that come after the close", async () => {
    const save = vi.fn(async () => undefined);
    const { engine, clock, five } = scanSetup({ recorder: { save, flush: async () => undefined, status: () => ({ configured: true }), read: async () => ({}) } });
    engine.setScanners(BODY);
    await engine.scanTick();
    expect(save.mock.calls[0][0]).toMatchObject({ day: DAY, scanner: "r1r3", level: "r2", complete: false, rows: [{ symbol: "AAA", entry: 124 }] });
    clock.t = (t0 + 373 * 60) * 1000; // 15:28, the feed is behind
    await engine.scanTick();
    expect(save.mock.calls.at(-1)[0].complete).toBe(false);
    for (let i = 6; i < 72; i++) five.push(c(t0 + i * 300, 124));
    clock.t = (t0 + 384 * 60) * 1000; // 15:39
    await engine.scanTick();
    expect(save.mock.calls.at(-1)[0].complete).toBe(true);
    const n = save.mock.calls.length;
    clock.t += 300_000;
    await engine.scanTick();
    expect(save).toHaveBeenCalledTimes(n);
  });

  it("rejects bad settings", async () => {
    const { engine } = scanSetup();
    for (const bad of [null, { ...BODY, level: "r9" }, { ...BODY, symbols: ["../x"] }, { ...BODY, symbols: new Array(251).fill("A") }, { ...BODY, fire: "yes" }]) {
      const out = await handleEngineRoute(engine, { method: "POST", route: "scanners", params: new URLSearchParams(), body: bad });
      expect(out.status).toBe(400);
    }
  });

  it("follows a signal to R3, sums up the day once, and says when prices stop", async () => {
    const { engine, sent, clock, getCandles, five } = scanSetup();
    engine.setScanners(BODY);
    await engine.scanTick(); // signal at 124; R3 of 110/90/100 is 140
    five.push(c(t0 + 1800, 141, 125, 141));
    clock.t += 300_000;
    await engine.scanTick();
    expect(sent.at(-2).body.text).toContain("AAA R3 reached\nPrice 140.00 · Signal 124.00\nMove since +12.9%");
    expect(sent.at(-1).body.text).toMatch(/^R1 to R3 breakout: update 09:50[^]*1 running, 0 watching[^]*AAA 141.00/);
    for (let i = 7; i < 72; i++) five.push(c(t0 + i * 300, 141));
    clock.t = (t0 + 361 * 60) * 1000; // 15:16
    await engine.scanTick();
    clock.t += 300_000;
    await engine.scanTick();
    const days = sent.filter((s) => s.body.text.includes("day complete"));
    expect(days).toHaveLength(1);
    expect(days[0].body.text).toContain("1 signal: 1 at target");

    const dead = scanSetup();
    dead.engine.setScanners(BODY);
    dead.clock.t = (t0 + 90 * 60) * 1000; // 10:45, newest candle 09:45
    await dead.engine.scanTick();
    expect(titles(dead.sent)).toContain("Scanner prices have stopped");
    expect(getCandles).toHaveBeenCalled();
  });

  it("sends only the types and chats that are on, and rejects unknown settings", async () => {
    const { engine, sent, make } = scanSetup();
    engine.setTelegram({ token: TOKEN, chatId: "42, -1005" });
    engine.setHub({ chats: [true, false], types: { r1r3_list: { telegram: false, webhook: false } } });
    engine.setScanners(BODY);
    await engine.scanTick();
    expect(sent.map((s) => s.body.chat_id)).toEqual(["42"]);
    expect(titles(sent)).toEqual(["R1 to R3 breakout: 1 new signal"]);
    expect(make().status().hub.types.r1r3_list.telegram).toBe(false);
    for (const body of [null, { types: { nope: {} } }, { scans: { r1r3: { every: 7 } } }, { scans: { r1r3: { startAt: "09:25" } } }, { scans: { fire: { startAt: "09:30" } } }, { scans: { r1r3: { startAt: "09:32" } } }, { scans: { nope: {} } }, { eveningAt: "09:00" }, { chats: [true] }, { rotation: "yes" }]) {
      expect((await handleEngineRoute(engine, { method: "POST", route: "hub", params: new URLSearchParams(), body })).status).toBe(400);
    }
  });

  it("starts each scanner at its own time and updates as often as asked", async () => {
    const { engine, sent, clock, five } = scanSetup();
    for (let i = 6; i < 30; i++) five.push(c(t0 + i * 300, 124));
    engine.setHub({ scans: { r1r3: { startAt: "09:45", every: 15 } } });
    engine.setScanners({ ...BODY, fire: true });
    clock.t = (t0 + 29 * 60) * 1000; // 09:44
    expect(await engine.scanTick()).toMatchObject({ ran: false, reason: "waiting" });
    for (let m = 31; m <= 71; m += 5) {
      clock.t = (t0 + m * 60) * 1000; // 09:46 to 10:26
      await engine.scanTick();
    }
    const own = titles(sent).filter((t) => t.startsWith("R1 to R3"));
    expect(own.filter((t) => /list|update/.test(t))).toEqual(["R1 to R3 breakout: the 09:45 list", "R1 to R3 breakout: update 10:00", "R1 to R3 breakout: update 10:15"]);
    expect(titles(sent).filter((t) => t.startsWith("Fire and Forget"))).toEqual(["Fire and Forget: the 10:15 list"]); // not before its first hour
  });

  it("keeps the choices made before the scanners had their own messages", () => {
    const off = { telegram: false, webhook: false };
    const hub = mergeHub({ types: { list: off, watch: off, trades: off, evening: off }, watchEvery: 60, tradesEvery: 30, eveningAt: "19:00" });
    expect(hub.types).toMatchObject({ r1r3_list: off, fire_list: off, r1r3_update: off, evening: off, fire_signals: { telegram: true, webhook: true } });
    expect(hub).toMatchObject({ eveningAt: "19:00", scans: { r1r3: { startAt: "09:30", every: 5 }, fire: { startAt: "10:15", every: 5 } } });
    expect(hub).not.toHaveProperty("watchEvery");
    expect(mergeHub({ types: { r1r3_list: off, list: { telegram: true, webhook: true } } }).types.r1r3_list).toEqual(off);
  });

  it("takes today's F&O list once a day, and not one that cannot be right", async () => {
    let list = ["AAA", "BBB"];
    const getStocks = vi.fn(async () => list);
    const candles = { due: () => false, status: () => ({ configured: true }), live: vi.fn(async () => 1), fill: vi.fn(), read: async () => new Map() };
    const { engine, clock } = scanSetup({ candles, getStocks });
    engine.setScanners(BODY);
    await engine.candleTick();
    expect(engine.status().scanners.symbols).toBe(1);
    list = Array.from({ length: 200 }, (_, i) => `S${i}`);
    await engine.candleTick();
    expect(getStocks).toHaveBeenCalledTimes(1);
    clock.t += 86_400_000;
    await engine.candleTick();
    expect(engine.status().scanners.symbols).toBe(200);
  });

  it("scans stored candles, and downloads only what the database lacks", async () => {
    const stored = { D: [c(t0 - 86400, 100, 90, 110)], 5: [c(t0 - 63_000, 100), ...[121, 121, 122, 122, 123, 124].map((p, i) => c(t0 + i * 300, p, p - 1, p))] };
    const candles = { due: () => false, status: () => ({ configured: true }), live: vi.fn(async () => 1), fill: vi.fn(), read: vi.fn(async (_s, interval) => new Map([["AAA", stored[interval]], ["NIFTY", stored[interval]]])) };
    const { engine, sent, getCandles, clock } = scanSetup({ candles });
    engine.setScanners(BODY);
    await engine.scanTick();
    expect(candles.live).toHaveBeenCalledTimes(1);
    expect(getCandles).not.toHaveBeenCalled();
    expect(titles(sent)).toContain("R1 to R3 breakout: 1 new signal");
    await engine.candleTick(); // same candle: not read twice
    expect(candles.live).toHaveBeenCalledTimes(1);
    stored.D = [c(t0 - 3 * 86400, 100, 90, 110)]; // the job has not run: last session missing
    const late = scanSetup({ candles });
    late.engine.setScanners(BODY);
    await late.engine.scanTick();
    expect(late.getCandles.mock.calls.map((x) => x[1])).toEqual(["D", "D"]);
    // Yahoo answers with today's candle and without the last session: asked for again on the next scan.
    const gap = scanSetup({ candles, getCandles: async () => [c(t0 - 3 * 86400, 100, 90, 110), c(t0, 121)] });
    gap.engine.setScanners(BODY);
    await gap.engine.scanTick();
    const reads = () => candles.read.mock.calls.filter((x) => x[1] === "D").length;
    const before = reads();
    stored.D = [c(t0 - 86400, 100, 90, 110)];
    gap.clock.t += 300_000;
    await gap.engine.scanTick();
    expect(reads()).toBe(before + 1);
    gap.clock.t += 300_000;
    await gap.engine.scanTick();
    expect(reads()).toBe(before + 1); // complete now
    candles.read.mockRejectedValue(new Error("down")); // database stopped: the scan still runs
    clock.t += 300_000;
    expect((await engine.scanTick()).ran).toBe(true);
    const q = new URLSearchParams({ symbols: "AAA", interval: "5", from: DAY, to: DAY });
    expect((await handleEngineRoute(engine, { method: "GET", route: "candles", params: q })).status).toBe(503);
    q.set("symbols", "a'b");
    expect((await handleEngineRoute(engine, { method: "GET", route: "candles", params: q })).status).toBe(400);
  });

  it("names the option, and tells once that it is above its own R1", async () => {
    const { engine, sent, clock, five } = scanSetup({
      getOptionDay: async () => [{ expiry: "2026-12-29", strike: 125, type: "CE", high: 6, low: 4, close: 5, volume: 9 }],
      getChain: async (symbol, expiry) => ({ symbol, expiry, spot: 124, stale: false, chain: [{ strikePrice: 125, ce: leg(6.5), pe: leg(1) }] }),
    });
    const raw = sentRaw;
    raw.length = 0;
    engine.setScanners(BODY);
    await engine.scanTick();
    expect(sent.find((s) => s.body.text.includes("new signal")).body.text).toContain("Option 125 CE 29 Dec");
    expect(raw.find((x) => x.includes("new signal"))).toContain('<a href="https://www.tradingview.com/chart/?symbol=NSE%3AAAA261229C125&amp;interval=15">');
    expect(sent.at(-1).body.text).toContain("AAA Option above its R1\nLast 6.50 · R1 6.00 · Option 125 CE 29 Dec");
    five.push(c(t0 + 1800, 125));
    clock.t += 300_000;
    await engine.scanTick();
    expect(sent.filter((s) => s.body.text.includes("Option levels"))).toHaveLength(1);
  });

  it("sends one evening message with rotation and the finished backtests", async () => {
    const names = ["A1", "A2", "A3", "B1", "B2", "B3"];
    const history = (s) => {
      const out = [];
      for (let d = 420, p = 100; d >= 0; d--) {
        const time = t0 - d * 86400;
        if ([0, 6].includes(new Date(time * 1000).getUTCDay())) continue;
        p *= 1 + (s[0] === "A" ? 0.001 : s[0] === "B" ? -0.001 : 0);
        out.push(c(time, p));
      }
      return out;
    };
    const { engine, sent, clock } = scanSetup({ getCandles: async (s) => history(s) });
    engine.setScanners({ ...BODY, r1r3: false, symbols: names, sectors: Object.fromEntries(names.map((n) => [n, n[0] === "A" ? "Alpha" : "Beta"])) });
    engine.addBacktest({ title: "NIFTY EMA cross", summary: "10 trades, net +₹500" });
    expect((await engine.eveningTick()).ran).toBe(false); // morning
    clock.t = Date.parse(`${DAY}T18:31:00+05:30`);
    await engine.eveningTick();
    clock.t += 600_000;
    await engine.eveningTick();
    expect(sent).toHaveLength(1);
    expect(sent[0].body.text).toMatch(/Evening update[^]*Strongest: Alpha[^]*NIFTY EMA cross: 10 trades/);
  });
});

describe("alerts on portfolio stocks", () => {
  it("sends its own message type to its own bot, once per crossing, and only in trading time", async () => {
    const x = setup();
    x.store.setSecrets({ telegramToken: TOKEN, telegramChats: [{ id: "42", on: true }] });
    let last = 101;
    const bar = (day, close) => ({ time: Date.parse(`${day}T10:00:00+05:30`) / 1000, open: close, high: close, low: close, close, volume: 1 });
    const engine = createEngine({
      store: x.store, log: createTriggerLog(x.store.logDir, { now: () => x.clock.t }), getHolidays: async () => [], fetchImpl: x.fetchImpl, now: () => x.clock.t,
      getCandles: async (_s, interval) => (interval === "D" ? [bar("2026-12-16", 95)] : [bar("2026-12-17", last)]),
    });
    engine.setStockAlerts({ alerts: [{ id: "a", symbol: "INFY", kind: "above", value: 100 }] });
    expect((await engine.stockTick()).fired).toHaveLength(1);
    expect(x.sent[0].body.text).toContain("INFY is at ₹101.00 (+6.32% today)");
    expect(engine.status().stocks.hits).toEqual({ a: "2026-12-17" });
    x.clock.t += 5 * 60_000;
    expect((await engine.stockTick()).fired).toEqual([]);
    expect(await engine.stockTick()).toEqual({ ran: false, reason: "waiting" });
    engine.setHub({ types: { portfolio: { telegram: false, webhook: false } } });
    engine.setStockAlerts({ alerts: [{ id: "a", symbol: "INFY", kind: "above", value: 90 }] });
    await engine.stockTick();
    expect(x.sent).toHaveLength(1);
    x.clock.t = Date.parse("2026-12-17T14:00:00Z");
    expect(await engine.stockTick()).toEqual({ ran: false, reason: "waiting" });
    expect(() => engine.setStockAlerts({ alerts: [{ id: "b" }] })).toThrow();
  });
});
