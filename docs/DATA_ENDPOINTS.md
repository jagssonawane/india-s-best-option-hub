# Data endpoints

Everything the browser fetches goes through the local proxy (`proxy-server.mjs`, default
`http://127.0.0.1:4002`). The browser talks to it through `src/lib/api/proxyClient.ts`.

> Data for education and research. Not investment advice. NSE file formats and URLs change without
> notice; anything marked *verify* below should be checked against the live source before release.

## Running the proxy

| Env var | Default | Meaning |
| --- | --- | --- |
| `PROXY_PORT` | `4002` | HTTP and WebSocket port |
| `PROXY_HOST` | `127.0.0.1` | Bind address. Use `0.0.0.0` only inside a container. |
| `PROXY_ALLOWED_ORIGINS` | – | Extra comma-separated origins for CORS and the WebSocket. `http://localhost` and `http://127.0.0.1` on ports 8080, 5173 and 4001 are always allowed. |
| `DHAN_CLIENT_ID`, `DHAN_ACCESS_TOKEN` | – | Optional server-side Dhan keys. Browser keys sent as headers take priority. |
| `PROXY_TRUSTED_NETS` | – | Comma-separated IPv4 addresses, IPv4 CIDRs or IPv6 addresses (besides loopback) that may use the `.env` Dhan keys and the `/ws` live feed. Decided by the socket address, never by the `Origin` header. The Docker image sets `172.16.0.0/12` (the bridge gateway). |

### Behind a corporate or inspecting proxy

Outbound calls (Dhan, NSE, Yahoo) must go through the network's proxy and trust its CA when it
re-signs TLS.

- **Node proxy.** Node's `fetch` ignores `HTTPS_PROXY` unless told otherwise. Start it with
  `NODE_USE_ENV_PROXY=1` (Node 22.21+ / 24.5+; it then honours `HTTPS_PROXY`, `HTTP_PROXY` and
  `NO_PROXY`) and point `NODE_EXTRA_CA_CERTS` at the proxy's CA bundle (PEM):

  ```sh
  NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://proxy.corp:8080 NODE_EXTRA_CA_CERTS=/path/to/corp-ca.pem node proxy-server.mjs
  ```

  Without `NODE_USE_ENV_PROXY` every upstream call fails with "fetch failed" or times out, and the
  app falls back to saved copies and sample data.
- **Rust proxy** (desktop app, `proxy-rs`). It reads `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY`
  itself and trusts the platform's native roots, the bundled webpki roots, and every certificate in
  `SSL_CERT_FILE`, `SSL_CERT_DIR` (`:`-separated directories) and `NODE_EXTRA_CA_CERTS`, so the same
  CA variable serves both proxies (`crates/proxy-rs/src/tls.rs`). A CA installed in the OS store
  (Keychain, Windows certificate store, `/etc/ssl/certs`) needs no variable at all.

Security behaviour:

- Requests with an `Origin` header outside the allowlist get `403`. Requests without `Origin` (curl, same machine) are allowed.
- Per-IP token bucket: 80 requests burst, refilled at 25 per second. Over the limit → `429` with `Retry-After: 1`.
- Only `GET` and `OPTIONS` are accepted.
- Inputs are whitelisted: `symbol` `^[A-Z0-9&-]{1,20}$`, dates `yyyy-mm-dd`, expiries `yyyy-mm-dd` or `dd-Mon-yyyy`, intervals `1|5|15|25|60|D`, known exchange segments and instrument types only.
- Every upstream call has a timeout (`AbortSignal.timeout`), and error bodies are stripped of HTML and cut to 160 characters.
- Browser Dhan keys arrive as `x-dhan-client-id` / `x-dhan-access-token` headers and are never logged or cached on disk.

Reliability behaviour:

