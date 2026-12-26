# Architecture

How the Mr. Chartist Options Terminal is put together, and the conventions that keep a codebase with many contributors coherent.

> Data for education and research. Not investment advice.

## The big picture

```
 Upstreams                Local proxy (Node)              Browser (React 18 + Vite)
 ─────────                ──────────────────              ─────────────────────────
 Dhan API v2  ─┐                                          src/lib/api/proxyClient.ts   one door to the proxy
 NSE India    ─┼──►  proxy-server.mjs  :4002   ──HTTP──►  src/lib/marketApi.ts         typed fetchers + fallbacks
 Yahoo        ─┘     cache · coalesce · rate   ──WS────►  src/hooks/useMarketData.ts   React Query hooks
                     queues · last-good copies            src/lib/options/**           pure maths (no I/O)
                                                          src/pages/*                  one file per route
                                                          src/lib/routes.ts            route registry
```

### 1. Proxy: `proxy-server.mjs`

A dependency-free Node server (only `ws`). It exists because NSE and Dhan cannot be called from a browser (CORS, cookies, secrets).

- Binds `127.0.0.1:4002` by default (`PROXY_HOST`, `PROXY_PORT`), with a CORS and WebSocket Origin allowlist.
- Legacy pass-through routes (`/api/dhan-proxy`, `/api/nse-proxy`, `/api/yahoo-chart`) and envelope routes under `/api/x/*`.
- Envelope: `{ data, meta: { source, asOf, stale, reason? } }`. `stale: true` means a last-good copy or no data.
- Coalesces identical requests, rate-limits per upstream, honours `Retry-After`, keeps last-good copies in `.cache/`.
- Relays the Dhan binary market feed as JSON ticks on `ws://127.0.0.1:4002/ws`.
- With saved Zerodha keys and no Dhan keys, relays the Kite index spots (NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, SENSEX, BANKEX, INDIA VIX) on the same socket under the Dhan index keys (`server/lib/kiteIndexRelay.mjs`). These ticks go to browsers only, never to the risk engine or order guard.
- `GET /health` reports uptime, feed state and configured sources. CI and Docker use it.

Endpoint details: [DATA_ENDPOINTS.md](DATA_ENDPOINTS.md). Pages and their data: [FEATURES.md](FEATURES.md).

### 1b. Background engine: `server/engine/*`

Alert rules and paper stops/targets synced from the browser are evaluated on the proxy every 30 s in market hours,
using the same pure logic as the browser (`server/engine/shared/alertCore.mjs`, `paperCore.mjs`, imported by
`src/lib/alerts/evaluate.ts` and `src/lib/paperTrading.ts`). Notifications go to Telegram and the user's webhook.
When switched on, the NK F&O Screener (`shared/intradayScan.mjs`, also imported by its page)
runs once per closed 5-minute candle, each of its two scanners from its own start time, outside the 30 s loop so a slow scan cannot delay a paper stop.
After each scan `scanRecorder.mjs` adds the rows to ClickHouse, when `CLICKHOUSE_URL` is set. The tables are append-only:
`nk_scans` (one row per stock and scan) and `nk_scan_runs` (one per scan, `complete` once the day ended at 15:15). A
stock's newest row is its result, and its first row with an entry is what was shown live. A database that is down
never stops a scan: rows wait in memory. The scan goes on up to 30 minutes after the close until the day is complete.

With `CLICKHOUSE_URL` set, candles are kept as well. `candleStore.mjs` holds the tables: `candles_1m` and `candles_1d`
(saving a candle again replaces it) and `candle_days` (which days of a symbol are complete). 5- and 15-minute candles are
built from the minutes. `candleSync.mjs` fills them:

- after every closed 5-minute candle, today's new minutes: a connected broker (Zerodha, then the last
  other broker used, then Dhan), else Yahoo, else TradingView (15 minutes late);
- at start, after 09:16 and after 16:00, daily candles and every incomplete day of the last 58 days. For each day the
  first source that has all of it is used: TradingView 1-minute, a connected broker, Yahoo 1-minute, TradingView
  5-minute, Yahoo 5-minute. A day whose high is not that of its daily candle is refused.
