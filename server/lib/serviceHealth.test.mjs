import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HEALTH_INTERVAL_MS, createServiceHealth, ping, shownUrl } from "./serviceHealth.mjs";

describe("service health", () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => void vi.useRealTimers());

  it("checks every 15 minutes and moves `since` only when the status changes", async () => {
    let down = false;
    const check = vi.fn(async () => { if (down) throw new Error("Not answering"); });
    const health = createServiceHealth([{ id: "a", name: "A", use: "", check }, { id: "b", name: "B", use: "", check: null }]);
    const a = () => health.status().services[0];
    health.start();
    expect(a()).toMatchObject({ status: "unknown", since: null });

    await vi.advanceTimersByTimeAsync(30_000);
    const first = Date.now();
    expect(a()).toMatchObject({ status: "up", since: first, error: null });
    expect(health.status()).toMatchObject({ checkedAt: first, nextCheckAt: first + HEALTH_INTERVAL_MS });

    await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(2);
    expect(a().since).toBe(first);

    down = true;
    await vi.advanceTimersByTimeAsync(HEALTH_INTERVAL_MS);
    expect(a()).toMatchObject({ status: "down", since: first + 2 * HEALTH_INTERVAL_MS, error: "Not answering" });
    expect(health.status().services[1]).toMatchObject({ status: "off", since: null });

    health.stop();
    await vi.advanceTimersByTimeAsync(2 * HEALTH_INTERVAL_MS);
    expect(check).toHaveBeenCalledTimes(3);
  });

  it("does not ask the services again within 10 seconds", async () => {
    const check = vi.fn(async () => {});
    const health = createServiceHealth([{ id: "a", name: "A", use: "", check }]);
    await Promise.all([health.check(), health.check()]);
    await health.check();
    expect(check).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    await health.check();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it("takes the address and `not set up` from the check, and hides a password in an address", async () => {
    const health = createServiceHealth([
      { id: "a", name: "A", use: "", where: "old", check: async () => ({ where: "new" }) },
      { id: "b", name: "B", use: "", check: async () => ({ off: true }) },
    ]);
    await health.check();
    expect(health.status().services).toMatchObject([{ status: "up", where: "new" }, { status: "off", where: null }]);
    expect(shownUrl("http://me:secret@127.0.0.1:8124/x?y=1")).toBe("http://127.0.0.1:8124");
    expect(shownUrl("secret")).toBe("Invalid address");
  });

  it("counts an HTTP error as down, unless any answer will do", async () => {
    const fetchImpl = async () => new Response("", { status: 404 });
    await expect(ping("http://x", { fetchImpl })).rejects.toThrow("HTTP 404");
    await expect(ping("http://x", { fetchImpl, anyStatus: true })).resolves.toBeUndefined();
    await expect(ping("http://x", { fetchImpl: async () => { throw new TypeError("fetch failed"); } })).rejects.toThrow("Not answering");
  });
});
