import { describe, expect, it } from "vitest";
import { createNseMcp, nseTimeMs } from "./nseMcp.mjs";

/** Answers recorded on 23 Dec 2026, shortened. */
const row = (symbol, over) => ({ symbol, series: "EQ", openPrice: 10, highPrice: 12, lowPrice: 9, preClosePrice: 10, lastTradedPrice: 11, change: 1, perChange: 10, volume: 5, latestTimestamp: "2026-12-23 16:00:27", ...over });
const server = (tools) => {
  const calls = [];
  const mcp = createNseMcp(async (_url, init) => {
    const { name, arguments: args } = JSON.parse(init.body).params;
    calls.push([name, args]);
    return new Response(JSON.stringify({ result: { content: [{ text: JSON.stringify(tools[name](args)) }] } }));
  });
  return { mcp, calls };
};

describe("NSE MCP servers", () => {
  const BOSCH = row("BOSCHLTD", { preClosePrice: 54735, lastTradedPrice: 3270, change: 535 });
  const PAISA = row("5PAISA", { preClosePrice: 299.8, lastTradedPrice: 303, change: 3.2 });
  const listed = ({ symbolFilter }) => ({ stocks: [BOSCH, PAISA].filter((r) => r.symbol.startsWith(symbolFilter)) });

  it("measures a split stock against the adjusted close and uses the official close after the session", async () => {
    const { mcp } = server({ cm_get_equity_stocks: listed, get_bulk_quote: () => ({ quotes: [{ symbol: "5PAISA", close: 298.95, date: "2026-12-23" }, { symbol: "BOSCHLTD", close: 54735, date: "2026-12-22" }] }) });
    const { data, cachedAt } = await mcp.stocks(["BOSCHLTD", "5PAISA", "GONE"]);
    expect(data.map((d) => [d.symbol, d.lastPrice, d.previousClose, d.pChange])).toEqual([["BOSCHLTD", 3270, 2735, 19.56], ["5PAISA", 298.95, 299.8, -0.28]]);
    expect(cachedAt).toBe(Date.parse("2026-12-23T16:00:27+05:30"));
  });

  it("asks for longer prefixes when a list comes back full", async () => {
    const full = Array.from({ length: 500 }, (_, i) => row(`SA${i}`));
    const { mcp } = server({ cm_get_equity_stocks: ({ symbolFilter: f }) => ({ stocks: f === "S" ? full : f === "SZ" ? [row("SZLAST")] : [] }), get_bulk_quote: () => ({ quotes: [] }) });
    expect((await mcp.stocks(["SZLAST"])).data).toHaveLength(1);
  });

  it("gives indices the names and time the app knows", async () => {
    const { mcp } = server({ cm_get_live_indices: () => ({ nseTimestamp: "23-Dec-2026 15:40:00", indices: { sectoral: [{ indexName: "NIFTY HEALTHCARE", last: 19208.6, change: 58.7, percChange: 0.31, previousClose: 19149.9 }] } }) });
    const out = await mcp.indices();
    expect(out.data[0]).toMatchObject({ index: "NIFTY HEALTHCARE INDEX", variation: 58.7, percentChange: 0.31 });
    expect(out.cachedAt).toBe(nseTimeMs("23-Dec-2026 15:40:00"));
    expect(out.cachedAt).toBe(Date.parse("2026-12-23T15:40:00+05:30"));
  });

  it("marks an old answer stale only while the market is open", async () => {
    const { fromMcp } = await import("../../proxy-server.mjs");
    const at = (s) => new Date(`2026-12-${s}+05:30`);
    const stale = async (data, now) => (await fromMcp(async () => ({ cachedAt: +at(data) }), at(now))).stale === true;
    expect(await Promise.all([stale("23T15:40:00", "24T08:00:00"), stale("23T15:40:00", "24T09:16:00"), stale("24T10:58:00", "24T11:00:00")])).toEqual([false, true, false]);
  }, 30_000);

  it("joins the yearly pages of an index and reports the server's own errors", async () => {
    const pages = { "": { data: [{ date: "2026-01-05", close: 9 }], next_end_date: "2025-12-23" }, "2025-12-23": { data: [{ date: "2025-06-01", close: 7 }, { date: "2025-12-01", close: 8 }], next_end_date: "2024-12-23" } };
    const { mcp, calls } = server({ get_index_history: ({ endDate }) => pages[endDate], cm_get_live_indices: () => ({ error: "cache is empty" }) });
    expect((await mcp.indexHistory("India VIX", "2025-07-01")).map((r) => r.close)).toEqual([8, 9]);
    expect(calls).toHaveLength(2);
    await expect(mcp.indices()).rejects.toThrow("cache is empty");
  });
});
