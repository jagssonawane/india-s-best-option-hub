import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { KITE_CLI, kiteFetch } from "../brokers/zerodhaClient.mjs";
import { fetchOptionChains } from "../brokers/zerodha.mjs";
import { createFeed } from "../brokers/zerodhaFeed.mjs";
import { createKiteService, errorAnswer, readArgs } from "./service.mjs";

// A stand-in for the `kite` program: answers by what the session file says, and writes down each call.
const dir = mkdtempSync(join(tmpdir(), "kite-"));
const [bin, config, calls] = ["kite", "config.json", "calls"].map((f) => join(dir, f));
writeFileSync(bin, `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("kite 9.9.9"); process.exit(); }
fs.appendFileSync(${JSON.stringify(calls)}, args.join(" ") + "\\n");
const state = fs.readFileSync(${JSON.stringify(config)}, "utf8");
if (state === "limited") {
  console.log(JSON.stringify({ error: { message: "Too many requests (NetworkException, HTTP 429)", type: "NetworkException" }, ok: false }, null, 2));
  process.exit(1);
}
if (state !== "good") {
  console.log(JSON.stringify({ error: { message: "session expired; run \`kite auth login\`", type: "Error" }, ok: false }, null, 2));
  process.exit(1);
}
if (args[1] === "stream") { console.log(JSON.stringify({ instrument_token: 256265, last_price: 100, close: 90 })); setInterval(() => {}, 1000); }
else console.log(JSON.stringify({ http_status: 200, response: { status: "success", data: { asked: args.slice(4) } } }));
`);
chmodSync(bin, 0o755);

const service = createKiteService({ bin, config, gap: () => 0 });
let port = 0;
beforeAll(async () => {
  await new Promise((r) => service.listen(0, "127.0.0.1", r));
  port = service.address().port;
  vi.stubEnv("KITE_CLI_URL", `http://127.0.0.1:${port}`);
});
afterAll(async () => {
  vi.unstubAllEnvs();
  service.closeAllConnections();
  await new Promise((r) => service.close(r));
  rmSync(dir, { recursive: true });
});
beforeEach(() => {
  writeFileSync(config, "good");
  writeFileSync(calls, "");
});
const called = async () => (await import("node:fs")).readFileSync(calls, "utf8").split("\n").filter(Boolean).length;

it("offers reads only, with checked values", () => {
  const args = (path, q = "") => readArgs(path, new URLSearchParams(q))?.args;
  expect(args("/quote", "i=NSE:NIFTY 50&i=NSE:M%26M")).toEqual(["--json", "request", "get", "/quote", "-q", "i=NSE:NIFTY 50", "-q", "i=NSE:M&M"]);
  for (const path of ["/orders/regular", "/gtt/triggers", "/session/token", "/instruments/historical/1/week", "/quote/../orders", "//evil.test"]) expect(args(path)).toBeUndefined();
  expect(args("/quote", "i=--confirm")).toBeUndefined();
  expect(args("/orders", "confirm=1")).toBeUndefined();
  expect(args("/quote", Array.from({ length: 501 }, () => "i=NSE:INFY").join("&"))).toBeUndefined();
});

it("turns the program's errors into Kite's own", () => {
  const of = (type, message) => errorAnswer(JSON.stringify({ error: { type, message } })).status;
  expect(of("MissingSession", "not logged in; run `kite auth login`")).toBe(403);
  expect(of("InputException", "Invalid token (InputException, HTTP 400)")).toBe(400);
  expect(of("NetworkException", "Too many requests (NetworkException, HTTP 429)")).toBe(429);
  expect(errorAnswer("panic").status).toBe(502);
});

it("answers the app's Zerodha code, and refuses writes, web pages and other hosts", async () => {
  expect(await kiteFetch("/orders", KITE_CLI)).toEqual({ asked: [] });
  await expect(kiteFetch("/orders/regular", KITE_CLI, { method: "POST" })).rejects.toThrow("read-only");
  const status = async (init) => (await fetch(`http://127.0.0.1:${port}/health`, init)).status;
  expect(await status({ headers: { Origin: "http://localhost:4001" } })).toBe(403);
  expect(await status({ method: "POST" })).toBe(405);
  const host = await new Promise((r) => http.get({ port, path: "/health", headers: { Host: "evil.test" } }, (res) => { res.resume(); r(res.statusCode); }));
  expect(host).toBe(403);
});

it("asks Kite once after a session ended, and again after a new login", async () => {
  writeFileSync(config, "expired");
  await expect(kiteFetch("/trades", KITE_CLI)).rejects.toMatchObject({ code: "UPSTREAM_AUTH", message: expect.stringContaining("kite auth login") });
  await expect(kiteFetch("/trades", KITE_CLI)).rejects.toMatchObject({ code: "UPSTREAM_AUTH" });
  expect(await called()).toBe(1);
  const health = async () => (await fetch(`http://127.0.0.1:${port}/health`)).json();
  expect(await health()).toMatchObject({ version: "9.9.9", session: { state: "signed-out" } });
  writeFileSync(config, "good");
  expect(await health()).toMatchObject({ session: { state: "ready" } });
});

