import { expect, it, vi } from "vitest";
import { createOptionTrades, pickStrike } from "./optionTrades.mjs";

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

it("sells when the screener ends the trade, else at 15:15, and tries again without a price", async () => {
  const { x, trades, scan } = setup();
  await trades.onScan([signal(), signal({ symbol: "GAIL" })], scan);
  x.quote = null;
  await trades.onScan([signal({ status: "target", note: "" }), signal({ symbol: "GAIL" })], scan);
  expect(trades.read(30)).toMatchObject({ error: "No live option prices for the open trades" });
  x.t += 60_000;
  x.quote = { bid: 120, ask: 121, ltp: 120 };
  await trades.tick();
  const get = (s) => trades.read(30).rows.find((r) => r.symbol === s);
  expect(get("TRENT")).toMatchObject({ status: "closed", reason: "screener", exit: 120, note: "The stock reached R3" });
  expect(get("GAIL").status).toBe("open");
  x.t = at("15:15");
  await trades.tick();
  expect(get("GAIL")).toMatchObject({ status: "closed", reason: "time", exit: 120 });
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
  x.x.t = at("15:40");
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