- Identical concurrent requests are coalesced into one upstream call.
- Rate queues per upstream: Dhan option chain 1 per 3 s, Dhan market quotes (`/marketfeed/ltp`, `ohlc`, `quote`) 1 per 1.1 s, other Dhan calls 1 per 250 ms, NSE API 1 per 350 ms, NSE archives 1 per 300 ms. Dhan answers a burst of quote calls with `805 Too many requests`, and its 429 back-off is kept per lane (option chain, quotes, other) so one lane cannot freeze the others.
- In-memory LRU cache (600 entries) with per-route TTLs.
- `429` responses honour `Retry-After`; while blocked the proxy serves the last good copy with `stale: true`.
- If `www.nseindia.com` answers `403` (Akamai bot block), times out or refuses the connection, NSE API calls back off for 60 s and queued NSE calls fail at once (before, each waited out its own 8–15 s timeouts, up to about 45 s per call, which delayed every Dhan fallback behind it). NSE archive files (`nsearchives.nseindia.com`) keep working.
- NSE's two MCP servers are called directly as JSON-RPC (`server/lib/nseMcp.mjs`; `services/market-lab/sx/nse.py` in the swing engine): `https://mcp.nseindia.in/cmmkt/mcp` (live) and `https://mcp.nseindia.in/bhavcopy/cm/mcp` (daily files, five years). No sign-in. Cash market only: option chains, OI, participant data, FII/DII, bans, holidays, events and filings still come from NSE's website and daily files. Daily share prices there are not adjusted for splits, so charts keep their other sources. The Rust proxy does not use them yet.
- Last-good copies are written atomically to `.cache/` (18 h for live data, 14 days for dated archive files) and reloaded on start using the key stored inside each file.

## The envelope

All `/api/x/*` routes answer with:

```json
{ "data": <payload or null>, "meta": { "source": "nse", "asOf": 1792208092817, "stale": false, "reason": "optional text" } }
```

| Field | Meaning |
| --- | --- |
| `source` | `dhan` · `nse` · `bse` · `yahoo` · `tv` · `cache` (a last-good copy) · `sample` (never sent by the proxy; used by the client for generated data) |
| `asOf` | Epoch ms of the data itself (for end-of-day files: 18:30 IST on the file date) |
| `stale` | `true` when the payload is a cached copy or `data` is `null` |
| `reason` | Why the data is stale, derived or missing |

HTTP status: `200` with data (fresh or stale), `400` for bad input (`data: null`), `502` when the upstream failed and no last-good copy exists (`data: null`).
`proxyGet()` in the browser never throws; on a network error it returns `data: null` with `meta.reason` `"offline"` (or `"timeout"`).

## Envelope routes

Dates are ISO `yyyy-mm-dd` in IST. "Latest" means today after 19:00 IST, otherwise the previous weekday, walking back up to six weekdays until a file exists.

### `GET /api/x/lot-sizes`
Source: `nsearchives.nseindia.com/content/fo/fo_mktlots.csv`. Cache 6 h.
```ts
Array<{ symbol: string; underlying: string; lotSize: number; byMonth: Array<{ month: string /* "OCT-26" */; lotSize: number }> }>
```
`lotSize` is the first listed month. Feed it to `registerContractSpecs()` to override built-in lot sizes.

### `GET /api/x/holidays?segment=FO|CM|CD|COM`
Source: NSE `/api/holiday-master?type=trading`. Default segment `FO`. Cache 12 h.
```ts
Array<{ date: string; weekday: string; description: string; segment: string }>
```

### `GET /api/x/participant-oi?date=`
Source: `content/nsccl/fao_participant_oi_DDMMYYYY.csv`. Contracts. Omit `date` for the latest file.
```ts
Array<{
  date: string;
  participant: "Client" | "DII" | "FII" | "Pro";
  futIdxLong: number; futIdxShort: number;
  optIdxCallLong: number; optIdxCallShort: number;
  optIdxPutLong: number; optIdxPutShort: number;
  futStkLong: number; futStkShort: number;
}>
```
The `TOTAL` row is dropped. Columns are matched by header name, not position.

### `GET /api/x/participant-oi/history?days=`
Same row shape, for the last `days` available trading days (1–60, default 20), sorted by date then participant. Each dated file is cached for 14 days.

### `GET /api/x/participant-vol?date=`
Source: `fao_participant_vol_DDMMYYYY.csv`. Same row shape as participant OI, values are traded contracts (Long = bought, Short = sold).

