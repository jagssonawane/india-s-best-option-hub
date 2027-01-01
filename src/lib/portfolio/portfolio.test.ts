import { describe, expect, it } from "vitest";
import { addHoldings, addTrades, fromBroker, fromDhanHistory, heldOn, readBrokerCsv, withSymbols, type TradeRow } from "./import";
import { demoPortfolio } from "./demo";
import { closedTrades, DEFAULT_RULES, groupTrades, openRisk, stockTrades, streakOf } from "./journal";
import { byStock, falls, growth, lookBack, niftyGrowth, startOf, steps, summary, together, trackOf, type Closes } from "./history";
import { originsOf, withOrigin, withSureDates } from "./dates";
import { buildLedger, isEquity, longFrom, type StockInfo } from "./ledger";
import { buildReports, holdingsOf, xirr } from "./reports";
import { mergeTxns, parsePortfolios, type Portfolio, type Txn } from "./store";
import { harvestPlan, taxByYear } from "./tax";

const TODAY = "2026-12-24";
let n = 0;
const t = (symbol: string, side: "BUY" | "SELL", qty: number, price: number, date: string, more: Partial<Txn> = {}): Txn => ({ id: `t${++n}`, symbol, side, qty, price, date, charges: 0, stt: 0, source: "", ...more });
const p = (txns: Txn[], events: Portfolio["events"] = {}): Portfolio => ({ id: "p", name: "P", txns, events });
const info = (symbol: string, more: Partial<StockInfo> = {}): StockInfo => ({ symbol, isin: `INE${symbol}`, name: symbol, sector: "IT", kind: "stock", price: 100, prev: 99, day: TODAY, high2018: null, actions: [], ...more });
const map = (...list: StockInfo[]) => new Map(list.map((i) => [i.symbol, i]));
const ledger = (txns: Txn[], i = map(), events = {}) => buildLedger([p(txns, events)], i, TODAY);
const row = (x: Txn, isin = ""): TradeRow => ({ ...x, isin });

describe("matching", () => {
  it("sells the oldest shares first, and long-term starts after 12 months", () => {
    const l = ledger([t("A", "BUY", 10, 100, "2025-01-10", { charges: 10 }), t("A", "BUY", 10, 120, "2025-12-01"), t("A", "SELL", 15, 150, "2026-01-11", { charges: 15 })]);
    expect(l.gains.map((g) => [g.qty, g.term, Math.round(g.net)])).toEqual([[10, "long", 480], [5, "short", 145]]);
    expect(l.lots).toMatchObject([{ qty: 5, price: 120 }]);
    expect([longFrom("2025-01-10"), longFrom("2024-02-29")]).toEqual(["2026-01-11", "2025-03-01"]);
  });
  it("matches a purchase and sale of one day first", () => {
    const l = ledger([t("A", "BUY", 10, 100, "2025-01-10"), t("A", "SELL", 4, 130, "2026-03-02"), t("A", "BUY", 4, 125, "2026-03-02")]);
    expect(l.gains).toMatchObject([{ term: "intraday", net: 20, qty: 4 }]);
    expect(l.lots).toMatchObject([{ qty: 10, date: "2025-01-10" }]);
  });
  it("keeps the date and lowers the price for a split; a bonus is new shares at no cost", () => {
    const i = map(info("A", { actions: [{ day: "2025-06-01", kind: "split", value: 2 }] }));
    const buys = [t("A", "BUY", 10, 100, "2025-01-10")];
    expect(ledger(buys, i, { "A|2025-06-01": "split" }).lots).toMatchObject([{ qty: 20, price: 50, date: "2025-01-10" }]);
    expect(ledger(buys, i).lots).toMatchObject([{ qty: 10, price: 100, date: "2025-01-10" }, { qty: 10, price: 0, date: "2025-06-01", bonus: true }]);
  });
  it("counts a bonus and a split of one day both, whatever was guessed before", () => {
    const day = "2025-06-16";
    const i = map(info("A", { actions: [{ day, kind: "bonus", value: 5 }, { day, kind: "split", value: 2 }] }));
    const l = ledger([t("A", "BUY", 10, 9000, "2025-01-10")], i, { [`A|${day}`]: "bonus" });
    expect(l.lots).toMatchObject([{ qty: 20, price: 4500, date: "2025-01-10" }, { qty: 80, price: 0, date: day, bonus: true }]);
    expect(l.events.every((e) => e.known)).toBe(true);
  });
  it("reports a sale without shares and counts dividends of shares held before the ex-date", () => {
    const i = map(info("A", { actions: [{ day: "2025-02-01", kind: "dividend", value: 3 }, { day: "2025-06-01", kind: "split", value: 2 }] }));
    const l = ledger([t("A", "BUY", 10, 100, "2025-01-10"), t("A", "BUY", 5, 100, "2025-02-01"), t("A", "SELL", 40, 90, "2025-07-01")], i);
    expect(l.dividends).toMatchObject([{ qty: 10, perShare: 6, amount: 60 }]); // ₹3 on today's scale was ₹6 before the 1:1 bonus
    expect(l.missing).toEqual([{ symbol: "A", date: "2025-07-01", qty: 10 }]);
  });
  it("uses the price of 31 January 2018 as cost, but never to make a loss", () => {
    const buy = t("A", "BUY", 10, 100, "2015-01-01");
    const i = map(info("A", { high2018: 200 }));
    const gain = (price: number) => ledger([buy, t("A", "SELL", 10, price, "2026-05-01")], i).gains[0].taxable;
    expect([gain(300), gain(150), gain(80)]).toEqual([1000, 0, -200]);
  });
  it("knows funds that are not taxed like shares", () => {
    expect([isEquity(info("G", { kind: "fund", name: "Nippon India ETF Gold BeES" })), isEquity(info("N", { kind: "fund", name: "Nippon India ETF Nifty BeES" }))]).toEqual([false, true]);
  });
});

