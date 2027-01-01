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

The page tables refer to these by name. "Where prices come from" in Broker settings (`sources` in `src/lib/preferences.ts`) puts one
live source first for Chain, Multi-expiry chain, Indices, F&O quotes and Candles, and chooses between Yahoo and TradingView
for Candles; the orders below are those of "Automatic".

| Name | Hook or module | Proxy route | Upstream, in order |
|---|---|---|---|
| **Chain** | `useLiveOptionChain`, `useExpiryList` (`src/hooks/useMarketData.ts`) | `/api/dhan-proxy`, `/api/nse-proxy`, or `/api/broker-proxy` for another active broker | Active broker, Dhan, NSE, NSE's daily F&O file (last close), then sample |
| **Multi-expiry chain** | `useChainMulti` | `/api/x/chain-multi` | Dhan, then NSE |
| **Indices** | `useLiveIndices`, `useAllIndices` | `/ws`, `/api/nse-proxy`, `/api/dhan-proxy` | Live ticks, NSE, Dhan, saved copy |
| **F&O quotes** | `useFnOStocks` | `/api/nse-proxy`, `/api/x/fno-quotes` | NSE, Dhan, saved copy, sample |
| **Candles** | `useChartData.ts`, `fetchDailyBars` | `/api/source-candles`, `/api/dhan-proxy?endpoint=historical`, `/api/yahoo-chart` | Active broker, Zerodha with keys, Dhan with keys, Yahoo, TradingView scraper. Backtests: saved candles, TradingView scraper, Yahoo |
| **Stock candles** | `src/lib/stockScan/candles.ts` | `/api/x/engine/candles`, `/api/yahoo-chart?priority=background` | Candles saved in ClickHouse, Yahoo |
| **Snapshots** | `useSnapshotRecorder`, `src/lib/history/` | `/api/x/snapshots` | Chains this app recorded (IndexedDB and the proxy's recorder) |
| **Bhavcopy** | feature modules | `/api/x/bhavcopy-fo` | NSE archive, end of day |
| **Ban list** | `useBanList`, `src/lib/screener/banList.ts` | `/api/x/ban-list`, `/api/x/mwpl` | NSE archive |

## Pages

Every page has a guided tour behind the Tour button beside its title. The texts are in `src/content/tours.ts`; a test
fails when a page in `src/lib/routes.ts` has none. A step finds its section by heading, tab label or selector, so renaming
a heading means renaming the step (`at`).

### Markets

| Page | What it does | Code | Data |
|---|---|---|---|
| Dashboard `/` | Index cards, breadth, movers, sector heatmap, market brief, boards the user can rearrange | `components/dashboard`, `components/dashboard-builder`, `lib/dashboards` | Indices, F&O quotes, Chain, participant OI, events, VIX history |
| Watchlist `/watchlist` | Own list of indices and F&O stocks | `pages/Watchlist.tsx` | Indices, F&O quotes, Ban list |
| Events `/events` | Results, dividends and expiries, with past results-day moves | `components/events`, `lib/events` | `/api/x/event-calendar`, Bhavcopy |
| Stock scanner `/stock-scanner` | 13 daily scans, own scans, and a backtest of any scan | `lib/stockScan`, `components/stockScan` | Stock candles (daily) |
| NK F&O Screener `/nk-fno-screener` | Paper trades in options: the engine buys one lot for every new signal (`server/engine/optionTrades.mjs`); they are shown in Paper trading, Positions and the Journal with the strategy's name (`lib/screenerTrades.ts`). R1 to R3 breakout and Fire and Forget: latest session, replay of past days checked against the live record, saved days, backtest with own stop, target and amount and the reasons why signals failed, own list, background alerts, chart pictures on Telegram | `server/engine/shared/intradayScan.mjs` (rules), `server/engine/scanRecorder.mjs`, `server/engine/chartPicture.mjs`, `lib/stockScan` | Stock candles (daily and 5-minute), engine, ClickHouse |
| Sector rotation `/sector-rotation` | Relative rotation graph with arrows, tails and playback, a list in words, sector returns on their own and against NIFTY, stocks by strength in their sector (`docs/SCORING.md`) | `lib/rotation`, `components/rotation` | Stock candles (daily) |

### Swing trading

Taken over from Market Lab. Every number comes from its own Python calculations in `services/market-lab`, through
`/api/swing/*`; the pages (`components/swing`, `lib/swing`) only draw them. They need the swing engine running
(`npm run dev` starts it) and show how to start it when it is off.

| Page | What it does | Data (`/api/swing/…`) |
|---|---|---|
| Smart money `/smart-money` | 218 F&O stocks and three indices: move since the open, spread, ranking, sectors, breaks of structure, order blocks, liquidity; every 4 s. Volume as thread width, lights and a strip per 5 minutes | `sm/live`, 5-minute candles |
| ↳ Chart pop-up `?chart=SYMBOL`, over any swing page | 1m to 1D candles with order blocks, gaps, supply and demand, structure, liquidity and its sweeps, premium and discount, VWAP; trades of 28 swing strategies and 8 exits as risk/reward boxes; research note (results, value, peers, drivers, score); last candle every 3 s | `sm/chart`, `sm/quote`, `lab/trades`, `research` |
| Sector map `/sector-map` | 20 NSE sectors against NIFTY today, 1 week, 1 and 3 months; replay of the day from 5-minute index candles, themes, rank changes, news | `horizon`, `tick`, Yahoo |
| ↳ Sector, same page `?name=Energy` | Its stocks as a web around the index, by industry group; every stock in a table; breadth, rank, P/E, movers, news | `sector`, `tick` |
| ↳ Stock, same page `?symbol=TCS` | Against sector, peers and NIFTY; delivery, volume, 52-week place, news; star adds to the Watchlist | `stock`, `tick` |
| Swing lab `/swing-lab` | A tab for each part (in the address after `#`). The swing system's yearly results, equity curve with cash periods, rules, today's market filter; stocks in radar, compared with live prices every minute of market hours (above the trigger is unconfirmed until the close); stocks about to break out on daily, weekly or monthly candles and the monthly momentum list (`lab/signs.py`, `lab/swing_live.py`); kinds of stock it works in; strategy leaderboard | `lab/swing` |
| ↳ Index journal `/swing-lab/index-journal` | Paper trades of the intraday index system | `lab/journal` |
| Chart patterns `/chart-patterns` | Trend line breaks, cup and handle, head and shoulders (and inverse), double top and double bottom, and 30 candlestick patterns, on daily, weekly and monthly candles of the Nifty 500 and F&O stocks, drawn on the daily chart, with a bullish or bearish switch. Worked out by the swing engine once a trading evening from 18:00 IST (`lab/shapes.py`), kept in `data/shapes.json` | `lab/shapes` |
| Strategy screener `/strategy-screener` | `?view=15m`: F&O stocks whose 40 EMA crossed the 75 on 15-minute candles (`/api/desk/cross15`, from the stored 1-minute candles). Daily: stocks where a swing strategy fired, risk against past record, company figures, AI scan and AI review. `?view=ict`: ICT and SMC setups; `?view=sent`: alerts sent | `/api/desk/screen`, `company`, `ai/scan`, `ai/review` |
| AI news scanner `/news-scanner` | One stock at a time: its Google News headlines of 7, 30 or 90 days, sorted by an AI into stories that could move the price, with direction and weight; a scan only on the button | `/api/desk/ai/news` (`services/desk/newsscan.py`) |
| Sector performance `/sector-performance` | Sectors and industries over 9 periods, own returns or against NIFTY, by market value or equal weight, with their companies | `/api/desk/sectors` |
| Forex pairs `/forex` | Currency strength; 57 pairs with search, favourites, trend, range, spread; smart-money chart with every strategy's performance in dollars and pips for the chosen lots | `/api/desk/fx/screen`, `fx/chart`, `fx/pair`, `fx/bridge`, `fx/sync` |
| Forex screener `/forex-screener` | Strength meter, top gainers and losers, currency heatmap, strategy signals on 15m, 1H and 4H candles, ICT/SMC buy setups | `/api/desk/fx/market`, `fx/screen`, `fx/trades`, `ict` |
| Forex smart money `/forex-smart-money` | The Smart money stage for 57 pairs since 17:00 New York: move, tick volume, structure, order blocks, currency strength, spread | `/api/desk/fx/stage` (`services/desk/stage.py`) |
| Forex playbook `/forex-playbook` | Eight ICT and SMC setups, FVG Intraday (50 to 100 pips in 4 hours), Key Level Reversal (support or resistance, Fibonacci, reversal candle) and four entries after a sweep at a 4-hour or daily level (Sweep MSS FVG, OTE, IFVG, Breaker Block) on 30 pairs after each 5-minute candle: entry, stop, two exits, 1H and 4H direction, dollars for the chosen lots, patterns still forming, and each setup's past record; Telegram alerts | `/api/desk/playbook`, `playbook/table` (`services/market-lab/lab/playbook.py`, `services/desk/play.py`) |
| Forex ICT tracker `/forex-ict` | ICT and SMC levels of the 1-hour, 4-hour or daily chart on 30 pairs, fixed on any candle length; signals confirmed on a smaller candle, followed live, with their past record; supports and resistances (1H, 4H, daily) with their Fibonacci lines and the entry at them; every strategy's performance on the chosen pair | `/api/desk/fx/htf`, `fx/htf/plot` (`services/desk/htf.py`), `fx/chart`, `fx/live` |
| Forex backtester `/forex-backtest` | All strategies on one pair over two years, 1m to 1D side by side, with a maximum loss (pips or dollars, 0 for the strategy's own stop) and a trailing stop, each strategy's trades on the chart; or one strategy on saved candles with lots, spread, stop and target | `/api/desk/backtest/compare`, `backtest/chart` (`services/desk/bench.py`), `backtest` |
| Forex calendar `/forex-calendar` | Major and medium events of the week in IST | `/api/x/forex-calendar` |
| Strategies `/strategies` | The rules of every strategy; create your own | `/api/desk/strategies` |
| Telegram bots `/telegram` | Up to 5 bots with their chats; each alert and Publish button chooses one | `/api/x/engine/telegram`, `telegram/publish` |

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
| Portfolio `/portfolio` | Several share portfolios: holdings (table or daily candle charts, `CandleCards.tsx`), trend (value, gains, return against NIFTY, falls, months, stocks and portfolios compared, worked out for every day from the trades and stored closes in `history.ts`), company check (score, price changes, ratios), tax term, capital gains tax, harvesting, AI review of each holding (`ai/holding` in `services/desk/ai.py`), alerts, a demo portfolio | `lib/portfolio`, `components/portfolio`, `server/engine/holdings.mjs`, `stockAlerts.mjs` | Imported files, broker holdings and trades, company tables; kept in the browser (`mc_portfolios_v1`) |
| Portfolio reports `/portfolio-reports` | Eight standard tables with CSV, each with a chart (`ReportChart.tsx`) | `lib/portfolio/reports.ts` | Portfolio |
| Stock journal `/stock-journal` | Notes, rules and mistakes of share trades and their results | `lib/portfolio/journal.ts` | Portfolio; notes in the browser (`mc_stock_journal_v1`) |
| Alerts `/alerts` | Price, IV, PCR and OI alerts; notification hub for every Telegram and webhook message; Sent: the messages of the last 30 days, each pair or stock opening its chart (also on the forex, swing and NK pages); Performance: how each trade alert ended, in R, kept for a year (`server/engine/performance.mjs`, `services/desk/track.py`) | `lib/alerts`, `server/engine` | Chain, Ban list, `/api/x/oi-spurts`, engine |

### Learn and settings

| Page | What it does | Code | Data |
|---|---|---|---|
| Learn `/learn`, `/learn/:slug` | Lessons, quizzes and simulators | `components/learn` | Built in |
| Ecosystem `/ecosystem` | Links to other Mr. Chartist products | `lib/brand` | Built in |
| Broker settings `/broker-settings` | Keys, brokers, source health, recorder, Live trading switch | `lib/brokerConfig` | `/health`, `/api/broker-capabilities`, `/api/x/recorder/config` |
| Service health `/service-health` | Running or down, and since when, for every service behind the app; checked every 15 minutes | `server/lib/serviceHealth.mjs` | `/api/x/service-health` |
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
