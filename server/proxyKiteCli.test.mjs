import http from "node:http";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

// The Kite CLI service is a stand-in; the instrument list is stubbed, so nothing leaves this computer.
vi.mock("./brokers/zerodhaInstruments.mjs", async (orig) => ({
  ...(await orig()),
  getInstrumentMaster: async () => [{ instrument_token: "738561", tradingsymbol: "RELIANCE", instrument_type: "EQ" }],
  optionStocks: async () => ["INFY", "TCS"],
}));
vi.stubEnv("ENGINE", "off");
let signedIn = true;
const asked = [];
const kite = http.createServer((req, res) => {
  asked.push(req.url);
  const json = (status, body) => res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
  if (req.url === "/health") return json(200, { ok: true, version: "1", session: { state: signedIn ? "ready" : "signed-out", reason: null } });
  if (!signedIn) return json(403, { status: "error", error_type: "TokenException", message: "Signed out" });
  if (req.url.includes("/historical/")) return json(200, { status: "success", data: { candles: [["2026-12-24T09:15:00+0530", 1, 3, 1, 2, 5]] } });
  if (req.url.includes("/portfolio/holdings")) return json(200, { status: "success", data: [{ tradingsymbol: "INFY", exchange: "NSE", quantity: 2, average_price: 10 }] });
  return json(200, { status: "success", data: { "NSE:INFY": { last_price: 90, net_change: 0, volume: 7, ohlc: { open: 95, high: 96, low: 89, close: 100 } } } });
});
await new Promise((r) => kite.listen(0, "127.0.0.1", r));
vi.stubEnv("KITE_CLI_URL", `http://127.0.0.1:${kite.address().port}`);
const { server } = await import("../proxy-server.mjs");

let base = "";
beforeAll(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await Promise.all([server, kite].map((s) => new Promise((r) => { s.close(r); s.closeAllConnections(); })));
});
const get = async (path, headers) => {
  const r = await fetch(`${base}${path}`, { headers });
  return { status: r.status, body: await r.json() };
};

it("serves candles, stock quotes and the sign-in state from the Kite CLI service", async () => {
  expect(await get("/api/source-candles?source=kitecli&symbol=RELIANCE&interval=5&fromDate=2026-12-24&toDate=2026-12-24")).toMatchObject({ status: 200, body: { source: "kitecli", data: { close: [2] } } });
  const quotes = (await get("/api/x/fno-quotes?live=kitecli")).body;
  expect(quotes.meta.source).toBe("kitecli");
  expect(quotes.data.stocks).toEqual([expect.objectContaining({ symbol: "INFY", ltp: 90, change: -10, changePercent: -10 })]);
  expect((await get("/api/kitecli/status")).body).toMatchObject({ running: true, session: { state: "ready" } });
  expect((await get("/health")).body.upstreams.kitecli.lastSuccess).toBeGreaterThan(0);
});

it("gives the account to the app's pages only, and refuses orders", async () => {
  const holdings = "/api/broker-proxy?broker=kitecli&endpoint=holdings";
  expect((await get(holdings)).status).toBe(401);
  expect(await get(holdings, { Origin: "http://localhost:4001" })).toMatchObject({ status: 200, body: { data: [{ tradingSymbol: "INFY", qty: 2 }] } });
  const before = asked.length;
  expect((await get("/api/broker-proxy?broker=kitecli&endpoint=place-order", { Origin: "http://localhost:4001" })).status).toBe(403);
  expect(asked.length).toBe(before);
  // A caller cannot reach the owner's sign-in by sending the same words as keys to Zerodha.
  const forged = { "x-broker-credentials": Buffer.from('{"via":"kitecli"}').toString("base64"), Origin: "http://localhost:4001" };
  expect((await get("/api/broker-proxy?broker=zerodha&endpoint=holdings", forged)).status).not.toBe(200);
  expect(asked.length).toBe(before);
});

it("reports a session that has ended", async () => {
  signedIn = false;
  expect((await get("/api/source-candles?source=kitecli&symbol=RELIANCE&interval=15&fromDate=2026-12-24&toDate=2026-12-24")).body.reason).toContain("kite auth login");
  expect((await get("/health")).body.upstreams.kitecli.lastError).toContain("Signed out");
});
