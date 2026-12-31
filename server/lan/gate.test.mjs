// @vitest-environment node
import http from "node:http";
import { globSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import WebSocket, { WebSocketServer } from "ws";
import { createGate } from "./gate.mjs";

const PASSWORD = "a long enough password";
const open = [];
const listen = (s) => new Promise((ok) => s.listen(0, "127.0.0.1", () => { open.push(s); ok(`http://127.0.0.1:${s.address().port}`); }));
let gate;
let seen;

beforeAll(async () => {
  const back = http.createServer((req, res) => { seen = req.headers; res.setHeader("Content-Type", "application/json"); res.end('{"ok":1}'); });
  new WebSocketServer({ server: back }).on("connection", (ws) => ws.on("message", (m) => ws.send(`echo ${m}`)));
  const proxy = await listen(back);
  const page = await listen(http.createServer((_q, res) => { res.setHeader("Content-Type", "text/html"); res.end("<html><head></head></html>"); }));
  gate = await listen(createGate({ password: PASSWORD, page, proxy }));
});
afterAll(() => open.forEach((s) => { s.closeAllConnections(); s.close(); }));

const login = (password, origin = gate) => fetch(`${gate}/lan-login`, { method: "POST", redirect: "manual", headers: { origin }, body: new URLSearchParams({ password }) });
const cookieOf = async () => (await login(PASSWORD)).headers.get("set-cookie").split(";")[0];

it("gives nothing without the password", async () => {
  seen = undefined;
  for (const path of ["/", "/portfolio", "/api/kitecli/status", "/health", "//api/x", "/assets/a.js"]) expect((await fetch(gate + path)).status).toBe(401);
  expect((await fetch(gate, { headers: { cookie: "optionhub_lan=9999999999999.00" } })).status).toBe(401);
  expect((await login("wrong")).status).toBe(401);
  expect((await login(PASSWORD, "http://evil.example")).status).toBe(403);
  expect(seen).toBeUndefined();
});

it("passes signed-in requests on as the site's own, without the cookie", async () => {
  const cookie = await cookieOf();
  expect(await (await fetch(gate, { headers: { cookie } })).text()).toContain('name="proxy-base"');
  expect(await (await fetch(`${gate}/api/x`, { headers: { cookie } })).json()).toEqual({ ok: 1 });
  expect(seen.origin).toBe("http://localhost:4001");
  expect(seen.cookie).toBeUndefined();
  expect((await fetch(`${gate}/api/x`, { headers: { cookie, origin: "http://evil.example" } })).status).toBe(403);
});

it("carries the live feed only for signed-in pages", async () => {
  const url = `${gate.replace("http", "ws")}/ws`;
  const answer = (headers) => new Promise((ok) => {
    const ws = new WebSocket(url, { headers });
    ws.on("open", () => ws.send("hi"));
    ws.on("message", (m) => { ok(String(m)); ws.close(); });
    ws.on("error", () => ok("refused"));
  });
  expect(await answer({ origin: gate })).toBe("refused");
  expect(await answer({ origin: gate, cookie: await cookieOf() })).toBe("echo hi");
});

it("stops guessing after ten wrong passwords and refuses a short one", async () => {
  for (let i = 0; i < 10; i++) await login("wrong");
  expect((await login(PASSWORD)).status).toBe(429);
  expect(() => createGate({ password: "short", page: gate, proxy: gate })).toThrow();
});

it("is not locked out by the page itself: its proxy calls send the cookie", () => {
  const files = globSync("src/**/*.{ts,tsx}").filter((f) => /proxyBase\(\)|PROXY_BASE/.test(readFileSync(f, "utf8")));
  expect(files.length).toBeGreaterThan(5);
  expect(files.filter((f) => /credentials: "omit"/.test(readFileSync(f, "utf8")))).toEqual([]);
});