### `GET /api/x/fii-stats?date=`
**Derived** from the FII rows of participant OI and participant volume (NSE's `fii_stats_*.xls` is a binary Excel file the proxy does not parse). `meta.reason` says so.
```ts
Array<{
  date: string;
  segment: "Index Futures" | "Index Calls" | "Index Puts" | "Stock Futures";
  longOi: number; shortOi: number; netOi: number; longPct: number;   // longPct = long / (long + short) × 100
  buyVol: number | null; sellVol: number | null; netVol: number | null; // null when the volume file is missing
}>
```

### `GET /api/x/ban-list`
Source: `content/fo/fo_secban.csv`. Cache 30 min.
```ts
{ date: string /* trade date the ban applies to */; symbols: string[] }
```

### `GET /api/x/mwpl`
Source: `archives/nsccl/mwpl/combineoi_DDMMYYYY.zip` (CSV inside). Latest available file. Sorted by `mwplPct` descending.
```ts
Array<{ symbol: string; mwplPct: number; mwpl?: number; oi?: number; limitNextDay?: number }>
```
`mwplPct = oi / mwpl × 100`. A stock enters the ban at 95 %.

### `GET /api/x/vix-history?days=`
Source: NSE's bhavcopy MCP server (`get_index_history`, one year a call); falls back to Yahoo `^INDIAVIX` (then `meta.source = "yahoo"`). `days` 5–730, default 365.
```ts
Array<{ date: string; close: number; open?: number; high?: number; low?: number }>
```

### `GET /api/x/oi-spurts?type=underlyings|contracts`
Source: NSE `/api/live-analysis-oi-spurts-{type}`. Cache 3 min.
```ts
Array<{
  symbol: string;
  instrument?: string; expiry?: string; strike?: number; optionType?: "CE" | "PE" | "FUT";
  category?: "Long build-up" | "Short build-up" | "Short covering" | "Long unwinding";  // contracts only
  ltp?: number; pChange?: number;
  latestOi: number; prevOi: number; chgOi: number; chgOiPct: number;
  volume: number; underlyingValue?: number;
}>
```

### `GET /api/x/most-active?type=contracts|futures&sort=volume|value`
Source: NSE `/api/snapshot-derivatives-equity?index={type}`. Top 20. Cache 2 min.
```ts
Array<{
  symbol: string; instrument: string; expiry: string; strike: number | null; optionType: "CE" | "PE" | "FUT" | null;
  ltp: number; pChange: number; contracts: number;
  turnoverLakh: number; premiumTurnoverLakh: number | null;   // ₹ lakh, as published by NSE (verify)
  oi: number; underlyingValue: number;
}>
```

### `GET /api/x/bhavcopy-fo?date=&symbol=&expiry=&type=`
Source: UDiFF F&O bhavcopy `content/fo/BhavCopy_NSE_FO_0_0_0_YYYYMMDD_F_0000.csv.zip`. Omit `date` for the latest file. Filter with `symbol` (recommended: the full file is about 50,000 rows), `expiry` and `type=FUT` (futures only).
```ts
Array<{
  symbol: string; expiry: string; strike: number /* 0 for futures */; type: "CE" | "PE" | "FUT";
  close: number; settle: number; oi: number; chgOi: number;
  volume: number;            // TtlTradgVol as published (verify units: contracts vs quantity)
  underlyingClose: number;
}>
```

### `GET /api/x/event-calendar`
Source: NSE `/api/event-calendar` (board meetings, results). Cache 6 h.
```ts
Array<{ symbol: string; company: string; purpose: string; description: string; date: string }>
```

### `GET /api/x/bulk-deals` and `GET /api/x/block-deals`
Source: NSE `/api/snapshot-capital-market-largedeal`. Cache 15 min.
```ts
Array<{ date: string; symbol: string; name: string; client: string; side: "BUY" | "SELL"; qty: number; price: number; remarks?: string }>
```

### `GET /api/x/chain-multi?symbol=&expiries=next3|all|<iso,iso,…>`
Dhan when keys are present (one option-chain call per expiry, paced at 1 per 3 s), otherwise NSE option-chain-v3. `all` is capped at 8 expiries. SENSEX and BANKEX need Dhan keys.
Indices use Dhan's fixed `IDX_I` underlyings; F&O stocks (Node proxy) are resolved from Dhan's scrip
master to their `NSE_EQ` security id (only symbols with `OPTSTK` contracts), so stock chains no longer
depend on NSE. The same applies to `/api/dhan-proxy?endpoint=option-chain|expiry-list`.
Dhan sends `oi` and `volume` in **units** (lots × lot size); NSE sends contracts. Client code that
needs contracts uses `inferQtyUnit()` / `contractsDivisor()` from `@/lib/options`.
```ts
{
  symbol: string;
  spot: number;
  expiries: Array<{
    expiry: string;
    chain: Array<{ strikePrice: number; ce: Leg; pe: Leg }>;
  }>;
}
// Leg = OptionLegDataExt from src/lib/types/market.ts:
// { ltp, oi, oiChange, volume, iv /* % */, delta, gamma, theta, vega, bidPrice, askPrice,
//   change?, pChange?, prevClose?, bidQty?, askQty?, securityId? }
// NSE legs carry zero Greeks; enrich them client-side with enrichChain() from @/lib/options.
```
`fetchChainMulti()` and the single-chain Dhan path replace the feed's IV and Greeks with
`solveChainGreeks()` (Black-76 from each leg's mid on the put-call parity forward; the feed's IV is
kept as `feedIv`). Dhan solves IV on spot without carry, so its call and put IVs at one strike differ
by 1–2 vol points and deep ITM legs come back as 0% or 59%.
Client hook: `useChainMulti(symbol, expiries)` in `src/hooks/useMarketData.ts` (falls back to a labelled sample chain).

### `GET /api/x/futures-live?symbols=` (Node proxy)
Live near, next and far NSE futures plus the underlying's last price for up to 30 symbols, in one
Dhan `/marketfeed/quote` call (needs Dhan keys; `502` with a reason otherwise). Contracts come from
Dhan's scrip master (`FUTIDX` / `FUTSTK`, unexpired, nearest three). Cache 4 s.
```ts
{
  symbols: Array<{
    symbol: string; spot: number | null; spotPrevClose: number | null;
    contracts: Array<{
      securityId: string; expiry: string; lotSize: number;
      ltp: number | null; prevClose: number | null; open; high; low; avgPrice: number | null;
      volumeQty: number; oiQty: number;   // units (lots × lot size), not contracts
      lastTradeTime: string | null;        // "dd/mm/yyyy hh:mm:ss" IST, as Dhan sends it
    }>;
  }>;
  missing: string[];                       // symbols without NSE futures (BSE indices)
}
```
The Futures page lays these over the end-of-day bhavcopy (`src/lib/futures/live.ts`): OI change is
against yesterday's file, and a contract with no trades today keeps yesterday's price (its last
traded price can be weeks old).

### `GET /api/x/fno-stocks` (Node proxy)
Today's F&O stocks from Zerodha's public instrument file, no sign-in: `{ symbols: string[] }`, under the names this app stores
candles by (LTIM, ICICIPRULI). Cache 1 hour. The page and the engine use it only with 150 names or more.

### `GET /api/x/fno-quotes` (Node proxy)
Every NSE F&O stock's quote in one Dhan `/marketfeed/quote` call (the stocks with option contracts
in Dhan's scrip master, about 216): the fallback for NSE's "securities in F&O" list when
`www.nseindia.com` is blocked or slow. Shape: `{ stocks: FnOStockData[] }` (`src/lib/marketApi.ts`),
change from Dhan's `net_change`, sorted by traded value. Cache 15 s.

### `GET /api/x/iv-history?symbol=&days=`
**Own end-of-day IV and skew history** (Node proxy; the native proxy answers `501 {code: "IV_HISTORY_NOT_PORTED"}`).
`symbol` required (`^[A-Z0-9&-]{1,20}$`), `days` 5–730 (default 365, a calendar window ending today IST).
Rows come from `server/lib/ivHistory.mjs`: after 15:35 IST on trading days (weekdays, NSE F&O holidays skipped),
one row per snapshot-recorder symbol, taken from the closing chain (near, next and monthly expiries), else from
the recorder's last snapshot per expiry of the day. On start, every recorded snapshot day without a row is
backfilled (idempotent). IVs are solved from each option's own price (`server/lib/blackScholes.mjs`, bisection
IV and delta at that IV), OTM legs only. Stored as `<IV_HISTORY_DIR>/<SYMBOL>.ndjson`, kept 2 years.
```ts
{
  symbol: string; days: number; from: string; to: string;
  count: number; minDaysForRank: 60; ready: boolean /* count ≥ 60 */; since: string | null;
  holidaysKnown: boolean;          // false: the NSE holiday list was unreachable, gaps may include holidays
  gaps: string[];                  // trading days from the first row to yesterday with no row (never filled in)
  rows: Array<{
    v: 1; date: string; symbol: string; ts: number; spot: number; source: "snapshot" | "chain";
    expiries: { near; next; monthly: { expiry: string; dte: number } | null };  // monthly: last expiry of its month, ≥ 7 days out
    atm: { near; next; monthly: number | null };   // ATM IV % (IV at K = spot on the OTM smile)
    iv30: number | null;                           // total-variance interpolation of the ATM IVs to 30 days, flat outside
    skewExpiry: string; skewDte: number;           // the expiry closest to 30 days
    iv25c: number | null; iv25p: number | null;    // interpolated in delta between the bracketing strikes
    rr25: number | null;                           // iv25c − iv25p (negative when puts are richer)
    bf25: number | null;                           // (iv25c + iv25p) / 2 − ATM IV
    moneyness: Record<"90" | "95" | "100" | "105" | "110", number | null>;  // IV at K = m % of spot, no extrapolation
    pcr: number | null; maxPain: number | null; pcrExpiry: string | null;   // near expiry, by open interest
  }>;
}
```
`meta.source` is `cache`; `meta.reason` says "Collecting history: N of 60 days" or why there is none.
The browser prefers this history for IV rank and percentile once it has 60 days with an IV30, labelled
"Own history · N days" (`src/lib/volatility/ownHistory.ts`). Settings: `IV_HISTORY=off`, `IV_HISTORY_DIR`.

