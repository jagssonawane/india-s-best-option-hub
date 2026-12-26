import { describe, expect, it, vi } from "vitest";
import { TV_MAX_CANDLES, createCandleSources, tvPath } from "./candleSources.mjs";
import { splitOf } from "./candleStore.mjs";
import { createCandleSync, pickDays, runKey } from "./candleSync.mjs";

const ist = (s) => Date.parse(`${s}:00+05:30`);
const session = (day, step = 1, price = 100) =>
  Array.from({ length: 375 / step }, (_, i) => ({ time: ist(`${day}T09:15`) / 1000 + i * step * 60, open: price, high: price, low: price, close: price, volume: 5 }));

describe("candle job helpers", () => {
  it("names the run that is due", () => {
    expect(runKey(ist("2026-12-23T08:00"))).toBe("2026-12-22 pm");
    expect(runKey(ist("2026-12-23T09:16"))).toBe("2026-12-23 am");
    expect(runKey(ist("2026-12-23T16:00"))).toBe("2026-12-23 pm");
  });

  it("finds a split only when every older day is off by the same factor", () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-03"];
    const of = (...v) => new Map(days.map((d, i) => [d, v[i]]));
    expect(splitOf(of(100, 102, 51), of(50, 51, 51))).toEqual({ factor: 0.5, until: "2026-12-02" });
    expect(splitOf(of(100, 102, 51), of(100, 102, 51))).toBeNull();
    expect(splitOf(of(100, 102, 51), of(100, 51, 51))).toBeNull(); // one bad price
    expect(splitOf(of(200, 51, 51), of(100, 51, 51))).toBeNull();
    expect(splitOf(new Map(), of(1, 2, 3))).toBeNull();
  });

  it("counts a day as whole only from open to close, and keeps other days out", () => {
    expect(pickDays(session("2026-12-01", 5).slice(0, 72), new Set(["2026-12-01"])).days).toHaveLength(1); // up to 15:15
    const half = session("2026-12-02").slice(200);
    const got = pickDays([...session("2026-12-01"), ...half, ...session("2026-12-03")], new Set(["2026-12-01", "2026-12-02"]));
    expect(got.days).toEqual([{ day: "2026-12-01", bars: 375 }]);
    expect(got.bars).toHaveLength(375);
    expect(pickDays(session("2026-12-01"), new Set(["2026-12-01"]), new Map([["2026-12-01", 25]])).days).toEqual([]); // still on the scale before a split
  });

  it("writes symbols the way TradingView does", () => {
    expect([tvPath("M&M"), tvPath("BAJAJ-AUTO"), tvPath("SENSEX"), tvPath("LTIM")]).toEqual(["NSE/M%26M", "NSE/BAJAJ_AUTO", "BSE/SENSEX", "NSE/LTM"]);
  });
});

function setup({ at = "2026-12-04T16:05", tv = async () => [], yahoo, zerodha = null, high = 100 } = {}) {
  const days = ["2026-11-02", "2026-12-01", "2026-12-02", "2026-12-04"]; // the 3rd: a holiday
  const store = {
    lastDays: async () => new Map([["AAA", "2026-11-02"]]),
    // Asked twice: before the new daily candles are saved, and after.
    dailyHighs: vi.fn(async () => new Map(["AAA", "NIFTY"].map((s) => [s, new Map(days.map((d) => [d, 100]))])))
      .mockResolvedValueOnce(new Map([["AAA", new Map([["2026-10-30", high], ["2026-11-02", high]])]])),
    minuteHighs: async () => new Map([["AAA", new Map([["2026-10-30", 100], ["2026-11-02", 100]])]]),
    completeDays: async () => new Map([["AAA", new Set(["2026-11-02"])], ["NIFTY", new Set(days)]]),
    saveDaily: vi.fn(async () => undefined),
    saveMinutes: vi.fn(async () => undefined),
    rescale: vi.fn(async () => undefined),
    newestMinutes: async () => new Map(),
    coverage: async () => null,
  };
  const daily = ["2026-10-30", ...days].map((d) => ({ ...session(d)[0] }));
  const sources = {
    hasZerodha: () => !!zerodha,
    brokers: () => (zerodha ? [{ id: "zerodha", load: zerodha }] : []),
    tradingview: vi.fn(tv),
    yahoo: vi.fn(async (s, interval, from, to) => (interval === "1d" ? daily : yahoo ? yahoo(interval, from, to) : [])),
  };
  const sync = createCandleSync({ store, sources, getSymbols: () => ["AAA", "NIFTY"], now: () => ist(at) });
  return { sync, store, sources };
}

