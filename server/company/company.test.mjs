import { describe, expect, it, vi } from "vitest";
import { appSymbol, nseActions, ipoPrices, createCompanySources, gaps, joined, monthEnd, statements } from "./sources.mjs";
import { agreed, createCompanySync, isDue } from "./sync.mjs";

const utc = (iso) => Date.parse(iso) / 1000;
const bar = (day, close) => ({ day, open: close, high: close, low: close, close, volume: 1 });
const company = (symbol, over = {}) => ({ symbol, name: symbol, kind: "stock", sector: "", industry: "", isin: "", indexes: [], nextResults: null, facts: { pe: 1 }, statements: [], dividend: null, bar: bar("2026-12-23", 100), previousClose: 98, ...over });
const EVENING = Date.parse("2026-12-23T13:30:00Z"); // 19:00 IST

function setup({ companies, history = async () => null, closes = {}, loads = {}, followed = [], last = null, now = EVENING }) {
  const saved = {};
  const store = {
    prepare: async () => undefined,
    insert: vi.fn(async (table, rows) => { (saved[table] ??= []).push(...rows); }),
    saveBars: vi.fn(async (entries) => { for (const e of entries) (saved.bars ??= {})[e.symbol] = e.bars; }),
    rescale: vi.fn(async () => undefined),
    followed: async () => new Set(followed),
    lastCloses: async () => new Map(Object.entries(closes)),
    loads: async () => new Map(Object.entries(loads)),
    withBonus: async () => new Set((saved.corporate_actions ?? []).filter((a) => a.kind === "bonus").map((a) => `${a.symbol}|${a.day}`)),
    listed: async () => new Map(),
    lastStatements: async () => null,
    lastRun: async () => last,
  };
  const filler = Array.from({ length: 2000 }, (_, i) => company(`F${i}`));
  const sources = { companies: async () => [...companies, ...filler], listingDates: async () => new Map(), nseActions: async () => [], history: vi.fn(history), repaired: async (_s, bars) => bars };
  const done = Object.fromEntries(filler.map((f) => [f.symbol, { day: "2026-12-22", bars: 5 }]));
  const fillerCloses = Object.fromEntries(filler.map((f) => [f.symbol, [["2026-12-22", 98]]]));
  store.loads = async () => new Map(Object.entries({ ...done, ...loads }));
  store.lastCloses = async () => new Map(Object.entries({ ...fillerCloses, ...closes }));
  return { saved, store, sources, run: () => createCompanySync({ store, sources, now: () => now, wait: async () => undefined }).run() };
}
const LOADED = { day: "2026-12-22", bars: 5 };

describe("company sources", () => {
  it("uses the app's symbols", () => {
    expect(["BAJAJ_AUTO", "M&M", "EMBASSY.RR", "LTM", "OLAPP.E1"].map(appSymbol)).toEqual(["BAJAJ-AUTO", "M&M", "EMBASSY", "LTIM", null]);
  });

  it("dates statements by the fiscal year label and by quarter, and skips empty ones", () => {
    const end = utc("2026-03-31T00:00:00Z");
    expect(monthEnd(utc("2026-09-30T00:00:00Z"), 7)).toBe("2026-02-28");
    expect(statements({ fiscal_period_end_fy: end, fiscal_period_end_fq: end, fiscal_period_fy_h: [2025, 2023], net_income_fy_h: [5, 3], net_income_fq_h: [2, null, 1] })).toEqual([
      { period: "year", ends: "2026-03-31", item: "net_income", value: 5 },
      { period: "year", ends: "2024-03-31", item: "net_income", value: 3 },
      { period: "quarter", ends: "2026-03-31", item: "net_income", value: 2 },
      { period: "quarter", ends: "2025-09-30", item: "net_income", value: 1 },
    ]);
  });

  it("puts days before TradingView's first one on its scale", () => {
    const yahoo = [bar("2026-12-01", 300), bar("2026-12-02", 310), bar("2026-12-03", 62)];
    const tv = [bar("2026-12-02", 62), bar("2026-12-03", 62)];
    expect([gaps(yahoo), gaps(joined(yahoo, tv))]).toEqual([1, 0]);
    expect(joined(yahoo, tv).map((b) => b.close)).toEqual([60, 62, 62]);
    expect(joined(yahoo, [bar("2026-12-04", 62)])).toBeNull();
  });

  it("reads Yahoo's candles, leaves out bad ones, and asks for a pause when refused", async () => {
    const t = [utc("2026-12-21T03:45:00Z"), utc("2026-12-22T03:45:00Z")];
    const chart = { chart: { result: [{ timestamp: t, events: { splits: { a: { date: t[1], numerator: 5, denominator: 1 } } }, indicators: { quote: [{ open: [-1, 2], high: [2, 2], low: [1, 2], close: [2, 2], volume: [1, 1] }] } }] } };
    let status = 200;
    const s = createCompanySources({ fetchImpl: async () => ({ ok: status === 200, status, json: async () => chart }) });
    expect(await s.history("AAA")).toEqual({ bars: [{ ...bar("2026-12-22", 2) }], actions: [{ day: "2026-12-22", kind: "split", value: 5 }] });
    status = 429;
    await expect(s.history("AAA")).rejects.toMatchObject({ busy: true });
    status = 404;
    expect(await s.history("AAA")).toBeNull();
  });
});

