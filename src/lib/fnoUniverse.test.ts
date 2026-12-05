import { afterEach, describe, expect, it, vi } from "vitest";
import { getContractSpec, getLotSize } from "@/lib/options";
import { ALL_SYMBOLS, filterSymbols, isKnownFnoSymbol, resolveFnoSymbol } from "@/components/option-chain/symbols";

vi.mock("@/lib/api/proxyClient", () => ({ proxyGet: vi.fn() }));
import { proxyGet } from "@/lib/api/proxyClient";
import { applyFnoUniverse, loadFnoUniverse, refreshFnoList, type UniverseRow } from "./fnoUniverse";

const row = (symbol: string, ...lots: number[]): UniverseRow => ({
  symbol,
  underlying: `${symbol} LIMITED`,
  byMonth: lots.map((lotSize, i) => ({ month: ["DEC-26", "JAN-27", "FEB-27"][i], lotSize })),
});
const reply = (data: unknown) => vi.mocked(proxyGet).mockResolvedValue({ data, meta: { source: "nse", asOf: 0, stale: false } } as never);

afterEach(() => vi.mocked(proxyGet).mockReset());

describe("applyFnoUniverse", () => {
  it("adds an underlying missing from the built-in specs and the picker", () => {
    expect(isKnownFnoSymbol("ZZNEWCO")).toBe(false);
    applyFnoUniverse([row("ZZNEWCO", 250, 250)]);
    expect(isKnownFnoSymbol("ZZNEWCO")).toBe(true);
    expect(resolveFnoSymbol("zznewco")).toEqual({ symbol: "ZZNEWCO", unknown: null });
    expect(getLotSize("ZZNEWCO", "2026-12-29")).toBe(250);
    expect(getContractSpec("ZZNEWCO")).toMatchObject({ kind: "STOCK", exchange: "NSE", name: "ZZNEWCO LIMITED" });
    expect(filterSymbols("zznew").flatMap((c) => c.symbols.map((s) => s.value))).toEqual(["ZZNEWCO"]);
  });

  it("registers a lot revision from the month it starts, so older expiries keep the old lot", () => {
    applyFnoUniverse([row("ZZREVISED", 100, 100, 150)]);
    expect(getLotSize("ZZREVISED", "2026-12-29")).toBe(100);
    expect(getLotSize("ZZREVISED", "2027-01-26")).toBe(100);
    expect(getLotSize("ZZREVISED", "2027-02-23")).toBe(150);
  });

  it("revises a built-in symbol too, keeping its earlier lot for earlier expiries", () => {
    const before = getLotSize("RELIANCE", "2026-12-29")!;
    applyFnoUniverse([row("RELIANCE", before, before, before + 100)]);
    expect(getLotSize("RELIANCE", "2026-12-29")).toBe(before);
    expect(getLotSize("RELIANCE", "2027-02-23")).toBe(before + 100);
  });

  it("changes nothing the second time", () => {
    const rows = [row("ZZTWICE", 80, 80, 90)];
    applyFnoUniverse(rows);
    const once = JSON.stringify([getContractSpec("ZZTWICE"), getLotSize("ZZTWICE", "2026-12-29"), getLotSize("ZZTWICE", "2027-02-23")]);
    applyFnoUniverse(rows);
    // A day later the file has rolled: DEC-26 is gone and the lots are unchanged.
    applyFnoUniverse([{ ...rows[0], byMonth: rows[0].byMonth.slice(1) }]);
    expect(JSON.stringify([getContractSpec("ZZTWICE"), getLotSize("ZZTWICE", "2026-12-29"), getLotSize("ZZTWICE", "2027-02-23")])).toBe(once);
  });

  it("skips rows it cannot read", () => {
    expect(() => applyFnoUniverse([{ symbol: "ZZBAD", byMonth: [{ month: "SOON", lotSize: 10 }, { month: "DEC-26", lotSize: 0 }] }, { symbol: "", byMonth: [] }, {} as UniverseRow])).not.toThrow();
    expect(isKnownFnoSymbol("ZZBAD")).toBe(false);
  });
});

