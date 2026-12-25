import { afterEach, describe, expect, it, vi } from "vitest";

// A connected, integrated Zerodha account and no Dhan keys.
vi.mock("@/lib/brokerConfig", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getActiveBroker: () => ({ brokerId: "zerodha", values: { apiKey: "k" } }),
  getBrokerInfo: () => ({ integrated: true }),
  getDhanCredentials: () => null,
}));

import { fetchChainMulti, fetchLiveOptionChain } from "@/lib/marketApi";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

const BROKER_CACHED_AT = Date.parse("2026-12-16T10:00:00Z");

function brokerChain(url: string): Response | null {
  if (!url.includes("/api/broker-proxy")) return null;
  if (url.includes("option-chain"))
    return json({
      status: "success",
      afterHours: true,
      cachedAt: BROKER_CACHED_AT,
      expiry: "2026-12-22",
      data: { last_price: 25000, oc: { "25000": { ce: { last_price: 100, oi: 10 }, pe: { last_price: 90, oi: 12 } } } },
    });
  return json({ data: ["2026-12-22"] });
}

const nseStale = (cachedAt: number) => ({
  stale: true,
  cachedAt,
  records: {
    underlyingValue: 25010,
    expiryDates: ["22-Dec-2026"],
    data: [
      { strikePrice: 25000, expiryDate: "22-Dec-2026", CE: { lastPrice: 101, openInterest: 5 }, PE: { lastPrice: 91, openInterest: 6 } },
      { strikePrice: 25050, expiryDate: "22-Dec-2026", CE: { lastPrice: 80, openInterest: 5 }, PE: { lastPrice: 110, openInterest: 6 } },
    ],
  },
});

afterEach(() => vi.unstubAllGlobals());

describe("fetchLiveOptionChain keeps a stale broker chain as a fallback", () => {
  it("returns the stale broker chain (marked stale) when Dhan is not configured and NSE fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const b = brokerChain(url);
        if (b) return b;
        if (url.includes("/api/dhan-proxy")) return json({ error: "No Dhan keys" }, 401);
        if (url.includes("/api/nse-proxy")) return json({ error: "NSE blocked" }, 502);
        return json({}, 404);
      }),
    );
    const r = await fetchLiveOptionChain("NIFTY");
    expect(r.source).toBe("zerodha");
    expect(r.stale).toBe(true);
    expect(r.afterHours).toBe(true);
    expect(r.cachedAt).toBe(BROKER_CACHED_AT);
    expect(r.expiry).toBe("2026-12-22");
    expect(r.chain.find((row) => row.strikePrice === 25000)?.ce.ltp).toBe(100);
  });

  it("prefers a newer stale NSE copy over an older stale broker chain", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const b = brokerChain(url);
        if (b) return b;
        if (url.includes("/api/dhan-proxy")) return json({ error: "No Dhan keys" }, 401);
        return json(nseStale(BROKER_CACHED_AT + 60_000));
      }),
    );
    const r = await fetchLiveOptionChain("NIFTY");
    expect(r.source).toBe("nse");
    expect(r.stale).toBe(true);
    expect(r.cachedAt).toBe(BROKER_CACHED_AT + 60_000);
  });

  it("prefers the stale broker chain over an older stale NSE copy", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const b = brokerChain(url);
        if (b) return b;
        if (url.includes("/api/dhan-proxy")) return json({ error: "No Dhan keys" }, 401);
        return json(nseStale(BROKER_CACHED_AT - 60_000));
      }),
    );
    const r = await fetchLiveOptionChain("NIFTY");
    expect(r.cachedAt).toBe(BROKER_CACHED_AT);
    expect(r.stale).toBe(true);
    expect(r.afterHours).toBe(true);
  });

  it("uses the listed strikes of NSE's daily file when no source has a chain", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-23T11:00:00Z"), toFake: ["Date"] });
    const row = (expiry: string, strike: number, type: string, close: number, oi: number, volume = 3) => ({ symbol: "RELIANCE", expiry, strike, type, close, settle: close, oi, chgOi: 500, volume, underlyingClose: 1235 });
    const data = [
      row("2026-12-22", 1230, "CE", 5, 500), // expired
      ...[1200, 1220, 1230, 1240, 1260].flatMap((k, i) => [row("2026-12-29", k, "CE", 40 - 8 * i, 1000 + 500 * i), row("2026-12-29", k, "PE", 5 + 8 * i, 1500)]),
      row("2027-01-25", 1240, "CE", 30, 500),
      row("2026-12-29", 0, "FUT", 1236, 24_000_000),
    ];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (url.includes("/api/x/bhavcopy-fo") ? json({ data, meta: { source: "nse", asOf: Date.parse("2026-12-22T18:30:00+05:30"), stale: false } }) : url.includes("/api/x/lot-sizes") ? json({ data: [{ symbol: "RELIANCE", lotSize: 500, byMonth: [{ month: "DEC-26", lotSize: 250 }] }], meta: { source: "nse", asOf: 1, stale: false } }) : json({ error: "down" }, 502))));
    try {
      const r = await fetchLiveOptionChain("RELIANCE");
      expect(r.chain.map((c) => c.strikePrice)).toEqual([1200, 1220, 1230, 1240, 1260]);
      expect(r).toMatchObject({ source: "nse", stale: true, expiry: "2026-12-29", spotPrice: 1235, asOf: Date.parse("2026-12-22T15:30:00+05:30") });
      expect(r.expiries.map((e) => e.value)).toEqual(["2026-12-29", "2027-01-25"]);
      expect(r.chain[0].ce).toMatchObject({ ltp: 40, oi: 1000, volume: 750 }); // 3 contracts of the December lot
      expect(r.reason).toContain("22 Dec 2026");
      expect((await fetchLiveOptionChain("RELIANCE", "2027-01-25")).chain).toHaveLength(1);
      const multi = await fetchChainMulti("RELIANCE", "next3");
      expect(multi.data).toMatchObject({ symbol: "RELIANCE", spot: 1235 });
      expect(multi.data?.expiries.map((e) => e.expiry)).toEqual(["2026-12-29", "2027-01-25"]);
      expect(multi.meta).toMatchObject({ source: "nse", stale: true, reason: expect.stringContaining("22 Dec 2026") });
      expect((await fetchChainMulti("RELIANCE", ["2027-01-25"])).data?.expiries).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("still throws when every source fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network down"); }));
    await expect(fetchLiveOptionChain("NIFTY")).rejects.toThrow();
  });
});