### `GET` / `POST /api/x/recorder/config`
Snapshot recorder settings (Node proxy; the native proxy answers `501 {code: "RECORDER_CONFIG_NOT_PORTED"}`).
Trusted clients only (loopback or `PROXY_TRUSTED_NETS`, else `403 FORBIDDEN`); a request without an `Origin`
header only from loopback. `POST` takes a JSON body (4 KB at most) with any of
`{ enabled: boolean, symbols: string[] /* ≤ 10 */, intervalSec: 60–180, expiries: 1–3, retentionDays: 1–365 }`;
unknown keys or wrong types → `400 INVALID`. Saved in `RECORDER_CONFIG_PATH` (default `.cache/recorder-config.json`,
mode 0600) and applied at once (the recorder restarts). A `RECORD_*` variable that is set locks its field:
changing a locked field → `409 LOCKED`, sending its current value is accepted.
```ts
{
  config: { enabled: boolean; symbols: string[]; intervalSec: number; expiries: number; retentionDays: number };
  locked: Record<"enabled" | "symbols" | "intervalSec" | "expiries" | "retentionDays", boolean>;
  lockedBy: Partial<Record<…, "RECORD_SYMBOLS" | "RECORD_INTERVAL_SEC" | "RECORD_EXPIRIES" | "RECORD_RETENTION_DAYS">>;
  saved: boolean; savedAt: number | null; running: boolean; lastWriteAt: number | null; lastError: string | null;
  limits: { … };
  disk: { bytes: number; files: number; symbols: Array<{ symbol; bytes; files; from; to }> };
  ivHistory: { enabled: boolean; symbols: number; since: string | null; until: string | null; retentionDays: 730; minDaysForRank: 60; perSymbol: Array<{ symbol; days; from; to }> };
}
```
Errors use the envelope with `data: null`, a `code` and `meta.reason`. Shown in Broker settings → Snapshot recorder.

