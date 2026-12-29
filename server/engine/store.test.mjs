import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEngineStore, createTriggerLog, istDateOf } from "./store.mjs";

const dirs = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "engine-store-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("engine store", () => {
  it("keeps secrets in a 0600 file and clears keys set to null", () => {
    const s = createEngineStore(join(tmp(), "engine"));
    s.setSecrets({ telegramToken: "123:abc", telegramChatId: "42" });
    if (process.platform !== "win32") expect(statSync(s.secretsFile).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(s.secretsFile, "utf8"))).toEqual({ telegramToken: "123:abc", telegramChatId: "42" });
    s.setSecrets({ telegramToken: null });
    expect(s.secrets()).toEqual({ telegramChatId: "42" });
    // A fresh store reads the same file back.
    expect(createEngineStore(s.dir).secrets()).toEqual({ telegramChatId: "42" });
  });

  it("round-trips state", () => {
    const s = createEngineStore(join(tmp(), "engine"));
    expect(s.loadState()).toBeNull();
    s.saveState({ enabled: false, rules: [{ id: "a" }] });
    expect(s.loadState()).toEqual({ enabled: false, rules: [{ id: "a" }] });
  });
});

describe("trigger log", () => {
  it("paginates with a seq cursor, oldest first, across day files", async () => {
    const dir = tmp();
    let t = Date.parse("2026-12-15T05:00:00Z");
    const log = createTriggerLog(dir, { now: () => t });
    for (let i = 0; i < 5; i++) await log.append({ id: `e${i}`, title: `E${i}` });
    t += 86_400_000; // next IST day
    for (let i = 5; i < 8; i++) await log.append({ id: `e${i}`, title: `E${i}` });
    expect(readdirSync(dir).sort()).toEqual(["2026-12-15.ndjson", "2026-12-16.ndjson"]);

    const p1 = await log.read({ since: 0, limit: 3 });
    expect(p1.entries.map((e) => e.id)).toEqual(["e0", "e1", "e2"]);
    expect(p1.next).toBe(p1.entries[2].seq);
    const p2 = await log.read({ since: p1.next, limit: 3 });
    expect(p2.entries.map((e) => e.id)).toEqual(["e3", "e4", "e5"]);
    const p3 = await log.read({ since: p2.next, limit: 3 });
    expect(p3.entries.map((e) => e.id)).toEqual(["e6", "e7"]);
    expect(p3.next).toBeNull();
    // Same-millisecond appends still get unique, increasing seqs.
    const seqs = (await log.read({ limit: 500 })).entries.map((e) => e.seq);
    expect(new Set(seqs).size).toBe(8);
    expect([...seqs].sort((a, b) => a - b)).toEqual(seqs);
  });

  it("gives the newest entries of the wanted types, without the regular updates", async () => {
    let t = Date.parse("2026-12-15T05:00:00Z");
    const log = createTriggerLog(tmp(), { now: () => t });
    for (const [i, type] of ["scan_ict_fx", "scan_fire_update", "scan_ict_fx", "scan_ict_swing", "scan_ict_fx"].entries()) {
      if (i === 3) t += 86_400_000;
      await log.append({ id: `e${i}`, type });
    }
    const ids = async (q) => (await log.read(q)).entries.map((e) => e.id);
    expect(await ids({ newest: true, limit: 2 })).toEqual(["e3", "e4"]);
    expect(await ids({ newest: true, limit: 2, types: ["scan_ict_fx"] })).toEqual(["e2", "e4"]);
    expect(await ids({ newest: true, updates: false })).toEqual(["e0", "e2", "e3", "e4"]);
  });

  it("skips corrupt lines and prunes files older than the retention", async () => {
    const dir = tmp();
    const t = Date.parse("2026-12-17T05:00:00Z");
    writeFileSync(join(dir, "2026-10-01.ndjson"), '{"seq":1,"id":"old"}\n');
    writeFileSync(join(dir, `${istDateOf(t)}.ndjson`), 'garbage\n{"seq":5,"id":"ok"}\n');
    const log = createTriggerLog(dir, { now: () => t, retentionDays: 30 });
    expect((await log.read({ since: 0 })).entries.map((e) => e.id)).toEqual(["ok"]);
    expect(await log.prune()).toBe(1);
    expect(readdirSync(dir)).toEqual([`${istDateOf(t)}.ndjson`]);
  });
});
