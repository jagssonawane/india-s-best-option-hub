import { expect, it, vi } from "vitest";
import { createOptionTrades, firstCandle, pickStrike, sessionsLeft } from "./optionTrades.mjs";

const DAY = "2026-12-30";
const at = (hhmm) => Date.parse(`${DAY}T${hhmm}:00+05:30`);
const q = (bid, ask, volume = 100) => ({ bidPrice: bid, askPrice: ask, ltp: ask, volume });
const signal = (o = {}) => ({ scanner: "r1r3", symbol: "TRENT", side: "BUY", status: "signal", signalAt: 585, entry: 3310, note: "", ...o });

function setup(over = {}) {
  const x = { t: at("09:46"), quote: { bid: 100, ask: 101, ltp: 100 }, file: null };
  const deps = {
    store: { loadOptionTrades: () => x.file && JSON.parse(x.file), saveOptionTrades: (d) => (x.file = JSON.stringify(d)) },
    getChain: vi.fn(async () => ({ spot: 3312, stale: false, chain: [3250, 3300, 3350].map((s) => ({ strikePrice: s, ce: q(99, 100), pe: q(79, 80) })) })),
    getOptionDay: async () => [{ expiry: "2026-12-30" }, { expiry: "2027-02-23" }, { expiry: "2027-01-25" }],
    getQuotes: vi.fn(async (list) => list.map(() => x.quote)),
    getLotSize: async () => 225,
    getBanList: async () => [],
    getHolidays: async () => [],
    getBars: vi.fn(async () => new Map()),
    now: () => x.t,
    ...over,
  };
  const make = () => createOptionTrades(deps);
  return { x, deps, make, trades: make(), scan: { day: DAY, minute: 586, recent: 20 } };
}

it("takes the nearest strike with a real, narrow market", () => {
  const chain = [{ strikePrice: 100, ce: q(5, 5.5) }, { strikePrice: 102, ce: q(4, 4.04, 0) }, { strikePrice: 98, ce: q(6, 6.06) }, { strikePrice: 90, ce: q(12, 12.01) }];
  expect(pickStrike(chain, 100.5, "CE")).toEqual({ strike: 98, bid: 6, ask: 6.06 }); // 100: 9.5% wide, 102: not traded
  expect(pickStrike(chain.slice(0, 2), 100.5, "CE")).toBeNull();
  expect(pickStrike(chain, 100.5, "PE")).toBeNull();
});

it("buys one lot at the ask once, and stops at 5% of the money paid", async () => {
  const { x, trades, scan, deps, make } = setup();
  await trades.onScan([signal(), signal({ scanner: "fire", symbol: "VEDL", side: "SELL" })], scan);
  await trades.onScan([signal(), signal({ scanner: "fire", symbol: "VEDL", side: "SELL" })], scan);
  expect(deps.getChain).toHaveBeenCalledTimes(2);
  expect(trades.read(30).rows.map((r) => [r.symbol, r.type, r.strike, r.expiry, r.lot, r.entry, r.stop])).toEqual(
    expect.arrayContaining([["TRENT", "CE", 3300, "2027-01-25", 225, 100, 95], ["VEDL", "PE", 3300, "2027-01-25", 225, 80, 76]]),
  );
  x.quote = { bid: 95.1, ask: 95.3, ltp: 90 }; // an old last price is not a hit
  await trades.tick();
  expect(deps.getQuotes).toHaveBeenCalledTimes(1);
  expect(trades.read(30).rows.every((r) => r.status === "open")).toBe(true);
  await trades.tick(); // half a minute later: no request
  expect(deps.getQuotes).toHaveBeenCalledTimes(1);
  x.t += 60_000;
  x.quote = { bid: 93, ask: 93.4, ltp: 93 };
  const later = make(); // after a restart
  await later.tick();
  expect(later.read(30).rows.find((r) => r.symbol === "TRENT")).toMatchObject({ status: "closed", reason: "stop", exit: 93 });
});