## Legacy routes (not enveloped)

| Route | Notes |
| --- | --- |
| `GET /api/dhan-proxy?endpoint=option-chain&symbol=&expiry=` | Dhan chain. Empty chains are errors, not "success". On failure: last-good copy with `stale: true, afterHours: true, cachedAt`, else `502 { status: "error", reason }` so the client falls back to NSE. |
| `GET /api/dhan-proxy?endpoint=expiry-list&symbol=` | `UnderlyingSeg: IDX_I`. ISO dates. |
| `GET /api/dhan-proxy?endpoint=ltp&symbol=` | Index LTP. |
| `GET /api/dhan-proxy?endpoint=trade-history&from=&to=&page=` | Past Dhan trades with their charges, pages from 0. |
| `GET /api/dhan-proxy?endpoint=instruments` | Dhan scrip master, parsed (NSE_EQ, NSE_FNO, IDX_I, BSE_FNO). Cache 1 h. |
| `GET /api/dhan-proxy?endpoint=historical&securityId=&exchangeSegment=&instrument=&interval=&fromDate=&toDate=` | Intraday ranges clamped to 90 days. |
| `/api/nse-proxy` with `NSE_SITE=off` | www.nseindia.com is never called: saved copies, else 502. The daily files on nsearchives.nseindia.com are still read. |
| `GET /api/nse-proxy?endpoint=option-chain&symbol=&expiry=` | option-chain-v3 for one expiry, normalised to the legacy `{ records: { expiryDates, data, underlyingValue }, filtered }` shape; legacy endpoint as fallback. Stale copies carry `stale: true, cachedAt`. |
| `GET /api/nse-proxy?endpoint=indices\|equity-derivatives` | From NSE's live MCP server, in the shape of NSE's website JSON, without advances/declines, industry or OI. Refreshed every minute by NSE, 1 to 3 minutes behind; `cachedAt` is the time of the data, `stale: true` when it is over 10 minutes old in the session. After the close, shares get the official close once the daily file is out. |
| `GET /api/nse-proxy?endpoint=market-status\|market-data-pre-open\|fii-dii` | Raw NSE website JSON. |
| `GET /api/source-candles?source=zerodha\|<broker>\|tradingview&symbol=&interval=&fromDate=&toDate=` | Candles from Zerodha (`x-broker-credentials` header or `.env` keys), any other broker that offers history (header only), or the tradingview-scraper container (about 15 minutes late). Intervals 1, 5, 15, 60, D. Same columns as `/api/yahoo-chart`. |
| `source=kitecli` on `/api/source-candles`, `broker=kitecli` on `/api/broker-proxy`, `live=kitecli` on `/api/x/chain-multi` and `/api/x/fno-quotes` | The same data through the Kite CLI service (`server/kitecli`, `KITE_CLI_URL`), with the owner's own sign-in. Trusted clients only; the account endpoints only for the app's pages. The two `/api/x` routes go on to Dhan and NSE when it does not answer. |
| `GET /api/kitecli/status` | `{ running, version, session: { state: ready\|signed-out\|unknown, reason, checkedAt } }` |
| `POST /api/x/engine/source` | `{ live: auto\|kitecli\|zerodha\|dhan }`: the live source the background engine asks first |
| `GET /api/swing/<route>` | Swing engine answers, unchanged: `status`, `sm/live`, `sm/chart`, `sm/quote`, `research`, `lab/trades`, `lab/swing`, `lab/summary`, `lab/journal`, `horizon`, `sector`, `stock`, `search`, `tick`. Other routes and unknown parameters are refused. `503` with reason `swing-engine-off` when the engine is not running. |
| `GET /api/desk/<route>` | Desk service answers: `screen`, `company`, `ai/scan`, `ai/review`, `fx/screen`, `fx/chart`, `fx/live` (newest price and last two candles from MetaTrader), `fx/trades`, `fx/market`, `fx/stage`, `fx/pair`, `fx/bridge`, `fx/sync`, `backtest`, `strategies`, `ict`, `playbook` (trade ideas, each with the US news due), `playbook/table?checks=full\|trend`, `sectors` |
| `POST /api/desk/strategies` | Save one of your own strategies, or `{ remove: id }`. Trusted clients only |
| `GET /api/x/forex-calendar` | Major and medium events of the week from Forex Factory's public feed, cached an hour |
| `GET /api/yahoo-chart?symbol=&interval=&fromDate=&toDate=&priority=` | Yahoo candles; dates are IST calendar days. `priority=background` (stock scans) waits behind chart requests; default `focus`. |
| `GET /api/test-connection` | Checks the Dhan keys (expiry list for NIFTY). |
| `GET /health` | See below. |
| `GET /api/x/service-health?check=1` | Services behind the proxy, checked every 15 minutes: `{ proxy: { version, startedAt }, checkedAt, nextCheckAt, intervalMs, services: [{ id, name, use, where, status ("up"\|"down"\|"unknown"\|"off"), since, error }] }`. `since` is when the status was first seen since the proxy started. `check=1` checks now, at most every 10 seconds. Node proxy only. |

