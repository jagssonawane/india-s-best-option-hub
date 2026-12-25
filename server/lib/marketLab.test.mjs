import { describe, expect, it, vi } from "vitest";
import { handleDesk, handleMarketLab, replayFromCandles } from "./marketLab.mjs";

const answer = (body, ok = true) => vi.fn(async () => ({ ok, text: async () => JSON.stringify(body) }));
const ask = (route, query, fetchImpl) => handleMarketLab(route, new URLSearchParams(query), { base: "http://engine", fetchImpl });

describe("swing engine routes", () => {
  it("passes a listed route through unchanged, dropping parameters it does not know", async () => {
    const data = { sym: "M&M", ltp: 1.005, meta: { asOf: 1798020570, stale: true, reason: "source not answering" } };
    const f = answer(data);
    const out = await ask("sm/chart", { sym: "M&M", tf: "1d", evil: "x" }, f);
    expect(f.mock.calls[0][0]).toBe("http://engine/api/sm/chart?sym=M%26M&tf=1d");
    expect(out).toEqual({ status: 200, body: { data, meta: { source: "yahoo", asOf: 1798020570000, stale: true, reason: "source not answering" } } });
  });

  it("refuses unknown routes and odd parameters without asking the engine", async () => {
    const f = answer({});
    expect((await ask("../secret", {}, f)).status).toBe(404);
    expect((await ask("constructor", {}, f)).status).toBe(404);
    expect((await ask("sm/chart", { sym: "A/../B" }, f)).status).toBe(400);
    expect((await ask("horizon", { range: "all" }, f)).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
  });

  it("keeps the desk service's routes apart and checks the AI question", async () => {
    const f = answer({ syms: [] });
    const desk = (route, query) => handleDesk(route, new URLSearchParams(query), { base: "http://desk", fetchImpl: f });
    expect((await desk("sm/live", {})).status).toBe(404);
    expect((await desk("ai/scan", { q: "x".repeat(301) })).status).toBe(400);
    expect((await desk("fx/chart", { sym: "../etc" })).status).toBe(400);
    expect((await desk("fx/screen", { tf: "1m" })).status).toBe(400); // short candles are copied for an open chart only
    expect(f).not.toHaveBeenCalled();
    expect((await desk("ai/scan", { q: "low debt & P/E < 20?", syms: "TCS,M&M" })).status).toBe(200);
    expect(new URL(f.mock.calls[0][0]).searchParams.get("q")).toBe("low debt & P/E < 20?");
    const off = await handleDesk("screen", new URLSearchParams(), { fetchImpl: vi.fn(async () => { throw new TypeError("refused"); }) });
    expect(off.body.meta.reason).toBe("desk-off");
  });

  it("says why there is no data", async () => {
    expect((await ask("research", { sym: "NIFTY" }, answer({ error: "indices have no company report" }))).body.meta.reason).toMatch(/no company/);
    expect((await ask("status", {}, answer({ error: "boom" }, false))).status).toBe(502);
    expect((await ask("status", {}, vi.fn(async () => { throw new TypeError("refused"); }))).body.meta.reason).toBe("swing-engine-off");
  });

  it("replays the day from candles: no hole, no value of yesterday", async () => {
    const at = (m) => Date.parse("2026-12-23T03:45:00Z") / 1000 + m * 60;
    const bars = (prices, previousClose) => ({ time: prices.map((_, i) => at(i * 5)), open: prices, close: prices, previousClose });
    const sector = (name, index, live, v, path) => ({ name, index, live, v, rank: 1, rank_open: 1, trail: null, path });
    const d = {
      nifty: { v: 1, last: 101 },
      sectors: [
        { ...sector("IT", "NIFTY IT", true, 2, [[0, -3], [10, 1]]), last: 204 },
        sector("Tourism", "NIFTY INDIA TOURISM", false, 1, [[0, -3], [10, 3]]),
        sector("Railways", "NIFTY INDIA RAILWAYS PSU", false, 0.5, [[0, -0.3], [10, 0.4]]),
      ],
      snaps: [{ m: 0, nifty: -2 }, { m: 10, nifty: 1 }],
      climb: [],
    };
    // Yahoo's own previous close of NIFTY and IT is wrong here, as it was on 23 Dec 2026.
    const candles = { "NIFTY 50": bars([100, 100.5, 101], 90), "NIFTY IT": bars([200, 202, 204], 90), "NIFTY INDIA TOURISM": bars([51, 50.5, 50.5], 50) };
    const out = replayFromCandles(d, (n) => candles[n] ?? null, at(12));
    expect(out.snaps).toEqual([{ m: 0, nifty: 0 }, { m: 5, nifty: 0 }, { m: 10, nifty: 0.5 }, { m: 12, nifty: 1 }]);
    expect(out.sectors[0].path).toEqual([[0, 0], [5, 0], [10, 1], [12, 2]]);
    expect(out.sectors[1].path.at(-1)).toEqual([12, 1]);
    expect(out.sectors[2].path).toEqual([]); // both its minutes were recorded while the others held yesterday's move
    expect(out.climb).toEqual([{ name: "Tourism", from: 1, to: 2 }, { name: "IT", from: 2, to: 1 }]);
    expect(replayFromCandles(d, () => null)).toBe(d);
  });

  it("reads the NaN Python writes for a missing number, and leaves text alone", async () => {
    const raw = '{"vwap": NaN, "low": -Infinity, "title": "NaN \\"NaN\\", again", "list": [NaN, 1]}';
    const out = await ask("sm/chart", { sym: "NIFTY" }, vi.fn(async () => new Response(raw)));
    expect(out.body.data).toEqual({ vwap: null, low: null, title: 'NaN "NaN", again', list: [null, 1] });
  });

  it("keeps list answers", async () => {
    expect((await ask("search", { q: "REL" }, answer([{ type: "stock", sym: "RELIANCE" }]))).body.data).toHaveLength(1);
  });
});