describe("candle job", () => {
  it("fills only the missing days, and takes the next source for what the first one lacks", async () => {
    const { sync, store } = setup({
      tv: async (_s, interval) => (interval === "1m" ? [...session("2026-12-02"), ...session("2026-12-04")] : session("2026-12-01", 5)),
    });
    expect(sync.due()).toBe(true);
    expect(await sync.fill()).toBe(true);
    const saved = store.saveMinutes.mock.calls.map(([[e]]) => [e.symbol, e.source, e.step, e.days.map((d) => d.day)]);
    expect(saved).toEqual([
      ["AAA", "tradingview", 1, ["2026-12-02", "2026-12-04"]],
      ["AAA", "tradingview", 5, ["2026-12-01"]],
    ]);
    expect(sync.status()).toMatchObject({ open: 0, error: null, filled: { "tradingview 1-minute": 2, "tradingview 5-minute": 1 } });
    expect(sync.due()).toBe(false);
  });

  it("uses Yahoo when the container is off, leaves today alone in the morning, and says so", async () => {
    const { sync, store, sources } = setup({
      at: "2026-12-04T09:20",
      tv: async () => { throw Object.assign(new Error("off"), { offline: true }); },
      yahoo: () => [...session("2026-12-01"), ...session("2026-12-02"), ...session("2026-12-04").slice(0, 5)],
    });
    await sync.fill();
    expect(sources.tradingview.mock.calls.length).toBeLessThanOrEqual(5);
    expect(store.saveMinutes.mock.calls[0][0][0]).toMatchObject({ source: "yahoo", days: [{ day: "2026-12-01" }, { day: "2026-12-02" }] });
    expect(store.saveDaily.mock.calls[0][0][0].bars.map((b) => b.day)).not.toContain("2026-12-04");
    expect(sync.status().note).toBeNull(); // too few refusals to call it off
  });

  it("takes daily candles from TradingView, and from the others only what it lacks", async () => {
    const all = ["2026-11-02", "2026-12-01", "2026-12-02", "2026-12-04"].map((d) => ({ ...session(d)[0], high: 101 }));
    const { sync, store, sources } = setup({ tv: async (s, interval) => (interval === "1d" ? all.slice(0, s === "AAA" ? -1 : undefined) : []) });
    await sync.fill();
    expect(sources.yahoo.mock.calls.filter(([, i]) => i === "1d").map(([s]) => s)).toEqual(["AAA"]);
    const saved = store.saveDaily.mock.calls[0][0].find((x) => x.symbol === "AAA");
    expect(saved.source).toBe("tradingview");
    expect(saved.bars.slice(-2)).toMatchObject([{ day: "2026-12-02", high: 101 }, { day: "2026-12-04", high: 100 }]);
  });

  it("fills finished days from TradingView before a connected broker", async () => {
    const days = ["2026-12-01", "2026-12-02", "2026-12-04"];
    const zerodha = vi.fn(async (_s, interval) => (interval === "1m" ? days.flatMap((d) => session(d)) : []));
    const { sync, store } = setup({ zerodha, tv: async (_s, interval) => (interval === "1m" ? session("2026-12-04") : []) });
    await sync.fill();
    expect(store.saveMinutes.mock.calls.map(([[e]]) => [e.source, e.days.length])).toEqual([["tradingview", 1], ["zerodha", 2]]);
  });

  it("puts old prices on the scale after a split, each table by its own prices", async () => {
    const { sync, store } = setup({ high: 200 }); // daily candles still before the split, minutes already after it
    await sync.fill();
    expect(store.rescale.mock.calls).toEqual([["candles_1d", "AAA", { factor: 0.5, until: "2026-11-02" }]]);
  });

  it("does not go back to the old scale when TradingView has not adjusted for a split", async () => {
    // BOSCHLTD, 24 Dec 2026: 54,735 then 2,815. Yahoo's series, here at 20, has no gap.
    const tv = async (_s, interval) => (interval === "1d" ? ["2026-10-30", "2026-11-02", "2026-12-01"].map((d, i) => ({ ...session(d)[0], ...(i < 2 ? { open: 2000, high: 2000, low: 2000, close: 2000 } : {}) })) : []);
    const { sync, store, sources } = setup({ tv });
    await sync.fill();
    expect(store.rescale).not.toHaveBeenCalled();
    expect(store.saveDaily.mock.calls[0][0].map((g) => g.source)).toEqual(["yahoo", "yahoo"]);
    sources.yahoo.mockResolvedValue([]); // nobody to compare with: nothing is written
    store.saveDaily.mockClear();
    await sync.fill();
    expect(store.saveDaily.mock.calls).toEqual([[[]]]);
  });

  it("does not load an evening again after a restart when it is saved", async () => {
    const { sync, store, sources } = setup({ at: "2026-12-04T18:00" });
    store.lastDays = async () => new Map([["AAA", "2026-12-04"], ["NIFTY", "2026-12-04"]]);
    await sync.fill();
    expect(sync.status().error).toBeNull();
    expect(sources.tradingview.mock.calls.filter(([, interval]) => interval === "1d")).toEqual([]);
  });

  it("asks for no daily candles on weekends and holidays once the last session is saved, but does on a trading morning", async () => {
    // 4 Dec 2026 is a Friday, 25 Dec a holiday on a Friday.
    for (const [at, stored, asked] of [
      ["2026-12-05T18:00", "2026-12-04", []],
      ["2026-12-06T10:00", "2026-12-04", []],
      ["2026-12-07T08:00", "2026-12-04", []],
      ["2026-12-25T17:00", "2026-12-24", []],
      ["2026-12-25T17:00", "2026-12-23", ["AAA", "NIFTY"]],
      ["2026-12-07T09:30", "2026-12-04", ["AAA", "NIFTY"]],
      ["2026-12-07T18:00", "2026-12-04", ["AAA", "NIFTY"]],
    ]) {
      const { sync, store, sources } = setup({ at });
      store.lastDays = async () => new Map([["AAA", stored], ["NIFTY", stored]]);
      await sync.fill();
      expect([at, stored, sources.tradingview.mock.calls.filter(([, i]) => i === "1d").map(([s]) => s)]).toEqual([at, stored, asked]);
    }
  });

  it("reads today's finished minutes: a broker, then Yahoo, then TradingView", async () => {
    const at = "2026-12-04T09:21";
    const y = setup({ at, yahoo: () => session("2026-12-04") });
    expect(await y.sync.live("2026-12-04")).toBe(2);
    expect(y.store.saveMinutes.mock.calls[0][0][0]).toMatchObject({ source: "yahoo" });
    expect(y.store.saveMinutes.mock.calls[0][0][0].bars).toHaveLength(6); // 09:15 to 09:20
    const z = setup({ at, zerodha: async () => session("2026-12-04"), yahoo: () => session("2026-12-04") });
    await z.sync.live("2026-12-04");
    expect(z.sync.status().liveSource).toBe("zerodha");
    expect(z.sources.yahoo).not.toHaveBeenCalled();
    expect(z.sources.tradingview).not.toHaveBeenCalled();
    expect(y.sources.tradingview).not.toHaveBeenCalled();
    const t = setup({ at, tv: async () => session("2026-12-04") });
    await t.sync.live("2026-12-04");
    expect(t.sync.status().liveSource).toBe("tradingview");
    await expect(setup({ at }).sync.live("2026-12-04")).rejects.toThrow(/no source/);
  });
});

