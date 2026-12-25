/**
 * NSE's two public MCP servers, called as plain JSON-RPC (no sign-in, no session). Cash market only:
 * the live one is refreshed every minute, the bhavcopy one holds five years of daily files. Neither has option
 * chains, open interest, FII/DII, holidays or events.
 */
const URLS = { live: "https://mcp.nseindia.in/cmmkt/mcp", daily: "https://mcp.nseindia.in/bhavcopy/cm/mcp" };
const MAX_ROWS = 500; // most rows cm_get_equity_stocks returns, without saying that it cut the list
const AFTER = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&-"];
/** The live server shortens these; the rest of the app knows NSE's full names. */
const FULL_NAME = { "NIFTY HEALTHCARE": "NIFTY HEALTHCARE INDEX", "NIFTY CONSR DURBL": "NIFTY CONSUMER DURABLES" };
const MONTHS = "JanFebMarAprMayJunJulAugSepOctNovDec";
const r2 = (v) => Math.round(v * 100) / 100;

/** "23-Dec-2026 15:40:00" (IST) → ms; NaN when it is not a time. */
export function nseTimeMs(s) {
  const m = /^(\d{2})-(\w{3})-(\d{4}) (\d{2}:\d{2}(?::\d{2})?)$/.exec(s ?? "");
  return m ? Date.parse(`${m[3]}-${String(MONTHS.indexOf(m[2]) / 3 + 1).padStart(2, "0")}-${m[1]}T${m[4]}+05:30`) : NaN;
}

/** `request(url, init)` is a fetch that throws on an HTTP error. */
export function createNseMcp(request) {
  async function call(server, name, args) {
    const res = await request(URLS[server], {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const text = await res.text();
    const msg = JSON.parse(/^(event|data|id|:)/.test(text) ? text.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("") : text);
    const body = msg.result?.content?.[0]?.text;
    if (msg.error || msg.result?.isError || !body) throw new Error(`NSE ${name}: ${msg.error?.message ?? body ?? "empty answer"}`);
    const data = JSON.parse(body);
    if (data.error) throw new Error(`NSE ${name}: ${data.error}`);
    return data;
  }

  /** Every index, in the shape of the NSE website's allIndices. */
  async function indices() {
    const d = await call("live", "cm_get_live_indices", { group: "", nameFilter: "" });
    const data = Object.values(d.indices ?? {}).flat().map((r) => ({
      index: FULL_NAME[r.indexName] ?? r.indexName, last: r.last, variation: r.change, percentChange: r.percChange,
      open: r.open, high: r.high, low: r.low, previousClose: r.previousClose,
    }));
    if (!data.length) throw new Error("NSE returned no indices");
    return { data, timestamp: d.nseTimestamp, cachedAt: nseTimeMs(d.nseTimestamp) };
  }

  async function startingWith(prefix) {
    const rows = (await call("live", "cm_get_equity_stocks", { limit: MAX_ROWS, symbolFilter: prefix })).stocks ?? [];
    if (rows.length < MAX_ROWS) return rows;
    const deeper = [];
    for (const c of AFTER) deeper.push(...(await startingWith(prefix + c)));
    return [...rows, ...deeper];
  }

  /** NSE's official closes of the newest daily file. */
  async function closes(symbols) {
    const out = new Map();
    for (let i = 0; i < symbols.length; i += 50) {
      const { quotes } = await call("daily", "get_bulk_quote", { symbols: symbols.slice(i, i + 50) });
      for (const q of quotes ?? []) if (q.close > 0) out.set(q.symbol, q);
    }
    return out;
  }

  /** Quotes of these shares, in the shape of the NSE website's equity-stockIndices. */
  async function stocks(symbols) {
    const initials = [...new Set(symbols.map((s) => s[0]))];
    const found = new Map();
    for (let i = 0; i < initials.length; i += 4) {
      for (const r of (await Promise.all(initials.slice(i, i + 4).map(startingWith))).flat()) {
        if (r.lastTradedPrice > 0 && (r.series === "EQ" || !found.has(r.symbol))) found.set(r.symbol, r);
      }
    }
    const rows = symbols.flatMap((s) => found.get(s) ?? []);
    if (!rows.length) throw new Error("NSE returned none of these shares");
    const at = rows.reduce((m, r) => (r.latestTimestamp > m ? r.latestTimestamp : m), "");
    // After the session the live server still has the last trade; the official close comes with the daily file.
    const official = at.slice(11) >= "15:40" ? await closes(symbols).catch(() => new Map()) : new Map();
    const data = rows.map((r) => {
      // preClosePrice is not adjusted on a split's ex-date; the change is.
      const prev = r.lastTradedPrice - r.change;
      const q = official.get(r.symbol);
      const last = q && q.date === r.latestTimestamp.slice(0, 10) ? q.close : r.lastTradedPrice;
      return {
        symbol: r.symbol, lastPrice: last, change: r2(last - prev), pChange: prev > 0 ? r2((last / prev - 1) * 100) : 0, previousClose: r2(prev),
        open: r.openPrice, dayHigh: r.highPrice, dayLow: r.lowPrice, totalTradedVolume: r.volume,
      };
    });
    return { data, cachedAt: Date.parse(`${at.replace(" ", "T")}+05:30`) };
  }

  /** Daily candles of an index from `fromIso` to the newest file, oldest first. */
  async function indexHistory(indexName, fromIso) {
    const rows = [];
    let endDate = "";
    // Five years is all the server keeps, one year a call.
    for (let page = 0; page < 6; page++) {
      const d = await call("daily", "get_index_history", { indexName, months: 12, endDate });
      rows.unshift(...(d.data ?? []));
      if (!d.data?.length || !d.next_end_date || d.next_end_date < fromIso) break;
      endDate = d.next_end_date;
    }
    return rows.filter((r) => r.date >= fromIso && r.close > 0);
  }

  return { indices, stocks, indexHistory };
}