### `/health`
```ts
{
  status: "ok"; version: string; uptime: number;
  websocket: { dhanConnected: boolean; browserClients: number; instrumentsSubscribed: number; cachedTicks: number; lastDisconnectCode: number | null };
  upstreams: Record<"dhan" | "nse" | "bse" | "yahoo", { lastSuccess: number | null; lastFailure: number | null; lastError: string | null; blockedUntil: number | null }>;
  sources: { dhan: boolean /* keys in .env */; nse: true; yahoo: true };
  cache: { entries: number; lastGood: number; inflight: number };
  security: { host: string; allowedOrigins: string[] };
}
```

## Live feed WebSocket (`/ws`)

Browser → proxy messages:

```json
{ "type": "configure", "clientId": "1000000001", "accessToken": "eyJ…" }
{ "type": "subscribe", "instruments": [{ "ExchangeSegment": "NSE_FNO", "SecurityId": "43210" }] }
```
`subscribe` takes 1–100 instruments per message (known segments, numeric ids); the proxy keeps up to 4,000 and resubscribes after reconnects. More than 30 messages in 10 s are ignored.

Proxy → browser messages:

- Status: `{ type: "status", connected, dhanConnected, disconnectCode, message, instrumentCount }`
- Ticks keyed by `key = "<segment>:<securityId>"`, for example `IDX_I:13`:
  `{ key, type: "ticker"|"quote"|"oi"|"prevClose"|"full", exchangeSegment, securityId, symbol, ltp, ltq, ltt, avgPrice, volume, totalBuyQty, totalSellQty, open, high, low, close, prevClose, prevOI, oi, oiDayHigh, oiDayLow, depth?: [{ bidQty, askQty, bidOrders, askOrders, bid, ask } ×5], change, changePercent, timestamp }`