describe("stocks NSE dropped", () => {
  const everyone = () => ALL_SYMBOLS.map((s) => s.value);
  const picker = () => filterSymbols("").flatMap((c) => c.symbols.map((s) => s.value));

  it("hides a stock missing from NSE's list, keeps indices and its old lot size, and brings it back", () => {
    const lot = getLotSize("RELIANCE", "2026-12-29");
    applyFnoUniverse(everyone().filter((s) => s !== "RELIANCE").map((s) => row(s, 10, 10)));
    expect(picker()).not.toContain("RELIANCE");
    expect(isKnownFnoSymbol("RELIANCE")).toBe(false);
    expect(resolveFnoSymbol("RELIANCE").unknown).toBe("RELIANCE");
    expect(getLotSize("RELIANCE", "2026-12-29")).toBe(lot);
    expect(isKnownFnoSymbol("SENSEX")).toBe(true); // BSE: never in NSE's file
    expect(picker()).toContain("SENSEX");

    applyFnoUniverse(everyone().map((s) => row(s, 10, 10)));
    expect(picker()).toContain("RELIANCE");
    expect(isKnownFnoSymbol("RELIANCE")).toBe(true);
  });

  it("ignores a partial file that lacks most of our stocks", () => {
    applyFnoUniverse([row("ZZONLY", 10, 10)]);
    expect(isKnownFnoSymbol("RELIANCE")).toBe(true);
    expect(picker()).toContain("RELIANCE");
  });

  it("treats the renamed LTIM as LTM", () => {
    expect(resolveFnoSymbol("LTIM")).toEqual({ symbol: "NIFTY", unknown: "LTM" }); // LTM not loaded yet
    applyFnoUniverse([...everyone().filter((s) => s !== "LTIM"), "LTM"].map((s) => row(s, 10, 10)));
    expect(resolveFnoSymbol("LTIM")).toEqual({ symbol: "LTM", unknown: null });
    expect(picker()).toContain("LTM");
    expect(picker()).not.toContain("LTIM");
  });
});

describe("indices", () => {
  const picker = () => filterSymbols("").flatMap((c) => c.symbols.map((s) => s.value));
  const all = () => [
    ...ALL_SYMBOLS.filter((s) => getContractSpec(s.value)?.kind === "INDEX").map((s) => ({ ...row(s.value, 10, 10), kind: "INDEX" as const })),
    ...ALL_SYMBOLS.filter((s) => getContractSpec(s.value)?.kind !== "INDEX").map((s) => ({ ...row(s.value, 10, 10), kind: "STOCK" as const })),
  ];

  it("adds a new NSE index as an index, under its own group", () => {
    applyFnoUniverse([...all(), { ...row("ZZINDEX", 40, 40), kind: "INDEX" as const }]);
    expect(getContractSpec("ZZINDEX")).toMatchObject({ kind: "INDEX", exchange: "NSE" });
    expect(filterSymbols("zzindex").map((c) => c.label)).toEqual(["Other F&O indices"]);
  });

  it("hides an NSE index NSE dropped, but never a BSE index", () => {
    applyFnoUniverse(all().filter((r) => r.symbol !== "FINNIFTY" && r.symbol !== "SENSEX" && r.symbol !== "BANKEX"));
    expect(picker()).not.toContain("FINNIFTY");
    expect(isKnownFnoSymbol("FINNIFTY")).toBe(false);
    expect(picker()).toContain("SENSEX");
    expect(isKnownFnoSymbol("BANKEX")).toBe(true);
    applyFnoUniverse(all());
    expect(picker()).toContain("FINNIFTY");
  });

  it("does not judge indices when the file does not say which rows are indices", () => {
    applyFnoUniverse(all().filter((r) => r.symbol !== "FINNIFTY").map(({ kind: _kind, ...r }) => r));
    expect(isKnownFnoSymbol("FINNIFTY")).toBe(true);
  });
});

describe("refreshFnoList", () => {
  it("asks the proxy to fetch NSE again and reports what is new and what left", async () => {
    reply([row("RELIANCE", 10, 10), row("ZZFIRST", 5, 5)]);
    await loadFnoUniverse();
    reply([row("RELIANCE", 10, 10), row("ZZSECOND", 5, 5)]);
    const r = await refreshFnoList();
    expect(vi.mocked(proxyGet).mock.calls.at(-1)?.[1]).toEqual({ refresh: "1" });
    expect(r).toMatchObject({ total: 2, added: ["ZZSECOND"], removed: ["ZZFIRST"] });
  });

  it("throws, leaving the list as it was, when NSE cannot be reached", async () => {
    vi.mocked(proxyGet).mockResolvedValue({ data: null, meta: { source: "nse", asOf: 0, stale: true, reason: "nse timed out" } } as never);
    await expect(refreshFnoList()).rejects.toThrow(/nse timed out/);
    expect(isKnownFnoSymbol("NIFTY")).toBe(true);
  });
});

describe("loadFnoUniverse", () => {
  it("applies what the proxy serves", async () => {
    reply([row("ZZLOADED", 300, 300)]);
    await loadFnoUniverse();
    expect(isKnownFnoSymbol("ZZLOADED")).toBe(true);
  });

  it("throws when the proxy has nothing, so the caller keeps the built-in list", async () => {
    reply(null);
    await expect(loadFnoUniverse()).rejects.toThrow();
    reply([]);
    await expect(loadFnoUniverse()).rejects.toThrow();
  });
});