describe("tax", () => {
  const sale = (qty: number, buy: number, sell: number, bought: string, sold: string, symbol = `S${++n}`) => [t(symbol, "BUY", qty, buy, bought), t(symbol, "SELL", qty, sell, sold)];
  const years = (...x: Txn[][]) => taxByYear(ledger(x.flat()).gains, "FY 2026-27");
  it("taxes short-term at 20% and long-term at 12.5% above 1.25 lakh, plus cess", () => {
    const [y] = years(sale(1000, 100, 200, "2026-04-02", "2026-06-01"), sale(1000, 100, 325, "2024-04-02", "2026-06-01"));
    expect(y).toMatchObject({ fy: "FY 2026-27", short: 100_000, long: 225_000, exempt: 125_000, exemptLeft: 0 });
    expect(y.tax).toBeCloseTo((20_000 + 12_500) * 1.04);
  });
  it("uses the older rates before 23 July 2024", () => {
    expect(years(sale(1000, 100, 200, "2024-04-02", "2024-07-22"))[0].tax).toBeCloseTo(15_000 * 1.04);
    expect(years(sale(1000, 100, 200, "2024-04-02", "2024-07-23"))[0].tax).toBeCloseTo(20_000 * 1.04);
  });
  it("taxes dividends at the slab, also in years without a sale, and never lowers them by losses", () => {
    const paid = (day: string, amount: number) => ({ symbol: "A", day, qty: 1, perShare: amount, amount });
    const y = taxByYear(ledger(sale(1000, 200, 100, "2026-04-02", "2026-06-01")).gains, "FY 2026-27", [paid("2020-03-31", 500), paid("2020-04-01", 1000), paid("2026-05-01", 2000)], 20);
    expect(y).toHaveLength(8);
    expect(y[0]).toMatchObject({ fy: "FY 2019-20", dividends: 500, dividendTax: 0 });
    expect(y[1].dividendTax).toBeCloseTo(208);
    expect(y[7]).toMatchObject({ tax: 0, carryShort: 100_000 });
    expect(y[7].dividendTax).toBeCloseTo(416);
    expect(taxByYear([], "FY 2026-27", [paid("2026-05-01", 100)])[0].dividendTax).toBeCloseTo(31.2);
  });
  it("sets long-term losses off against long-term gains only and carries the rest for 8 years", () => {
    const [a, b] = years(sale(1000, 200, 100, "2023-04-03", "2025-06-01"), sale(1000, 100, 150, "2025-04-03", "2025-06-01"), sale(1000, 100, 400, "2023-04-03", "2026-06-01"));
    expect(a).toMatchObject({ taxableShort: 50_000, carryLong: 100_000, carryShort: 0 });
    expect(b).toMatchObject({ used: 100_000, taxableLong: 200_000, carryLong: 0 });
    const old = years(sale(1000, 200, 100, "2016-04-01", "2018-04-05"), sale(1000, 100, 400, "2023-04-03", "2026-06-01")).at(-1)!;
    expect(old.used).toBe(100_000);
    expect(taxByYear(ledger([...sale(1000, 200, 100, "2016-04-01", "2018-04-05"), ...sale(1000, 100, 400, "2023-04-03", "2027-06-01")]).gains, "FY 2027-28").at(-1)!.used).toBe(0);
  });
  it("finds losses to book, gains that are free, and lots worth waiting for", () => {
    const txns = [...sale(1000, 100, 200, "2026-04-02", "2026-06-01"), t("LOSS", "BUY", 100, 300, "2026-08-01"), t("OLD", "BUY", 5000, 50, "2024-01-01"), t("SOON", "BUY", 100, 50, "2026-01-10"), t("NODATE", "BUY", 5, 500, TODAY, { dateUnknown: true })];
    const i = map(...["LOSS", "OLD", "SOON", "NODATE"].map((s) => info(s)));
    const l = ledger(txns, i);
    const plan = harvestPlan(l.lots, l.gains, i, () => true, TODAY);
    expect(plan.losses).toHaveLength(1);
    expect(plan.losses[0]).toMatchObject({ gain: -20_000 });
    expect(plan.losses[0].saves).toBeCloseTo(4000 * 1.04);
    expect(plan.free).toMatchObject([{ sell: 2500, takes: 125_000, symbol: "OLD" }]);
    expect(plan.waiting).toMatchObject([{ longOn: "2027-01-11", lot: { symbol: "SOON" } }]);
  });
  it("counts the older shares that must be sold before a lot at a loss", () => {
    const i = map(info("A"), info("B"));
    const l = ledger([...sale(1000, 100, 200, "2026-04-02", "2026-06-01"), t("A", "BUY", 10, 90, "2026-05-01"), t("A", "BUY", 10, 150, "2026-06-02"), t("B", "BUY", 100, 50, "2026-05-01"), t("B", "BUY", 10, 150, "2026-06-02")], i);
    expect(harvestPlan(l.lots, l.gains, i, () => true, TODAY).losses).toMatchObject([{ sell: 20, result: -400, lot: { symbol: "A", qty: 10 } }]);
  });
});