- Daily candles come from TradingView. A last session it lacks is taken from the other sources. A stock that still lacks it is
  left out of the scan, because its levels would come from an older day.
- When the daily candles of a source show a split or bonus, all older prices of that stock are put on the new scale.

The scan, sector rotation and the scanner pages read the store. A stock whose last session is missing there is downloaded
as before, so a stopped database never stops a scan. `candleSources.mjs` holds the sources. TradingView prices are 15
minutes late, so they serve today's signals only when no broker and not Yahoo answers. Backtests and replays read the store
and fill any day missing there from TradingView, then Yahoo.
Broker keys come from `.env` (Zerodha, Dhan), or from a trusted browser that used them (kept in memory only).

`hub.mjs` decides which message goes to which channel; every message passes through `deliver()`. Once an evening the
engine sends sector rotation changes and the backtests finished in the browser.
Routes are listed in `docs/DATA_ENDPOINTS.md`.

### 1f. Kite CLI service: `server/kitecli`

A container (`docker-compose.kite.yml`, port 8812 on this computer only, `KITE_CLI_URL`) that runs Zerodha's official `kite` program and
answers in Kite's own format, so `server/brokers/zerodha*.mjs` is reused: `kiteFetch` and the feed go there when they get
`KITE_CLI` instead of keys. It runs `kite request get` for a fixed list of paths and `kite stream ticks`, and no command that
changes anything. After a session ends it asks Kite again only when the session file changes.

What comes from it, and what does not:

| Live, through the Kite CLI | By a job, from other sources |
|---|---|
| Index prices: one open tick stream, no requests | 1-minute candles of all F&O stocks, every 5 minutes: own API keys, else Yahoo |
| The option chain on screen, and those of option alerts | Daily candles and gaps of past days, twice a day: TradingView, then Yahoo |
| The F&O stock list, all in one request | Company data: the company sync |
| Intraday candles of the chart on screen | Daily candles of any chart: Dhan or Yahoo |

The limits are in `service.mjs`, so no page can get around them: one request at a time with a random pause (24 a minute on average at most),
shared answers, 5,000 requests a day, and a rest of 5 minutes, doubled up to an hour, after a refusal. A caller turned away gets
429 and goes on to its next source.

The sign-in (`kite auth login`) is done by the user; its folder is mounted read-only.

### 1d. Desk service: `services/desk`

A FastAPI service (port 8811, `DESK_URL`) behind `GET /api/desk/*`; the proxy checks routes and parameters
(`DESK_ROUTES` in `server/lib/marketLab.mjs`) and lets only trusted clients use the AI and MetaTrader sync.

- `screen.py` runs Market Lab's strategies (imported from `services/market-lab`, same daily candles) on every stock.
- `company.py` reads company figures from ClickHouse (`company_facts`, below; price ratios are moved to the newest close), else from the stock-research platform's stockdb API (`STOCKDB_URL`), cached for a day.
- `ai.py` holds two Agno agents. Their model and key come from that platform's `config.toml` (`STOCKSENSE_CONFIG`). The
  model only returns a checked list of rules, or sentences whose numbers must be in the facts it was given.
- `fx.py` tests strategies on candles in `data/fx`. `mt5_sync.py` writes them; it runs on Windows Python inside
  MetaTrader's own Wine, and only when the terminal is already open. Pairs are in `pairs.json`.

In Docker (`services/desk/Dockerfile`) it cannot reach MetaTrader, so with `MT5_BRIDGE_URL` set `fx.py` asks `mt5_bridge.py`:

```
MetaTrader 5 (Wine) <-> mt5_sync.py <-> mt5_bridge.py (macOS LaunchAgent, 127.0.0.1:8813) <-> desk container <-> proxy <-> page
                                              candles: services/desk/data/fx, a folder both sides share
```

