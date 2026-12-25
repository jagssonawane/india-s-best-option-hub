import { afterAll, beforeAll, expect, it, vi } from "vitest";

// No real Kite calls: the instrument dump and the candles are stubbed. The TradingView port is closed.
const kite = vi.hoisted(() => ({ fetchHistorical: vi.fn() }));
vi.mock("./brokers/zerodhaInstruments.mjs", async (orig) => ({
  ...(await orig()),
  getInstrumentMaster: async () => [{ instrument_token: "738561", tradingsymbol: "RELIANCE", instrument_type: "EQ" }],
}));
vi.mock("./brokers/zerodhaData.mjs", async (orig) => ({ ...(await orig()), fetchHistorical: kite.fetchHistorical }));

for (const k of ["ZERODHA_API_KEY", "ZERODHA_ACCESS_TOKEN"]) vi.stubEnv(k, "");
vi.stubEnv("TV_SCRAPER_URL", "http://127.0.0.1:9");
const { server } = await import("../proxy-server.mjs");

let base = "";
beforeAll(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise((r) => server.close(() => r()));
});

const keys = (accessToken) => ({ "x-broker-credentials": Buffer.from(JSON.stringify({ apiKey: "k", accessToken })).toString("base64") });
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
const get = async (query, headers) => {
  const r = await fetch(`${base}/api/source-candles?symbol=RELIANCE&interval=1&fromDate=${yesterday}&${query}`, { headers });
  return { status: r.status, body: await r.json() };
};
const health = async () => (await (await fetch(`${base}/health`)).json()).upstreams;

it("serves Zerodha candles in Yahoo's columns to a caller with keys only, and tracks both sources in /health", async () => {
  const time = Math.floor(Date.now() / 60_000) * 60 - 60;
  kite.fetchHistorical.mockResolvedValueOnce({ data: [{ time, open: 1, high: 3, low: 1, close: 2, volume: 5 }] });
  const ok = await get("source=zerodha", keys("good"));
  expect(ok).toMatchObject({ status: 200, body: { source: "zerodha", data: { timestamp: [time], open: [1], high: [3], low: [1], close: [2], volume: [5] } } });
  expect(kite.fetchHistorical.mock.calls[0]).toMatchObject([{ accessToken: "good" }, { instrument: { token: "738561" }, interval: "1m" }]);
  // Another caller does not get the first one's keys.
  expect((await get("source=zerodha")).status).toBe(401);
  expect((await health()).zerodha.lastSuccess).toBeGreaterThan(0);

  kite.fetchHistorical.mockRejectedValueOnce(Object.assign(new Error("Token expired"), { code: "UPSTREAM_AUTH" }));
  expect((await get("source=zerodha", keys("old"))).status).toBe(502);
  expect((await health()).zerodha.lastError).toBe("Token expired");

  expect((await get("source=tradingview")).status).toBe(502);
  await vi.waitFor(async () => expect((await health()).tradingview.lastFailure).toBeGreaterThan(0));
  expect((await get("source=other")).status).toBe(400);
  expect((await get("source=upstox")).status).toBe(401); // another broker needs its own keys
});