describe("candle sources", () => {
  it("reads the container's answer, and tells a stopped container from a bad symbol", async () => {
    const good = { timestamp: 1_796_000_040, open: 1, high: 2, low: 1, close: 2, volume: 3 };
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ data: [good, { ...good, open: 0 }] })));
    const s = createCandleSources({ yahoo: async () => [], fetchImpl });
    expect(await s.tradingview("M&M", "1m", 99_999)).toEqual([{ time: 1_796_000_040, open: 1, high: 2, low: 1, close: 2, volume: 3 }]);
    expect(fetchImpl.mock.calls[0][0]).toBe("http://127.0.0.1:8010/api/ohlcv/NSE/M%26M?timeframe=1m&candles=5000");
    const off = createCandleSources({ yahoo: async () => [], fetchImpl: async () => { throw new TypeError("refused"); } });
    await expect(off.tradingview("SBIN", "1m", 1)).rejects.toMatchObject({ offline: true });
    const bad = createCandleSources({ yahoo: async () => [], fetchImpl: async () => new Response("{}", { status: 500 }) });
    await expect(bad.tradingview("SBIN", "1m", 1)).rejects.toThrow(/HTTP 500/);
  });

  it("puts the chosen live source first and keeps the others behind it", () => {
    let prefer = null;
    const s = createCandleSources({ yahoo: async () => [], kiteCreds: () => ({ apiKey: "k", accessToken: "t" }), otherBrokers: () => [{ id: "upstox" }, { id: "dhan" }], prefer: () => prefer });
    const order = () => s.brokers().map((b) => b.id);
    expect(order()).toEqual(["zerodha", "upstox", "dhan"]);
    prefer = "dhan";
    expect(order()).toEqual(["dhan", "zerodha", "upstox"]);
  });

  it("asks TradingView one at a time with a pause, and pauses all requests after an error", async () => {
    let [open, most, status] = [0, 0, 200];
    const wait = vi.fn(async () => undefined);
    const fetchImpl = vi.fn(async () => {
      most = Math.max(most, ++open);
      await Promise.resolve();
      open -= 1;
      return new Response(JSON.stringify({ data: [] }), { status });
    });
    const s = createCandleSources({ yahoo: async () => [], fetchImpl, wait });
    const ask = (n) => Promise.allSettled(Array.from({ length: n }, () => s.tradingview("SBIN", "1d", 1)));
    await ask(4);
    expect(most).toBe(1);
    const gaps = wait.mock.calls.slice(0, 3).map(([ms]) => ms);
    expect(gaps.every((ms) => ms >= 3000 && ms <= 9000)).toBe(true);
    expect(new Set(gaps).size).toBeGreaterThan(1); // not the same pause every time
    status = 403;
    const refused = await ask(50);
    expect(fetchImpl).toHaveBeenCalledTimes(4 + 1);
    expect(refused[49].reason).toMatchObject({ offline: true });
    const clock = vi.spyOn(Date, "now");
    const later = (min) => clock.mockReturnValue(start + min * 60_000);
    const start = Date.now();
    later(6); // the pause is over, but not for the symbol that failed
    await ask(1);
    expect(fetchImpl).toHaveBeenCalledTimes(5);
    await expect(s.tradingview("INFY", "1d", 1)).rejects.toThrow(/HTTP 403/);
    later(12); // the second pause is twice as long
    await expect(s.tradingview("TCS", "1d", 1)).rejects.toMatchObject({ offline: true });
    later(17);
    status = 200;
    await expect(s.tradingview("TCS", "1d", 1)).resolves.toEqual([]);
    clock.mockRestore();
  });
});