/** A service with its own clock; the fake kite answers with a refusal while the session file says so. */
async function withService(options, job) {
  const s = createKiteService({ bin, config, gap: () => 0, ...options });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const get = async (path) => {
    const r = await fetch(`http://127.0.0.1:${s.address().port}${path}`);
    return { status: r.status, body: await r.json() };
  };
  try { await job(get); } finally {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
}

it("asks Kite once for the same thing: often enough in the session, hardly ever outside it", async () => {
  let t = Date.parse("2026-12-28T10:00:00+05:30"); // a Monday
  await withService({ now: () => t }, async (get) => {
    const quote = () => get("/kite/quote?i=NSE:INFY");
    await Promise.all([quote(), quote(), quote()]);
    expect(await called()).toBe(1);
    t += 7_000;
    await quote();
    expect(await called()).toBe(1);
    t += 9_000;
    await quote();
    expect(await called()).toBe(2);
    t = Date.parse("2026-12-28T18:00:00+05:30");
    await quote();
    t += 20 * 60_000;
    await quote();
    expect(await called()).toBe(3);
    t = Date.parse("2026-12-29T09:00:00+05:30");
    await quote();
    expect(await called()).toBe(4);
  });
});

it("leaves a pause between two requests and turns callers away when too many wait", async () => {
  await withService({ gap: () => 150 }, async (get) => {
    const start = Date.now();
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => get(`/kite/quote?i=NSE:S${i}`)));
    const ok = all.filter((r) => r.status === 200).length;
    expect(ok).toBe(await called());
    expect(all.filter((r) => r.status === 429)).toHaveLength(12 - ok);
    expect(ok).toBeLessThan(12);
    expect(Date.now() - start).toBeGreaterThanOrEqual((ok - 1) * 150 - 20);
  });
});

it("stops at the limit of the day and starts again the next day", async () => {
  let t = Date.parse("2026-12-28T10:00:00+05:30");
  await withService({ now: () => t, dayLimit: 2 }, async (get) => {
    for (const s of ["A", "B", "C"]) await get(`/kite/quote?i=NSE:${s}`);
    expect(await called()).toBe(2);
    expect((await get("/kite/quote?i=NSE:D")).body.message).toContain("limit");
    expect((await get("/health")).body.usage).toEqual({ today: 2, limit: 2, restingUntil: null });
    t += 86_400_000;
    expect((await get("/kite/quote?i=NSE:D")).status).toBe(200);
  });
});

it("leaves Kite alone after a refusal, longer each time", async () => {
  let t = Date.parse("2026-12-28T10:00:00+05:30");
  await withService({ now: () => t }, async (get) => {
    writeFileSync(config, "limited");
    expect((await get("/kite/quote?i=NSE:A")).status).toBe(429);
    writeFileSync(config, "good");
    t += 4 * 60_000;
    expect((await get("/kite/quote?i=NSE:A")).body.message).toContain("left alone");
    expect((await get("/stream?tokens=1")).status).toBe(429);
    expect(await called()).toBe(1);
    writeFileSync(config, "limited");
    t += 2 * 60_000;
    await get("/kite/quote?i=NSE:A"); // asked again, refused again: now 10 minutes
    t += 6 * 60_000;
    await get("/kite/quote?i=NSE:A");
    expect(await called()).toBe(2);
    writeFileSync(config, "good");
    t += 5 * 60_000;
    expect((await get("/kite/quote?i=NSE:A")).status).toBe(200);
  });
});

it("says so when the service does not run", async () => {
  vi.stubEnv("KITE_CLI_URL", "http://127.0.0.1:9");
  await expect(kiteFetch("/orders", KITE_CLI)).rejects.toThrow("npm run kite");
  vi.stubEnv("KITE_CLI_URL", `http://127.0.0.1:${port}`);
});

it("streams ticks into the app's feed", async () => {
  const ticks = [];
  const states = [];
  const feed = createFeed(KITE_CLI, { onTick: (t) => ticks.push(t), onStatus: (s) => states.push(s.connected) });
  feed.subscribe([{ token: "256265", exchange: "NSE" }]);
  await vi.waitFor(() => expect(ticks[0]).toMatchObject({ token: "256265", exchange: "NSE", ltp: 100, close: 90, bid: null }), 4000);
  expect(states).toEqual([true]);
  feed.close();
});

it("reads several expiries with one quote call", async () => {
  const csv = ["instrument_token,tradingsymbol,name,expiry,strike,instrument_type,exchange,segment",
    ...["2030-01-03", "2030-01-10", "2030-01-17"].flatMap((e, i) => ["CE", "PE"].map((t) => `${i},N${i}${t},NIFTY,${e},100,${t},NFO,NFO-OPT`))].join("\n");
  const real = globalThis.fetch;
  let quotes = 0;
  vi.stubGlobal("fetch", async (url, init) => {
    if (String(url).includes("api.kite.trade/instruments/NFO")) return new Response(csv);
    if (!String(url).includes("/kite/quote?")) return real(url, init);
    quotes++;
    const data = Object.fromEntries(new URL(url).searchParams.getAll("i").map((k) => [k, { last_price: k.startsWith("NSE") ? 100 : 5 }]));
    return Response.json({ status: "success", data });
  });
  const r = await fetchOptionChains(KITE_CLI, "NIFTY", (all) => all.slice(0, 2));
  vi.unstubAllGlobals();
  expect(r).toMatchObject({ spot: 100, expiries: ["2030-01-03", "2030-01-10"] });
  expect([...r.chains.keys()]).toEqual(["2030-01-03", "2030-01-10"]);
  expect(r.chains.get("2030-01-10")["100"].pe.last_price).toBe(5);
  expect(quotes).toBe(1);
});
