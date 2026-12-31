import { describe, expect, it } from "vitest";
import { parseHoldingsQuery } from "./holdings.mjs";
import { evaluateStockAlerts, validateStockAlerts } from "./stockAlerts.mjs";

const alert = (more) => ({ id: "a", symbol: "INFY", kind: "above", value: 100, ...more });
const quotes = (ltp, prev = 95) => new Map([["INFY", { ltp, prev }]]);

describe("stock alerts", () => {
  it("accepts only complete alerts", () => {
    expect(validateStockAlerts([alert({ note: " x " })])).toEqual([{ id: "a", symbol: "INFY", kind: "above", value: 100, enabled: true, note: "x" }]);
    for (const bad of [{ symbol: "a b" }, { kind: "rsi" }, { value: -1 }, { value: "5" }, { kind: "date", value: "soon" }, { id: "" }]) expect(() => validateStockAlerts([alert(bad)])).toThrow();
    expect(() => validateStockAlerts([alert(), alert()])).toThrow(/own id/);
  });
  it("fires once and again only after the price was back", () => {
    const list = validateStockAlerts([alert()]);
    let r = evaluateStockAlerts(list, quotes(101), {}, "2026-12-24");
    expect(r.fired[0].text).toBe("INFY is at ₹101.00 (+6.32% today), above your ₹100.");
    r = evaluateStockAlerts(list, quotes(102), r.hits, "2026-12-24");
    expect(r.fired).toEqual([]);
    r = evaluateStockAlerts(list, new Map(), r.hits, "2026-12-24"); // no price: still remembered
    expect(evaluateStockAlerts(list, quotes(102), r.hits, "2026-12-24").fired).toEqual([]);
    r = evaluateStockAlerts(list, quotes(99), r.hits, "2026-12-24");
    expect(evaluateStockAlerts(list, quotes(101), r.hits, "2026-12-24").fired).toHaveLength(1);
  });
  it("tells a day's move once a day and a date once", () => {
    const list = validateStockAlerts([alert({ kind: "move", value: 5 }), alert({ id: "d", kind: "date", value: "2026-12-24" })]);
    const r = evaluateStockAlerts(list, quotes(90), {}, "2026-12-24");
    expect(r.fired.map((f) => f.alert.id)).toEqual(["a", "d"]);
    expect(evaluateStockAlerts(list, quotes(90), r.hits, "2026-12-24").fired).toEqual([]);
    expect(evaluateStockAlerts(list, quotes(90), r.hits, "2026-12-25").fired.map((f) => f.alert.id)).toEqual(["a"]);
  });
  it("asks the database only for real symbols and ISINs", () => {
    expect(parseHoldingsQuery({ symbols: ["INFY", "INFY", "x' OR 1"], isins: ["INE009A01021", "bad"] })).toEqual({ symbols: ["INFY"], isins: ["INE009A01021"], figures: false });
    expect(() => parseHoldingsQuery({ symbols: "INFY" })).toThrow();
  });
});
