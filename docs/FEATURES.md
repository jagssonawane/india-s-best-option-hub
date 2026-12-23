# Features and how they connect

What each page does, the code behind it, and where its data comes from. The page list is `src/lib/routes.ts`;
the layers are explained in [ARCHITECTURE.md](ARCHITECTURE.md) and every proxy route in
[DATA_ENDPOINTS.md](DATA_ENDPOINTS.md).

## The path of a number

```
Dhan · NSE · Yahoo · 40 other brokers
        │
proxy-server.mjs (4002)      rate queues, cache, last-good copies, /ws ticks
        │                    └─ server/engine: alerts, paper stops, scanners → Telegram, webhook
src/lib/api/proxyClient.ts   the only module that knows the proxy URL
        │
src/lib/<feature>/           fetching, pure calculations
        │
hooks (React Query)          polling, fallbacks
        │
src/pages/*.tsx              one page per route; sample and derived data carry a badge
```

With `VITE_DATA_MODE=sample` the proxy is never contacted and every page shows labelled sample data.

## Shared data sources

The page tables refer to these by name.

| Name | Hook or module | Proxy route | Upstream, in order |
|---|---|---|---|
| **Chain** | `useLiveOptionChain`, `useExpiryList` (`src/hooks/useMarketData.ts`) | `/api/dhan-proxy`, `/api/nse-proxy`, or `/api/broker-proxy` for another active broker | Dhan, then NSE, then sample |
| **Multi-expiry chain** | `useChainMulti` | `/api/x/chain-multi` | Dhan, then NSE |
| **Indices** | `useLiveIndices`, `useAllIndices` | `/ws`, `/api/nse-proxy`, `/api/dhan-proxy` | Live ticks, NSE, Dhan, saved copy |
| **F&O quotes** | `useFnOStocks` | `/api/nse-proxy`, `/api/x/fno-quotes` | NSE, Dhan, saved copy, sample |
| **Candles** | `useChartData.ts`, `fetchDailyBars` | `/api/dhan-proxy?endpoint=historical`, `/api/yahoo-chart` | Dhan with keys, Yahoo |
| **Stock candles** | `src/lib/stockScan/candles.ts` | `/api/x/engine/candles`, `/api/yahoo-chart?priority=background` | Candles saved in ClickHouse, Yahoo |
| **Snapshots** | `useSnapshotRecorder`, `src/lib/history/` | `/api/x/snapshots` | Chains this app recorded (IndexedDB and the proxy's recorder) |
| **Bhavcopy** | feature modules | `/api/x/bhavcopy-fo` | NSE archive, end of day |
| **Ban list** | `useBanList`, `src/lib/screener/banList.ts` | `/api/x/ban-list`, `/api/x/mwpl` | NSE archive |

## Pages

### Markets

| Page | What it does | Code | Data |
|---|---|---|---|
| Dashboard `/` | Index cards, breadth, movers, sector heatmap, market brief, boards the user can rearrange | `components/dashboard`, `components/dashboard-builder`, `lib/dashboards` | Indices, F&O quotes, Chain, participant OI, events, VIX history |
| Watchlist `/watchlist` | Own list of indices and F&O stocks | `pages/Watchlist.tsx` | Indices, F&O quotes, Ban list |
| Events `/events` | Results, dividends and expiries, with past results-day moves | `components/events`, `lib/events` | `/api/x/event-calendar`, Bhavcopy |
| Stock scanner `/stock-scanner` | 13 daily scans, own scans, and a backtest of any scan | `lib/stockScan`, `components/stockScan` | Stock candles (daily) |
| NK F&O Screener `/nk-fno-screener` | R1 to R3 breakout and Fire and Forget: latest session, replay of past days checked against the live record, saved days, own list, background alerts | `server/engine/shared/intradayScan.mjs` (rules), `server/engine/scanRecorder.mjs`, `lib/stockScan` | Stock candles (daily and 5-minute), engine, ClickHouse |
| Sector rotation `/sector-rotation` | Relative rotation graph of sectors against NIFTY, ranking, leaders in each sector | `lib/rotation`, `components/rotation` | Stock candles (daily) |

### Chain and open interest

| Page | What it does | Code | Data |
|---|---|---|---|
| Option chain `/option-chain` | Chain with Greeks, key levels, depth and a basket | `components/option-chain`, `lib/options` | Chain, `/ws` |
| OI analysis `/oi-analysis` | OI by strike, change through the session, build-up | `components/oi`, `lib/oiUtils.ts` | Chain, Snapshots |
| Max pain & PCR `/max-pain-pcr` | Max pain curve and put-call ratio by expiry and over time | `lib/oiUtils.ts` | Chain, Multi-expiry chain, Snapshots |
| F&O screener `/screener` | Build-up, volume and OI filters over F&O stocks | `lib/screener` | F&O quotes, Ban list, `/api/x/oi-spurts`, bulk and block deals, Bhavcopy, Yahoo |
| Expiry day `/expiry-day` | Expiry-session view: straddle, pinning, decay | `components/expiry` | Chain, Snapshots |
| Straddles `/straddles` | Straddle and strangle charts, intraday and daily | `components/straddles`, `lib/straddles` | Chain, Snapshots, Bhavcopy |
| Contract `/contract/…` | One option's price, OI and Greeks over time | `components/contract` | Chain, Snapshots, Bhavcopy |

### Volatility and positioning

| Page | What it does | Code | Data |
|---|---|---|---|
| Volatility `/volatility` | IV rank, smile, term structure, cone, expected move | `components/volatility`, `lib/volatility` | Multi-expiry chain, Candles, `/api/x/vix-history`, `/api/x/iv-history`, Bhavcopy |
| Gamma exposure `/gex` | GEX profile, walls and flip level | `lib/gexData.ts` | Chain, Indices |
| Options flow `/flow` | Flow tape and unusual activity, derived from chain changes | `components/flow`, `lib/flow` | Chain, `/api/x/oi-spurts`, Ban list |
| FII / DII `/participants` | Participant-wise OI and cash flows | `components/participants`, `lib/participantsApi.ts` | `/api/x/participant-oi` (and `/history`), `participant-vol`, `fii-stats`, `/api/nse-proxy` |
| Futures `/futures` | Build-up, basis, carry, VWAP and rollover | `lib/futures` | `/api/x/futures-live`, Bhavcopy, `/api/x/lot-sizes`, Ban list |

### Strategy

| Page | What it does | Code | Data |
|---|---|---|---|
| Strategy builder `/strategy-builder` | Multi-leg payoff, Greeks, margin and charges | `lib/strategyLab`, `lib/basketStore` | Chain |
| Ideas `/ideas` | Strategies suggested from IV rank, trend and events | `components/ideas`, `lib/ideas` | Chain, Candles, events, IV history |
| Optimizer `/optimizer` | Ranks strategies for a view and budget | `lib/optimizer` | Chain |
| Backtester `/backtest` | Daily and intraday option strategies, and an EMA 9/21 cross | `lib/backtest`, `components/backtest` | Bhavcopy, Yahoo candles, VIX history |
| Calculators `/calculators` | Charges, margin, position size, option price, IV | `components/calculators` | Mostly the user's input |

### Trade and portfolio

| Page | What it does | Code | Data |
|---|---|---|---|
| 1Cliq `/one-cliq` | Keyboard-first order terminal; paper unless Live trading is on | `features/one-cliq` | Chain, `/ws`, order routes of `/api/dhan-proxy` |
| Orders `/orders` | Today's Dhan order book, with cancel | `lib/dhanOrderApi` | `/api/dhan-proxy` |
| Positions `/position-tracker` | Live P&L, Greeks and stress tests | `components/positions`, `lib/brokerPortfolio` | Broker portfolio, Chain, Candles |
| Paper trading `/paper-trading` | Paper ledger with stops, targets, trailing and brackets | `lib/paperTrading.ts`, `server/engine/shared/paperCore.mjs` | Chain, `/ws`, engine |
| Journal `/journal` | Tradebook import and statistics | `lib/journal` | Imported files, paper trades |
| Alerts `/alerts` | Price, IV, PCR and OI alerts; notification hub for every Telegram and webhook message | `lib/alerts`, `server/engine` | Chain, Ban list, `/api/x/oi-spurts`, engine |

### Learn and settings

| Page | What it does | Code | Data |
|---|---|---|---|
| Learn `/learn`, `/learn/:slug` | Lessons, quizzes and simulators | `components/learn` | Built in |
| Ecosystem `/ecosystem` | Links to other Mr. Chartist products | `lib/brand` | Built in |
| Broker settings `/broker-settings` | Keys, brokers, source health, recorder, Live trading switch | `lib/brokerConfig` | `/health`, `/api/broker-capabilities`, `/api/x/recorder/config` |
| Personalise `/personalise` | Accent, density, motion, start page, backup | `lib/preferences` | Browser storage |

## What runs without a page open

The proxy's engine (`server/engine/`) checks synced alerts and paper orders every 30 seconds in market hours, and
the intraday scanners after every 5-minute candle. With a database it also keeps every 1-minute candle and fills
missing days. Once an evening it sums up sector rotation and finished
backtests. It sends messages and never places a broker order. The Rust
proxy in the desktop app does not have the engine yet.

## Which sources need something

| Source | Needs | Without it |
|---|---|---|
| Dhan | A client id and access token | No live ticks; chains fall back to NSE, then sample |
| `www.nseindia.com` | A network NSE does not block (it answers 403 to some) | Dhan or saved copies; archive files still work |
| NSE archives, Yahoo | Nothing | – |
| Snapshots, own IV history | The app or recorder running on earlier days | Empty until enough days are recorded |