Dhan binary parsing (v2, little-endian): 8-byte header (code u8, length u16, segment u8, security id u32); prices are float32. Ticker 16 B, Quote 50 B, OI 12 B, Prev close 16 B (`prevClose` f32 at 8, `prevOI` at 12), Full 162 B (OI at 34–45, OHLC at 46–61, five 20-byte depth levels from 62). Frames may hold several packets back to back.
Disconnect codes: 805 too many connections (back off 2 min), 806 data APIs not subscribed, 807 token expired, 808 auth failed, 809/810 invalid token or client id. 806–810 stop reconnecting until the browser sends different keys.

Index security ids (Dhan `IDX_I`, *verify* against the scrip master): NIFTY 13, BANKNIFTY 25, FINNIFTY 27, MIDCPNIFTY 442, INDIA VIX 21, SENSEX 51, BANKEX 69.

## Background engine (`/api/x/engine/*`, Node proxy only)

Keeps alerts and paper stops, targets and limit orders running while no browser tab is open. Every route is limited
to trusted clients (loopback or `PROXY_TRUSTED_NETS`); a request without an `Origin` header is accepted only from
loopback; JSON bodies up to 256 KB. The Rust proxy answers `501 {code: "ENGINE_NOT_PORTED"}`.

| Route | Purpose |
| --- | --- |
| `POST /api/x/engine/alerts` | Sync the alert rule set (validated, max 200). Rules the server cannot evaluate are kept as "browser only". |
| `POST /api/x/engine/paper` | Sync paper positions with SL or target and open LIMIT orders; the reply carries pending server fills to acknowledge. |
| `POST /api/x/engine/scanners` | NK F&O Screener alerts: `{ r1r3, fire, require, level: "r1"\|"r2", symbols (max 250), sectors }`. |
| `POST /api/x/engine/hub` | Change part of the notification settings: `{ types: { <type>: { telegram, webhook } }, scans: { r1r3\|fire: { startAt ("09:30"\|"10:15" to "15:00"), every (5, 15, 30, 60) } }, strikes, rotation, backtests, eveningAt ("16:00" to "23:59"), chats: [on, …] }`. Types: `alerts`, `paper`, `health`, `options`, `evening`, and for each scanner `r1r3_` or `fire_` with `list`, `signals`, `outcomes`, `update`, `warnings`, `summary`. |
| `POST /api/x/engine/holdings` | `{ symbols, isins }` (up to 1000): name, sector, last two closes, high of 31 Jan 2018, splits and dividends of each stock. With `figures: true` instead: price change of 1 week to 1 year, P/E, P/B, ROCE, ROE, debt/equity, net margin, growth, dividend yield, market value and the sector's median P/E, P/B and ROCE. Changes nothing. |
| `POST /api/x/engine/stock-alerts` | `{ alerts: [{ id, symbol, kind: "above"\|"below"\|"move"\|"date", value, note, enabled }] }` (up to 100): replaces the alerts on portfolio stocks. |
| `POST /api/x/engine/backtests` | `{ title, summary }`: a finished backtest, kept for the next evening message (last 20). |
| `GET /api/x/engine/status` | On/off, last sync, rule counts, market state, last check, masked Telegram status. |
| `GET /api/x/engine/records?scanner=&level=&require=&from=&to=` | Daily record from ClickHouse, 186 days at most: `{ days: [{ day, complete }], rows: [{ row, first, seenAt }], error }`. `first` is the signal as first seen live. |
| `GET /api/x/engine/candles?symbols=&interval=&from=&to=` | Candles saved in ClickHouse, up to 40 symbols: `{ series: { SBIN: { timestamp, open, high, low, close, volume } } }`. `interval` is `D` (3,000 days at most), `5` or `15` (186 days). `503 NO_DATABASE` without one. |
| `GET /api/x/engine/log?since=&limit=` | Trigger log (cursor-paged, kept 30 days). |
| `POST /api/x/engine/enable` | Turn the engine on or off. |
| `POST /api/x/engine/telegram` | Save or clear the bot token and up to 5 chat ids, comma separated (stored proxy-side, file mode 0600, never echoed). |
| `POST /api/x/engine/telegram/test` | Send a test message. |