/** 5-minute candles of a day from 09:15, one per close, each 1 high and low. */
const bars = (closes, day = DAY) => closes.map((close, i) => ({ time: Date.parse(`${day}T09:15:00+05:30`) / 1000 + i * 300, open: close, high: close + 1, low: close - 1, close, volume: 10 }));

it("raises the stop with the price once in profit, never lowers it, and carries the trade over the night", async () => {
  const { x, trades, scan } = setup();
  await trades.onScan([signal()], scan);
  const row = () => trades.read(1).rows[0];
  const see = async (bid, ask, t = x.t + 60_000) => {
    [x.t, x.quote] = [t, { bid, ask, ltp: bid, spot: 3340 }];
    await trades.tick();
    return row();
  };
  expect(await see(119, 121)).toMatchObject({ status: "open", best: 120, stop: 114 });
  expect(await see(116, 118)).toMatchObject({ status: "open", stop: 114 });
  expect(row().watch.map((w) => w[1]).join()).toMatch(/Time costs about ₹[\d,]+ a day.*IV.*locks in ₹3,150/);
  await trades.onScan([signal({ status: "target" })], scan); // the screener's end is news only
  expect(await see(118, 120, at("15:16"))).toMatchObject({ status: "open", watch: expect.arrayContaining([["info", "Screener: the stock reached R3"]]) });
  expect(await see(50, 51, at("20:00"))).toMatchObject({ status: "open", last: 119 }); // closed market
  const next = Date.parse("2026-12-31T09:16:00+05:30");
  expect(await see(60, 130, next)).toMatchObject({ status: "open", best: 120 }); // an opening quote that says nothing
  await trades.onScan([signal()], { ...scan, day: "2026-12-31" });
  expect(trades.read(1).rows.map((r) => r.status).sort()).toEqual(["open", "skipped"]);
  x.t = next + 5 * 60_000;
  x.quote = { bid: 110, ask: 111, ltp: 110 };
  await trades.tick();
  expect(trades.read(3).rows.find((r) => r.day === DAY)).toMatchObject({ status: "closed", reason: "trail", exit: 110 });
});

it("keeps the 5% stop until the trailing one locks in a profit, also for a trade bought under the older rule", async () => {
  const { x, trades, scan, make } = setup();
  await trades.onScan([signal()], scan);
  const see = async (bid, ask, from = trades) => {
    [x.t, x.quote] = [x.t + 60_000, { bid, ask, ltp: bid }];
    await from.tick();
    return from.read(1).rows[0];
  };
  expect(await see(106, 107)).toMatchObject({ best: 106.5, stop: 95 }); // 5% under it is only 1.18 over the price paid
  expect(await see(97, 98)).toMatchObject({ status: "open", stop: 95 });
  const file = JSON.parse(x.file);
  file.rows[0].stop = 101.18;
  x.file = JSON.stringify(file);
  const later = make();
  expect(await see(97, 98, later)).toMatchObject({ status: "open", stop: 95 });
  expect(await see(108, 109, later)).toMatchObject({ stop: 103.07 });
  expect(await see(90, 91, later)).toMatchObject({ status: "closed", reason: "trail", exit: 90, note: "The price jumped past the trailing stop at 103.07" });
});

it("finds the first 15-minute close through the 09:30 candle, after the purchase only", () => {
  const call = { type: "CE", day: DAY, ts: at("09:46") };
  const day = bars([100, 102, 101, 90, 90, 90, 98, 98, 101, 98]); // 09:45 closes under 99, 09:50 and 09:55 do not end a candle, 10:05 neither
  expect(firstCandle(call, day, Infinity)).toEqual({ level: 99, hit: null });
  const later = [...day, ...bars([100, 100, 98.5], "2026-12-31")];
  expect(firstCandle(call, later, Infinity).hit).toEqual({ day: "2026-12-31", minute: 570, close: 98.5 });
  expect(firstCandle({ ...call, ts: at("09:31") }, day, Infinity).hit).toMatchObject({ minute: 585, close: 90 });
  expect(firstCandle({ ...call, type: "PE" }, bars([100, 102, 101, 1, 1, 1, 1, 1, 104]), Infinity)).toEqual({ level: 103, hit: { day: DAY, minute: 600, close: 104 } });
  expect(firstCandle(call, day.slice(3), Infinity)).toBeNull();
});