describe("import", () => {
  it("reads tradebooks of several brokers and leaves derivatives out", () => {
    const zerodha = readBrokerCsv("symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time\nINFY,INE009A01021,2025-05-02,NSE,EQ,EQ,buy,false,10.000000,1500.500000,1,2,2025-05-02T09:20:00\nNIFTY25MAY24000CE,,2025-05-02,NSE,FO,,buy,false,75,100,1,2,2025-05-02T09:20:00");
    expect(zerodha).toMatchObject({ derivatives: 1, issues: [], trades: [{ symbol: "INFY", isin: "INE009A01021", side: "BUY", qty: 10, price: 1500.5, date: "2025-05-02" }] });
    const groww = readBrokerCsv("Name,Someone\nOrder history\n\nStock name,Symbol,ISIN,Type,Quantity,Value,Exchange,Exchange Order Id,Execution date and time,Order status\nInfosys Ltd,INFY,INE009A01021,SELL,10,\"16,000\",NSE,9,02-05-2025 10:15 AM,Executed\nInfosys Ltd,INFY,INE009A01021,BUY,10,0,NSE,9,02-05-2025 10:15 AM,Rejected");
    expect(groww.trades).toMatchObject([{ symbol: "INFY", side: "SELL", price: 1600, date: "2025-05-02" }]);
    expect(readBrokerCsv("Date,Scrip,Buy/Sell,Qty,Rate,Brokerage,GST,STT\n02/05/2025,TCS-EQ,B,1,3000,20,3.6,3").trades).toMatchObject([{ symbol: "TCS", charges: 23.6, stt: 3 }]);
    expect(readBrokerCsv("Date,Scrip,Buy/Sell,Qty,Rate\nsoon,TCS,B,1,3000").issues).toHaveLength(1);
    expect(readBrokerCsv("hello\nworld").issues[0]).toMatch(/No table/);
  });
  it("reads holdings lists", () => {
    expect(readBrokerCsv('"Instrument","Qty.","Avg. cost","LTP","Invested"\n"INFY",10,1400.5,1500,14005').holdings).toEqual([{ symbol: "INFY", isin: "", qty: 10, price: 1400.5 }]);
  });
  it("reads Dhan's history and another broker's lists", () => {
    const dhan = fromDhanHistory([{ exchangeSegment: "NSE_EQ", transactionType: "BUY", tradedQuantity: 1, tradedPrice: 12.97, isin: "INE669E01016", customSymbol: "Vodafone Idea", brokerageCharges: 1, stampDuty: 0.5, stt: 0.01, exchangeTime: "2026-11-13 09:15:03" }, { exchangeSegment: "NSE_FNO" }]);
    expect(dhan).toMatchObject({ derivatives: 1, trades: [{ isin: "INE669E01016", charges: 1.5, stt: 0.01, date: "2026-11-13" }] });
    expect(withSymbols(dhan.trades, map(info("IDEA", { isin: "INE669E01016" })))).toMatchObject({ rows: [{ symbol: "IDEA" }], unknown: [] });
    expect(fromBroker("x", { data: [{ tradingSymbol: "INFY-EQ", exchange: "NSE", side: "BUY", qty: 1, price: 5, tradedAt: null }, { tradingSymbol: "X", exchange: "NFO" }] }, { data: [{ tradingSymbol: "TCS", isin: null, qty: 3, avgPrice: 9 }] }, TODAY)).toMatchObject({ derivatives: 1, trades: [{ symbol: "INFY", date: TODAY }], holdings: [{ symbol: "TCS", qty: 3 }] });
  });
  it("adds a file twice only once, but keeps equal fills of one file", () => {
    const fill = t("A", "BUY", 1, 10, "2025-01-01");
    const once = mergeTxns([], [fill, fill]);
    expect([once.added, mergeTxns(once.txns, [fill, fill]).added]).toEqual([2, 0]);
    expect(new Set(once.txns.map((x) => x.id)).size).toBe(2);
  });
  it("dates shares of an IPO, with a later bonus on its own day", () => {
    const i = map(info("A", { actions: [{ day: "2024-03-12", kind: "ipo_price", value: 60 }, { day: "2025-07-05", kind: "split", value: 11 / 9 }] }));
    const held = addHoldings(p([]), [{ symbol: "A", isin: "", qty: 12, price: 50 }], i, TODAY, "file").portfolio;
    const [o] = originsOf(held, held.txns[0], i);
    expect(o).toMatchObject({ kind: "ipo", day: "2024-03-12", sure: true });
    const next = withSureDates(held, i);
    expect(next.txns).toMatchObject([{ qty: 10, date: "2024-03-12" }]);
    expect(next.txns[0].price).toBeCloseTo(60, 6);
    expect(buildLedger([next], i, TODAY).lots).toMatchObject([{ qty: 10, date: "2024-03-12" }, { qty: 2, price: 0, date: "2025-07-05" }]);
    expect(originsOf(held, { ...held.txns[0], price: 400 }, i)).toEqual([]); // bought later, at another price
    expect(originsOf(held, { ...held.txns[0], price: 46 }, i)).toMatchObject([{ sure: false }]); // a discount, or bought later
    // Saved with the average of all shares: 10 at 60 in the IPO and 10 at 100 bought in 2025.
    const both = p([t("A", "BUY", 10, 100, "2025-08-01"), t("A", "BUY", 12, 1600 / 22, TODAY, { dateUnknown: true, statedOn: TODAY })]);
    expect(withSureDates(both, i).txns[1]).toMatchObject({ qty: 10, date: "2024-03-12" });
  });
  it("takes rights shares out of the undated ones, the newest issue first", () => {
    const rights = (day: string, value: number, price: number, days: number) => [{ day, kind: "rights", value }, { day, kind: "rights_price", value: price }, { day, kind: "rights_days", value: days }];
    const i = map(info("A", { actions: [...rights("2024-09-13", 1 / 3, 6.06, 28), ...rights("2026-02-18", 8, 1, 22)] }));
    let f = addHoldings(p([t("A", "BUY", 12, 100, "2023-08-01")]), [{ symbol: "A", isin: "", qty: 144, price: (1200 + 4 * 6.06 + 128) / 144 }], i, TODAY, "file").portfolio;
    for (const want of [{ qty: 128, price: 1, day: "2026-03-12", label: "Rights 8:1 at ₹1" }, { qty: 4, price: 6.06, day: "2024-10-11", label: "Rights 1:3 at ₹6.06" }]) {
      const open = f.txns.find((x) => x.dateUnknown)!;
      const [o] = originsOf(f, open, i);
      expect(o).toMatchObject(want);
      f = withOrigin(f, open.id, o, i);
    }
    expect(f.txns.some((x) => x.dateUnknown)).toBe(false);
    expect(heldOn(f, "A", i, TODAY)).toBe(144);
    const split = map(info("A", { actions: [...rights("2024-01-10", 1, 50, 30), { day: "2025-07-05", kind: "split", value: 2 }] }));
    const old = addHoldings(p([t("A", "BUY", 10, 100, "2023-08-01")]), [{ symbol: "A", isin: "", qty: 40, price: 37.5 }], split, TODAY, "file").portfolio;
    const later = withOrigin(old, old.txns[1].id, originsOf(old, old.txns[1], split)[0], split);
    expect(later.txns[1]).toMatchObject({ qty: 10, price: 50, date: "2024-02-09" });
    expect(heldOn(later, "A", split, TODAY)).toBe(40);
    // A bonus that is known only now explains undated shares: they are not counted twice.
    const late = map(info("B", { actions: [{ day: "2025-07-05", kind: "split", value: 2 }] }));
    const b = p([t("B", "BUY", 10, 100, "2025-01-10"), t("B", "BUY", 10, 50, TODAY, { dateUnknown: true, statedOn: TODAY })]);
    expect(addHoldings(b, [{ symbol: "B", isin: "", qty: 20, price: 50 }], late, TODAY, "file")).toMatchObject({ fewer: [], portfolio: { txns: [{ qty: 10, date: "2025-01-10" }] } });
  });
  it("lets real trades replace shares from a holdings list", () => {
    const first = addHoldings(p([]), [{ symbol: "A", isin: "", qty: 10, price: 100 }], map(), TODAY, "file");
    expect(first.portfolio.txns).toMatchObject([{ qty: 10, dateUnknown: true, date: TODAY }]);
    expect(addHoldings(first.portfolio, [{ symbol: "A", isin: "", qty: 10, price: 100 }], map(), TODAY, "file")).toMatchObject({ added: 0, known: 1 });
    const next = addTrades(first.portfolio, [row(t("A", "BUY", 6, 90, "2025-01-01"))], map());
    expect(next.portfolio.txns.map((x) => [x.qty, !!x.dateUnknown])).toEqual([[6, false], [4, true]]);
    const all = addTrades(next.portfolio, [row(t("A", "BUY", 5, 90, "2025-02-01"))], map());
    expect(all.portfolio.txns.map((x) => x.qty)).toEqual([6, 5]);
    expect(addHoldings(all.portfolio, [{ symbol: "A", isin: "", qty: 10, price: 100 }], map(), TODAY, "file").fewer).toEqual(["A"]);
  });
});

