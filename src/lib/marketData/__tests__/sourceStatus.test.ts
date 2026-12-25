import { describe, expect, it } from "vitest";
import { tradingViewStatus, zerodhaStatus } from "@/lib/marketData/sourceStatus";

const up = (lastSuccess: number | null, lastFailure: number | null, lastError: string | null = null) => ({ lastSuccess, lastFailure, lastError, blockedUntil: null });

describe("source status", () => {
  it("says what Zerodha needs, and shows a refused token over an older success", () => {
    expect(zerodhaStatus({ hasKeys: false, feedConnected: false }).detail).toMatch(/access token/);
    expect(zerodhaStatus({ hasKeys: true, feedConnected: false }).state).toBe("idle");
    expect(zerodhaStatus({ hasKeys: true, feedConnected: false, upstream: up(2, 1) }).state).toBe("live");
    expect(zerodhaStatus({ hasKeys: true, feedConnected: false, upstream: up(1, 2, "Token expired") })).toEqual({ state: "offline", detail: "Token expired" });
  });

  it("follows the last check of the TradingView container", () => {
    expect(tradingViewStatus().state).toBe("idle");
    expect(tradingViewStatus(up(2, 1)).state).toBe("live");
    expect(tradingViewStatus(up(1, 2)).state).toBe("offline");
  });
});
