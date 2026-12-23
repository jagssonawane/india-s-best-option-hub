import { describe, expect, it, vi } from "vitest";
import { createScanRecorder, parseRecordQuery } from "./scanRecorder.mjs";

const SCAN = { at: 1_000_000, day: "2026-12-21", scanner: "r1r3", level: "r2", require: false, checked: 5, complete: false, rows: [{ symbol: "AAA", side: "BUY", status: "watching", signalAt: null, entry: null, stop: null, exit: null, last: 9, resultPct: null, money: null }] };

describe("screener record", () => {
  it("keeps scans while the database is down and writes them in order when it is back", async () => {
    let up = false;
    const calls = [];
    const fetchImpl = vi.fn(async (u, init) => {
      if (!up) throw new Error("ECONNREFUSED");
      calls.push([u.searchParams.get("query"), init.body]);
      return { ok: true, text: async () => "" };
    });
    const rec = createScanRecorder({ url: "http://127.0.0.1:1", password: "pw", fetchImpl });
    await rec.save(SCAN);
    await rec.save({ ...SCAN, scanner: "fire", complete: true });
    expect(rec.status()).toMatchObject({ waiting: 2, lastSavedAt: null, error: expect.stringContaining("not answering") });
    up = true;
    await rec.flush();
    expect(rec.status()).toMatchObject({ waiting: 0, lastSavedAt: 1_000_000, error: null });
    const inserts = calls.filter(([q]) => q?.startsWith("INSERT"));
    expect(inserts.map(([q]) => q.split(" ")[2])).toEqual(["nk_scans", "nk_scan_runs", "nk_scans", "nk_scan_runs"]);
    expect(JSON.parse(inserts[3][1])).toMatchObject({ scanner: "fire", level: "", complete: 1, listed: 1 });
    expect(fetchImpl.mock.calls[0][0].toString()).not.toContain("pw");
  });

  it("reports a failed read instead of an empty record", async () => {
    const rec = createScanRecorder({ url: "http://127.0.0.1:1", fetchImpl: async () => ({ ok: false, text: async () => "Code: 516" }) });
    expect(await rec.read({ scanner: "fire", level: "r2", require: false, from: "2026-12-01", to: "2026-12-02" })).toMatchObject({ error: expect.stringContaining("516"), rows: [] });
  });

  it("rejects bad queries", () => {
    const ok = { scanner: "r1r3", level: "r2", require: "false", from: "2026-12-01", to: "2026-12-02" };
    expect(parseRecordQuery(new URLSearchParams(ok))).toMatchObject({ require: false });
    for (const bad of [{ scanner: "x" }, { level: "r3" }, { require: "no" }, { from: "2026-02-31" }, { from: "2026-12-03" }, { from: "2024-01-01" }])
      expect(() => parseRecordQuery(new URLSearchParams({ ...ok, ...bad }))).toThrow();
  });
});