describe("reports and journal", () => {
  const txns = [t("A", "BUY", 10, 100, "2025-01-10"), t("A", "SELL", 10, 150, "2025-03-10"), t("A", "BUY", 10, 80, "2025-12-01"), t("B", "BUY", 5, 100, "2025-04-10"), t("B", "SELL", 5, 90, "2025-06-10")];
  const i = map(info("A"), info("B"));
  const l = ledger(txns, i);
  it("adds up", () => {
    expect(holdingsOf(l, i, TODAY)).toMatchObject([{ symbol: "A", qty: 10, value: 1000, gain: 200, day: 10, long: 10, short: 0 }]);
    const all = buildReports({ ledger: l, info: i, txns, today: TODAY, year: "all" });
    for (const r of all) for (const x of [...r.rows, ...(r.total ? [r.total] : [])]) expect(x, r.id).toHaveLength(r.head.length);
    expect(all.find((r) => r.id === "pnl")!.total).toEqual(["Total", 450, 0, 200, 650]);
    expect(buildReports({ ledger: l, info: i, txns, today: TODAY, year: "FY 2025-26" }).find((r) => r.id === "capital-gains")!.rows).toHaveLength(1);
  });
  it("calculates the yearly return", () => {
    expect(xirr([{ date: "2025-01-01", amount: -100 }, { date: "2026-01-01", amount: 110 }])).toBeCloseTo(10, 3);
    expect(xirr([{ date: "2025-01-01", amount: -100 }, { date: "2025-01-05", amount: 110 }])).toBeNull();
  });
  it("makes one entry from the first purchase to the last sale", () => {
    const id = `p:${txns[0].id}`;
    const j = { version: 1 as const, rules: DEFAULT_RULES, entries: { [id]: { stop: 90, setup: "Breakout", kept: DEFAULT_RULES }, [`p:${txns[2].id}`]: { stop: 70 } } };
    const trades = stockTrades(l, i, j.entries, TODAY);
    expect(trades.map((x) => [x.symbol, x.exitDate, x.net, x.r])).toEqual([["A", null, 0, 2], ["B", "2025-06-10", -50, null], ["A", "2025-03-10", 500, 5]]);
    expect(closedTrades(trades)).toHaveLength(2);
    expect(streakOf(trades)).toBe(-1);
    expect(groupTrades(trades, "setup", j, i).map((g) => [g.key, g.net, g.avgR])).toEqual([["Breakout", 500, 5], ["Not noted", -50, null]]);
    expect(groupTrades(trades, "rules", j, i)[0].key).toBe("All kept");
    expect(openRisk(trades, j.entries, i)).toEqual({ risk: 300, value: 1000, noStop: [], high: [{ symbol: "A", risk: 300 }] });
  });
  it("reads back only what is valid", () => {
    const saved = (slab: unknown) => parsePortfolios(JSON.stringify({ version: 1, active: "all", slab, portfolios: [p([])] }))?.slab;
    expect([saved(5), saved("5"), saved(90)]).toEqual([5, undefined, undefined]);
    expect(parsePortfolios("{}")).toBeNull();
    expect(parsePortfolios(JSON.stringify({ version: 1, active: "gone", portfolios: [{ id: "a", name: "A", txns: [txns[0], { id: 1 }] }] }))).toMatchObject({ active: "a", portfolios: [{ txns: [{ qty: 10 }] }] });
  });
});