describe("other brokers", () => {
  const broker = (fetchHistorical) => ({ id: "upstox", creds: { t: "x" }, adapter: { fetchHistorical, fetchInstruments: vi.fn(async () => ({ data: [
    { underlying: "SBIN", instrumentType: "OPTSTK", exchange: "NFO", token: "9" },
    { underlying: "SBIN", instrumentType: "EQ", exchange: "BSE", token: "8" },
    { underlying: "SBIN", instrumentType: "EQ", exchange: "NSE", token: "7" },
  ] })) } });

  it("loads the stock itself after Zerodha's place, and drops a refused session", async () => {
    const bar = { time: 1_796_000_040, open: 1, high: 2, low: 1, close: 2, volume: 3 };
    const b = broker(vi.fn(async () => ({ data: [bar] })));
    const refused = vi.fn();
    const s = createCandleSources({ yahoo: async () => [], otherBrokers: () => [b], onBrokerRefused: refused, wait: async () => undefined });
    const [first] = s.brokers();
    expect(first.id).toBe("upstox");
    expect(await first.load("SBIN", "1m", ist("2026-12-04T09:15") / 1000, ist("2026-12-04T09:20") / 1000)).toEqual([bar]);
    expect(b.adapter.fetchHistorical.mock.calls[0]).toEqual([b.creds, { instrument: { token: "7", exchange: "NSE" }, interval: "1m", from: "2026-12-04 09:15", to: "2026-12-04 09:20" }]);
    await expect(first.load("NOPE", "1m", 0, 1)).rejects.toThrow(/no NOPE/);
    expect(refused).not.toHaveBeenCalled();
    b.adapter.fetchHistorical.mockRejectedValue(Object.assign(new Error("expired"), { code: "UPSTREAM_AUTH" }));
    await expect(first.load("SBIN", "1m", 0, 1)).rejects.toThrow("expired");
    expect(refused).toHaveBeenCalledWith(b);
    expect(b.adapter.fetchInstruments).toHaveBeenCalledTimes(1);
  });
});

