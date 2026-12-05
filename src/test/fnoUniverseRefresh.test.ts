// @vitest-environment node
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM module without type declarations
import { diffFnoUniverse, parseLotSizes, refreshFnoUniverse } from "../../proxy-server.mjs";

type Row = { symbol: string; underlying: string; lotSize: number; byMonth: Array<{ month: string; lotSize: number }> };
const row = (symbol: string, ...lots: number[]): Row => ({
  symbol,
  underlying: symbol,
  lotSize: lots[0],
  byMonth: lots.map((lotSize, i) => ({ month: ["DEC-26", "JAN-27", "FEB-27"][i], lotSize })),
});

/** A lot-size CSV in NSE's layout: a header row naming SYMBOL, then one row per underlying. */
const csv = (rows: Array<[string, number, number]>) =>
  ["Underlying,SYMBOL,DEC-26,JAN-27", ...rows.map(([s, a, b]) => `${s} Ltd,${s},${a},${b}`)].join("\n");
const many = (n: number, extra: Array<[string, number, number]> = []) =>
  csv([...Array.from({ length: n }, (_, i): [string, number, number] => [`SYM${i}`, 100, 100]), ...extra]);

describe("diffFnoUniverse", () => {
  it("reports new symbols, removed symbols and lot changes", () => {
    const prev = [row("A", 100, 100), row("B", 50, 50), row("C", 10, 10)];
    const next = [row("A", 100, 120), row("B", 50, 50), row("D", 5, 5)];
    // A's JAN-27 lot went from 100 to 120: a change in a month both files list.
    expect(diffFnoUniverse(prev, next)).toEqual({ added: ["D"], removed: ["C"], changed: ["A"] });
  });

  it("does not call a month roll a change", () => {
    const prev = [{ ...row("A", 100, 100), byMonth: [{ month: "DEC-26", lotSize: 100 }, { month: "JAN-27", lotSize: 100 }] }];
    const next = [{ ...row("A", 100, 100), byMonth: [{ month: "JAN-27", lotSize: 100 }, { month: "FEB-27", lotSize: 100 }] }];
    expect(diffFnoUniverse(prev, next).changed).toEqual([]);
  });

  it("treats everything as new when there is no previous copy", () => {
    expect(diffFnoUniverse(null, [row("A", 1, 1)]).added).toEqual(["A"]);
  });
});

describe("refreshFnoUniverse", () => {
  let dir = "";
  afterEach(async () => { if (dir) await rm(dir, { recursive: true, force: true }); dir = ""; });
  const setup = async () => { dir = await mkdtemp(join(tmpdir(), "fno-")); return join(dir, "fno-universe.json"); };

  it("saves the first copy, then reports what the next day changed", async () => {
    const file = await setup();
    const first = await refreshFnoUniverse({ file, now: 1, fetchText: async () => many(120) });
    expect(first.first).toBe(true);
    const second = await refreshFnoUniverse({ file, now: 2, fetchText: async () => many(120, [["ANGELONE", 2500, 2500]]) });
    expect(second.first).toBe(false);
    expect(second.diff.added).toEqual(["ANGELONE"]);
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(saved.updatedAt).toBe(2);
    expect(saved.rows.find((r: Row) => r.symbol === "ANGELONE")?.lotSize).toBe(2500);
  });

  it("keeps the saved copy when the file is truncated or the fetch fails", async () => {
    const file = await setup();
    await refreshFnoUniverse({ file, now: 1, fetchText: async () => many(120) });
    await expect(refreshFnoUniverse({ file, now: 2, fetchText: async () => many(5) })).rejects.toThrow(/expected at least/);
    await expect(refreshFnoUniverse({ file, now: 3, fetchText: async () => { throw new Error("403"); } })).rejects.toThrow("403");
    const saved = JSON.parse(await readFile(file, "utf8"));
    expect(saved.updatedAt).toBe(1);
    expect(saved.rows).toHaveLength(120);
  });
});

describe("parseLotSizes", () => {
  const file = [
    "UNDERLYING,SYMBOL,DEC-26,JAN-27",
    "NIFTY 50,NIFTY,65,65",
    "NIFTY FPI 150,NIFTYFPI,1100,1100",
    "Derivatives on Individual Securities,Symbol,DEC-26,JAN-27",
    "ANGEL ONE LTD,ANGELONE,2500,2500",
  ].join("\n");

  it("marks the rows before the second header as indices and the rest as stocks", () => {
    expect(parseLotSizes(file).map((r: { symbol: string; kind: string }) => [r.symbol, r.kind])).toEqual([
      ["NIFTY", "INDEX"],
      ["NIFTYFPI", "INDEX"],
      ["ANGELONE", "STOCK"],
    ]);
  });

  it("leaves kind off when there is no second header, instead of calling every row an index", () => {
    const rows = parseLotSizes(csv([["ANGELONE", 2500, 2500]]));
    expect(rows).toHaveLength(1);
    expect(rows[0]).not.toHaveProperty("kind");
  });
});