describe("demo portfolio", () => {
  it("fills every report and leaves nothing unmatched", () => {
    const demo = demoPortfolio();
    expect(parsePortfolios(JSON.stringify({ version: 1, portfolios: [demo], active: "demo" }))?.portfolios[0]).toEqual(demo);
    const split = (day: string, value: number) => ({ day, kind: "split", value });
    const facts: Record<string, Partial<StockInfo>> = {
      RELIANCE: { high2018: 230, actions: [split("2017-09-07", 2), { day: "2023-08-21", kind: "dividend", value: 4.5 }, split("2024-10-28", 2)] }, IRCTC: { actions: [split("2021-10-28", 5)] }, CDSL: { actions: [split("2024-08-23", 2)] },
      GOLDBEES: { kind: "fund", name: "Gold BeES" }, WIPRO: { actions: [split("2024-12-03", 2)] }, TATASTEEL: { actions: [split("2022-07-28", 10)] }, HDFCBANK: { actions: [split("2019-09-19", 2), split("2025-08-26", 2)] },
    };
    const i = map(...[...new Set(demo.txns.map((x) => x.symbol))].map((s) => info(s, facts[s])));
    const l = buildLedger([demo], i, TODAY);
    expect(l.missing).toEqual([]);
    expect(new Set(l.gains.map((g) => g.term))).toEqual(new Set(["intraday", "short", "long"]));
    expect(l.gains.some((g) => g.net < 0 && g.term === "long") && l.gains.some((g) => !g.equity)).toBe(true);
    for (const r of buildReports({ ledger: l, info: i, txns: demo.txns, today: TODAY, year: "all" })) expect(r.rows.length, r.id).toBeGreaterThan(0);
  });
});