describe("a broker's own refusal text", () => {
  it("ends a Dhan session on DH-901 instead of asking again for every stock", async () => {
    const { normaliseError } = await import("../brokers/dhanContract.mjs");
    const { BrokerError } = await import("../brokers/contract.mjs");
    const refused = vi.fn();
    const b = { id: "dhan", creds: {}, adapter: { normaliseError, fetchInstruments: async () => ({ data: [{ underlying: "SBIN", instrumentType: "EQ", exchange: "NSE", token: "7" }] }), fetchHistorical: async () => { throw new BrokerError('Dhan API error [401]: {"errorCode":"DH-901"}'); } } };
    const s = createCandleSources({ yahoo: async () => [], otherBrokers: () => [b], onBrokerRefused: refused, wait: async () => undefined });
    await expect(s.brokers()[0].load("SBIN", "1m", 0, 1)).rejects.toThrow("DH-901");
    expect(refused).toHaveBeenCalledWith(b);
  });
});

describe("TradingView candle count", () => {
  it("covers the asked days and stays under the scraper's limit for every chart timeframe", async () => {
    const { tvCandleCount } = await import("../../proxy-server.mjs");
    const now = 1_798_020_000;
    for (const [interval, days] of [["1", 5], ["5", 15], ["15", 30], ["60", 89], ["D", 365]]) {
      const n = tvCandleCount(interval, now - days * 86_400, now);
      expect(n).toBeGreaterThanOrEqual(interval === "D" ? days : (days * 375) / Number(interval));
      expect(n).toBeLessThanOrEqual(TV_MAX_CANDLES);
    }
  }, 20_000);
});