it("sells at the next live price after such a close", async () => {
  const { x, trades, scan, deps } = setup();
  await trades.onScan([signal()], scan);
  deps.getBars.mockResolvedValue(new Map([["TRENT", bars([100, 102, 101, 100, 100, 100, 100, 100, 95])]]));
  x.t = at("10:01");
  x.quote = null;
  await trades.onCandles(DAY);
  expect(deps.getBars).toHaveBeenCalledWith(["TRENT"], DAY, DAY);
  expect(trades.read(30).rows[0]).toMatchObject({ status: "open", level: 99 });
  x.t += 60_000;
  x.quote = { bid: 97, ask: 98, ltp: 97 };
  await trades.tick();
  expect(trades.read(30).rows[0]).toMatchObject({ status: "closed", reason: "level", exit: 97, note: expect.stringContaining("closed at 95 at 10:00, under the low of the 09:30 candle, 99") });
});

it("counts sessions, sells at 15:15 with four left, and buys no contract that near its end", async () => {
  expect(sessionsLeft("2026-12-30", "2027-01-04")).toBe(3); // Thursday, Friday, Monday
  const { x, trades, scan } = setup({ getOptionDay: async () => [{ expiry: "2027-01-05" }, { expiry: "2027-01-06" }] });
  await trades.onScan([signal()], scan);
  expect(trades.read(30).rows[0].expiry).toBe("2027-01-06");
  x.t = Date.parse("2026-12-31T15:14:00+05:30");
  await trades.tick();
  expect(trades.read(30).rows[0]).toMatchObject({ status: "open", watch: expect.arrayContaining([["warning", "Sold today at 15:15: the expiry is near"]]) });
  x.t += 60_000;
  await trades.tick();
  expect(trades.read(30).rows[0]).toMatchObject({ status: "closed", reason: "expiry", exit: 100 });
});

it("never invents a price: skips without one, tries again while the signal is fresh, and leaves an unfinished trade without a result", async () => {
  const x = setup();
  x.deps.getChain.mockResolvedValueOnce(null);
  await x.trades.onScan([signal()], x.scan);
  expect(x.trades.read(30).rows).toMatchObject([{ status: "skipped", note: "No live option prices" }]);
  await x.trades.onScan([signal()], { ...x.scan, minute: 591 });
  expect(x.trades.read(30).rows).toMatchObject([{ status: "open" }]);
  await x.trades.onScan([signal({ symbol: "OLD" })], { ...x.scan, minute: 640 });
  expect(x.trades.read(30).rows).toHaveLength(1);
  x.x.quote = null;
  x.x.t = Date.parse("2027-01-27T10:00:00+05:30"); // its expiry passed without a price
  await x.trades.tick();
  expect(x.trades.read(30).rows).toMatchObject([{ status: "lost", exit: null }]);
});

it("respects the ban list and the switch", async () => {
  const { trades, scan, deps } = setup({ getBanList: async () => ["TRENT"] });
  await trades.onScan([signal()], scan);
  expect(trades.read(30).rows).toMatchObject([{ status: "skipped", note: expect.stringContaining("ban") }]);
  trades.setOn({ on: false });
  await trades.onScan([signal({ symbol: "GAIL" })], scan);
  expect(trades.read(30)).toMatchObject({ on: false, rows: [{ symbol: "TRENT" }] });
  expect(deps.getChain).not.toHaveBeenCalled();
  expect(() => trades.setOn({})).toThrow("on must be");
});