The daemon connects within 20 seconds of MetaTrader opening and keeps the connection. While `npm run dev` runs it steps aside, because two
programs must not write the same candle files. Its log is `~/Library/Logs/optionhub-mt5-bridge.log`.

### 1e. Company data: `server/company`

`main.mjs` runs in its own container (`company-sync` in `docker-compose.clickhouse.yml`), once a day after 18:30 IST.

| Table | Contents | Source |
|---|---|---|
| `companies` | Name, sector, industry, ISIN, listing date, last day seen on the exchange | TradingView, NSE |
| `company_facts` | Once in 30 days: valuation, margins, growth, debt, analyst targets. Rupees and percent | TradingView |
| `financials` | 8 statement lines, up to 20 years and 32 quarters; once in 30 days | TradingView |
| `index_members` | Members of the NIFTY indices, by day | TradingView |
| `corporate_actions` | Dividends and splits | Yahoo, TradingView |
| `candles_1d` | Daily candles of the companies the candle sync does not follow | Yahoo history, then TradingView |
| `price_loads`, `sync_runs` | What was read and when; what failed | |

TradingView answers for all of NSE in one request. Its `/symbol` route, which the tv-scraper container uses, gives money in
US dollars; the `/india/scan` route used here gives rupees. Candles are adjusted for splits, not for dividends. When yesterday's
saved close differs from TradingView's, the whole history is read again from Yahoo, and kept only if it fits today's price;
otherwise the company is held back until the next run (`sync_runs.held`). A split Yahoo missed is repaired from the tv-scraper
container. Jumps that stay are counted in `price_loads.gaps`: leave those companies out of any strategy test.

### 1c. Swing engine: `services/market-lab`

A Python service (port 8810, `MARKET_LAB_URL`) with the swing calculations. The proxy forwards a fixed list of routes and
parameters to it as `GET /api/swing/*` (`server/lib/marketLab.mjs`); the browser never talks to it. `scripts/swing-engine.mjs`
starts it with `npm run dev` unless one already answers on that port. The Rust proxy does not have these routes yet.

### 2. Client data layer: `src/lib/api/proxyClient.ts` → `src/lib/marketApi.ts`

- `proxyClient.ts` is the **only** module that knows the proxy URL (`VITE_PROXY_URL`). `proxyGet()` never throws; network errors come back as `{ data: null, meta: { reason: "offline" } }`.
- `marketApi.ts` turns envelopes into typed domain objects (`src/lib/types/market.ts`) and falls back Dhan → NSE for option chains. F&O stock quotes come from Dhan, then NSE's MCP server (1 to 3 minutes behind), then the newer saved copy, then the local database, then labelled sample data.
- `snapshotStore.ts` records chain snapshots to IndexedDB. It feeds flow, OI replay, IV history and PCR history.

### 3. Hooks: `src/hooks/useMarketData.ts`

React Query hooks (`useLiveIndices`, `useLiveOptionChain`, `useExpiryList`, `useChainMulti`, `useProxyHealth`, ...) own polling intervals, market-hours awareness and the WebSocket → polling → IndexedDB fallback. Components never call `fetch()` directly.

### 4. Pages: `src/pages/*`

Each page is lazy-loaded. A page:

- renders exactly one visible `<h1>` (the smoke test checks this),
- sets its title with `useDocumentTitle()`,
- labels anything sample or derived with a visible badge,
- shows the education disclaimer.

### 5. Route registry: `src/lib/routes.ts`

