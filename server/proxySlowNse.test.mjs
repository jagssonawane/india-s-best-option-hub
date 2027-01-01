import { expect, it, vi } from "vitest";

vi.stubGlobal("fetch", async () => {
  throw new Error("no network in tests");
});
const { inTime } = await import("../proxy-server.mjs");
const { CACHE_ROOT } = await import("./lib/cacheDir.mjs");

it("gives up on a slow answer, and keeps tests out of the app's saved answers", async () => {
  await expect(inTime(Promise.resolve(5), 1000)).resolves.toBe(5);
  await expect(inTime(new Promise(() => undefined), 5)).rejects.toThrow("within 5 ms");
  expect(CACHE_ROOT).not.toContain(".cache");
});