The engine runs every 30 s during NSE hours (holidays skipped), only when something is synced. Notifications are
deduplicated, at most one per rule per minute and 20 per minute in total. It has no order path. Settings: `ENGINE=off`,
`ENGINE_INTERVAL_SEC`, `ENGINE_DIR`; the snapshot recorder is on by default when Dhan keys exist (`RECORD_SYMBOLS=off`
turns it off) and can be managed from Broker settings (`/api/x/recorder/config`, above). See `.env.example`.

## Browser-side storage

| Store | Where | Contents |
| --- | --- | --- |
| Broker keys | `sessionStorage` (session-only mode) or `localStorage` AES-GCM vault (PBKDF2-SHA256, 310k rounds) | Dhan client id and access token. Never passwords, MPIN or TOTP. |
| `mrchartist_market_db` v3 | IndexedDB | `instruments`, `prices`, `candles`, `metadata`, plus `chainSnapshots` (`{ id, symbol, expiry, ts, spot, rows: StrikeSnap[] }`, index `[symbol, expiry, ts]`) and `dailyStats` (`{ symbol, date, atmIv, pcrOi, pcrVol, maxPain, straddle, spot, futBasis?, rr25? }`, key `[symbol, date]`). |

Snapshot API: `src/lib/snapshotStore.ts` (`recordSnapshot`, `getSnapshots`, `getLatestSnapshots`, `putDailyStat`, `getDailyStats`, `pruneSnapshots`, `getSnapshotStats`). Recorder hook: `useSnapshotRecorder(symbols, intervalMs)` records only fresh live chains during the open session (at most every 15 s) and writes one `DailyStat` per symbol after 15:30 IST.