`ROUTES: RouteDef[]` is the single list of pages: path, title, nav label, sidebar group, lucide icon name, optional `g` shortcut, keywords, badge, optional `parent` (the sidebar then draws the page in that page's sub-menu), optional `sections` (parts of a long page, listed in its sub-menu) and a `lazy()` import. Everything navigational reads from it:

| Consumer | Uses |
|----------|------|
| `App.tsx` | `lazyWithRetry(route.lazy)` per route |
| Sidebar, command palette | `routesByGroup()`, `navLabel`, `icon`, `keywords`, `badge` |
| `useKeyboardShortcuts` | `routeForShortcut()` for `g` sequences; `SHORTCUT_HELP` for the `?` overlay |
| `useDocumentTitle`, headers | `routeTitle(pathname)` |
| `NotFound` | `suggestRoutes(pathname)` and `LEGACY_REDIRECTS` |
| `e2e/smoke.spec.ts` | `staticPaths()` |

## The options maths contract: `src/lib/options/**`

Every calculation goes through `@/lib/options`. There is no second Black-Scholes anywhere. The modules are pure: no DOM, no network, they never throw (bad input returns `NaN` or an empty result), and they run in Node.

| Quantity | Unit inside the library |
|----------|-------------------------|
| Volatility `sigma` | decimal (`0.14` = 14%) |
| Time `T` | years (to 15:30 IST, minute precision) |
| Rates `r`, dividend yield `q` | decimal (`0.065`) |
| Prices | rupees **per unit**, not per lot |
| Theta | rupees per calendar day (`thetaTrading` per trading day) |
| Vega, rho | per 1 vol point, per 1% rate |
| NSE `iv` field | **percent**: convert at the edge with `pctToDec` / `decToPct` |

Modules: `normal`, `blackScholes`, `greeks`, `iv`, `marketParams`, `time` (IST clock, NSE calendar and holidays), `instruments` (lot sizes, strike steps, expiry rules), `chain`, `payoff`, `probability`, `expectedMove`, `volatility`, `charges` (dated STT and fee tables), `margin`, `sizing`, `format` (₹, lakh/crore, IST) and `sampleChain` (BS-consistent labelled demo data).

Coverage gate: 90% lines, branches, functions and statements on `src/lib/options/**`.

## Resilience

- **Chunk loading.** `lazyWithRetry()` retries a failed dynamic import once, then reloads the page once (guarded in `sessionStorage` with a 60 s cooldown) so a tab opened before a deploy picks up the new build.
- **Error boundaries.** `ErrorBoundary` wraps each route with `resetKeys={[pathname]}`, so navigating away clears a crash. It offers Try again, Reload, Copy error and Report on GitHub (a prefilled issue with the stack and the recent log, never storage contents). `WidgetErrorBoundary` contains failures to one card.
- **Logging.** `src/lib/log.ts` keeps the last 200 entries in memory (`getRecentErrors()`, `formatLogs()`); nothing is sent anywhere.

## Quality gates

| Gate | Command | CI job |
|------|---------|--------|
| Content guards | grep for leaked prompt text, stray `'''` and mojibake | `guards` |
| Types | `npm run typecheck` (strict; app, configs, e2e) | `typecheck` (Node 20, 22) |
| Lint | `npm run lint` (errors block; `lint:strict` reports warnings) | `lint` |
| Unit tests | `npm run test:coverage` (lcov uploaded) | `test` (Node 20, 22) |
| Build | `npm run build` | `build` (Node 20, 22) |
| Smoke | `npm run test:e2e` (every route, desktop and 375 px, proxy offline) | `e2e` |
| Proxy | start `proxy-server.mjs`, `GET /health` | `proxy-smoke` |
| Audit | `npm audit --audit-level=high` (non-blocking) | `audit` |

## File ownership conventions

The codebase is organised so that several people (or agents) can work in parallel without stepping on each other:

- **Feature code lives in its own folder or file**: `src/lib/<feature>/*` for logic, `src/pages/<Feature>.tsx` for the page, `src/components/<feature>/*` for its widgets.
- **Shared modules have one owner** and change through small, reviewed PRs: `src/lib/options/**` (maths), `src/lib/api/**` and `marketApi.ts` (data), `src/index.css` / `tailwind.config.ts` / `src/components/ui/**` (theme), `src/lib/routes.ts` (navigation).
- **Integration points** (`src/App.tsx`, `AppSidebar.tsx`, `CommandPalette.tsx`) are edited last, by whoever merges the feature, and only to wire registry entries.
- **Missing shared helpers**: write a small local helper in your feature folder, then propose moving it into the shared module in a follow-up PR. Do not copy-paste maths.