describe("history", () => {
  const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21"];
  const c = (closes: Closes["closes"]): Closes => ({ days, nifty: [100, 100, 110, 99, 99, 110], closes });
  const track = (txns: Txn[], closes: Closes, i = map()) => trackOf({ id: "p", name: "P" }, ledger(txns, i), closes);
  const total = (v: number[]) => v.reduce((a, x) => a + x, 0);

  it("follows the value, and money put in or taken out is no gain", () => {
    const x = track([t("A", "BUY", 10, 100, days[1], { charges: 10 }), t("A", "BUY", 10, 120, days[3]), t("A", "SELL", 5, 130, days[4], { charges: 5 })], c({ A: [90, 110, 120, 120, 130, 117] }));
    expect(x.value).toEqual([0, 1100, 1200, 2400, 1950, 1755]);
    expect(startOf(x)).toBe(1);
    expect(growth(x, 1)[1]).toBeCloseTo(1200 / 1005 * 100 - 100, 6); // the charges of the shares sold later count on their sale
    const l = ledger([t("A", "BUY", 10, 100, days[1], { charges: 10 }), t("A", "BUY", 10, 120, days[3]), t("A", "SELL", 5, 130, days[4], { charges: 5 })]);
    expect(total(x.gain)).toBeCloseTo(15 * 117 - total(l.lots.map((k) => (k.price + k.charge) * k.qty)) + total(l.gains.map((g) => g.net)), 6); // as the reports have it
    const s = summary(x, c({}), 1);
    expect(s.net + s.gain).toBeCloseTo(s.value, 6);
    expect(s.worst?.day).toBe(days[5]);
    expect(steps(x, c({}), 1, "week").map((w) => w.key)).toEqual(["2026-12-14", "2026-12-21"]);
    expect(steps(x, c({}), 1, "week").reduce((a, w) => a + w.gain, 0)).toBeCloseTo(total(x.gain), 6);
  });
  it("sees no jump on a bonus day, keeps the last price of a stock that did not trade, and counts dividends", () => {
    const i = map(info("A", { actions: [{ day: days[3], kind: "split", value: 2 }, { day: days[4], kind: "dividend", value: 1 }] }));
    const x = track([t("A", "BUY", 10, 200, days[0])], c({ A: [100, 100, null, 100, 100, 100] }), i);
    expect(x.value).toEqual([2000, 2000, 2000, 2000, 2000, 2000]);
    expect(x.gain).toEqual([0, 0, 0, 0, 20, 0]);
  });
  it("counts shares without a purchase date from the first close, and an intraday trade on its day", () => {
    const x = track([t("A", "BUY", 10, 50, days[2], { dateUnknown: true }), t("B", "BUY", 1, 10, days[3]), t("B", "SELL", 1, 14, days[3]), t("C", "BUY", 1, 10, days[0])], c({ A: [90, 110, 120, 120, 130, 117], B: [9, 9, 9, 9, 9, 9] }));
    expect(x.gain).toEqual([0, 0, 0, 4, 100, -130]);
    expect(x.cost[2]).toBe(500);
    expect(x.unpriced).toEqual(["C"]);
  });
  it("looks back with today's shares, adds portfolios up and measures falls", () => {
    const closes = c({ A: [null, 100, 120, 90, 90, 135] });
    const x = lookBack({ id: "p", name: "P" }, ledger([t("A", "BUY", 1, 500, days[5])]), map(), closes, days[0]);
    expect(growth(x, 0).at(-1)).toBeCloseTo(35, 6);
    expect(summary(x, closes, 0).fall).toBeCloseTo(-25, 6);
    expect(together([x, { ...x, id: "q" }]).value.at(-1)).toBe(270);
    expect(byStock(together([x, { ...x, id: "q" }]), 0)).toEqual([{ symbol: "A", gain: 70 }]);
    expect(niftyGrowth(closes, 2)[0]).toBeCloseTo(10, 6);
    expect(falls([10, -1, 21])[1]).toBeCloseTo(-10, 6);
  });
});