describe("company sync", () => {
  it("is due once after each 18:30", () => {
    const at = (iso) => Date.parse(iso);
    expect(isDue(null, 0)).toBe(true);
    expect(isDue({ at: at("2026-12-22T13:30:00Z") }, at("2026-12-23T12:59:00Z"))).toBe(false);
    expect(isDue({ at: at("2026-12-22T13:30:00Z") }, at("2026-12-23T13:01:00Z"))).toBe(true);
  });

  it("holds back a history that is on another scale than today's price", () => {
    const c = company("AAA", { bar: bar("2026-12-22", 2736.75), previousClose: 2830 });
    expect(agreed([bar("2026-12-21", 56600), bar("2026-12-22", 273675)], c)).toBeNull();
    expect(agreed([bar("2026-12-21", 56600), bar("2026-12-22", 2736.75)], c)).toBeNull();
    expect(agreed([bar("2026-12-21", 56600)], c)).toBeNull();
    expect(agreed([bar("2026-12-21", 2830)], c)).toHaveLength(2);
  });

  it("adds a day, and reads the history again when yesterday's close has moved", async () => {
    const fresh = [bar("2026-12-22", 49), bar("2026-12-23", 50)];
    const t = setup({
      companies: [company("SAME"), company("SPLIT", { bar: bar("2026-12-23", 50), previousClose: 49 }), company("NOYAHOO", { bar: bar("2026-12-23", 50), previousClose: 49 }), company("MINE")],
      closes: { SAME: [["2026-12-22", 98]], SPLIT: [["2026-12-22", 98]], NOYAHOO: [["2026-12-22", 98]] },
      loads: { SAME: LOADED, SPLIT: LOADED, NOYAHOO: { ...LOADED, bars: 0 }, MINE: LOADED },
      followed: ["MINE"],
      history: async () => ({ bars: fresh, actions: [{ day: "2026-12-23", kind: "split", value: 2 }] }),
    });
    const r = await t.run();
    expect(r).toMatchObject({ problem: "", loaded: 1, waiting: 0, price_day: "2026-12-23" });
    expect(t.sources.history.mock.calls.map(([s]) => s)).toEqual(["SPLIT"]);
    expect(t.saved.bars.SAME).toHaveLength(1);
    expect(t.saved.bars.SPLIT).toEqual(fresh);
    expect(t.store.rescale).toHaveBeenCalledWith("NOYAHOO", { factor: 0.5, until: "2026-12-22" });
    expect(t.saved.bars.MINE).toBeUndefined(); // the app's own candle sync keeps it
    expect(t.saved.corporate_actions).toEqual([{ symbol: "SPLIT", day: "2026-12-23", kind: "split", value: 2 }]);
  });

  it("keeps a bonus and a split of one day apart, where Yahoo knows only one of them", async () => {
    const row = (symbol, subject, exDate = "23-Dec-2026") => ({ symbol, subject, exDate });
    const both = nseActions([row("SPLIT", "Face Value Split (Sub-Division) - From Rs 10/- Per Share To Re 1/- Per Share"), row("SPLIT", "Bonus 3:2"), row("OTHER", "Bonus 1:1"), row("THIRD", "Dividend - Rs 5 Per Share")]);
    expect(nseActions([{ ...row("R", "Rights 1:4 @ Premium Rs 5.06/-"), faceVal: "1" }])).toEqual([{ symbol: "R", day: "2026-12-23", kind: "rights", value: 0.25 }, { symbol: "R", day: "2026-12-23", kind: "rights_price", value: 6.06 }]);
    expect(both).toEqual([{ symbol: "SPLIT", day: "2026-12-23", kind: "bonus", value: 2.5 }, { symbol: "SPLIT", day: "2026-12-23", kind: "split", value: 10 }]);
    expect(ipoPrices([{ symbol: "TATATECH", issuePrice: "   500", listingDate: "30-NOV-2023", securityType: "Equity" }, { symbol: "NEW", issuePrice: "-", listingDate: "-", securityType: "Equity" }])).toEqual([{ symbol: "TATATECH", day: "2023-11-30", kind: "ipo_price", value: 500 }]);
    const old = { day: "2020-01-02", kind: "split", value: 2 };
    const t = setup({ companies: [company("SPLIT")], history: async () => ({ bars: [bar("2026-12-22", 98), bar("2026-12-23", 100)], actions: [{ day: "2026-12-23", kind: "split", value: 2.5 }, old] }) });
    t.sources.nseActions = async () => both;
    expect(await t.run()).toMatchObject({ problem: "", loaded: 1 });
    expect(t.saved.corporate_actions).toEqual([...both, { symbol: "SPLIT", ...old }]);
  });

  it("keeps what it could not read for later, and does not call the day done", async () => {
    const t = setup({ companies: ["A", "B", "C", "D"].map((s) => company(s)), history: async () => { throw Object.assign(new Error("429"), { busy: true }); } });
    expect(await t.run()).toMatchObject({ problem: "", loaded: 0, waiting: 4, price_day: null });
  });

  it("saves no price while the market is open, and nothing from a broken answer", async () => {
    const open = setup({ companies: [company("A")], now: Date.parse("2026-12-23T06:00:00Z") });
    expect(await open.run()).toMatchObject({ problem: "", prices: 0, price_day: null });
    expect(open.store.saveBars).not.toHaveBeenCalled();
    const broken = setup({ companies: [] });
    broken.sources.companies = async () => [company("A")];
    expect((await broken.run()).problem).toContain("only 1");
    expect(Object.keys(broken.saved)).toEqual(["sync_runs"]);
  });

  it("asks for the company figures once in 30 days, and for prices every day", async () => {
    for (const [saved, figures] of [["2026-11-24", false], ["2026-11-23", true], [null, true]]) {
      const t = setup({ companies: [company("A", { statements: [{ item: "net_income", value: 1 }] })] });
      t.store.lastStatements = async () => saved;
      const companies = vi.spyOn(t.sources, "companies");
      expect(await t.run()).toMatchObject({ problem: "", price_day: "2026-12-23" });
      expect(companies).toHaveBeenCalledWith({ figures });
      expect([!!t.saved.company_facts, !!t.saved.financials]).toEqual([figures, figures]);
    }
  });

  it("reads every history again after a day without a run", async () => {
    const t = setup({
      companies: [], last: { at: 0, waiting: 0, priceDay: "2026-12-21" },
      history: async (s) => ({ bars: s === "^NSEI" ? [bar("2026-12-21", 1), bar("2026-12-22", 1), bar("2026-12-23", 1)] : [bar("2026-12-22", 98), bar("2026-12-23", 100)], actions: [] }),
    });
    expect((await t.run()).loaded).toBe(2000);
  });
});
