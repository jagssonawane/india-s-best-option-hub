# Changelog

## Unreleased: breakouts, momentum, candle patterns, a demo portfolio and AI reviews of holdings

- NK F&O Screener, Table view: stop, entry, R2 and R3 (S1 and S2 for Fire and Forget), the price and the result are on one coloured line instead of six columns.
- Chart patterns: a switch for bullish, bearish or both. The pattern list and its counts follow it. A broken pattern has its signal price (the close that broke the line), the trading days since and the move since in rupees and per cent; stop, signal and target are on one line with the price. The chart opens with the same layers as in Smart money.
- NK F&O Screener: its option paper trades moved to Paper trading (own tab, open positions, closed trades), Positions (Paper) and the Journal (Paper), each with its strategy's name and a price read once a minute. They are no longer on the screener's own page.
- Swing lab, Chart patterns and the Strategy screener have a new layout, with the same numbers. Swing lab: one tab for each part (`#radar`, `#breakouts`, …) under a line with the market filter; the radar's lists are tables with live price, distance, stop, target and risk, and open trades show the price between stop and target. Chart patterns: a list of patterns with their count and past result beside the stocks, and a small sketch of each pattern. Strategy screener: tabs for daily setups, 15 minutes, ICT and SMC setups and sent alerts; strategies are picked from a list with their record, and the risk map is a second view of the list. One line per stock shows the price between stop, entry and target, coloured from red to green, with the change since the signal; it replaces the price column.
- NK F&O Screener alerts name the picked option with its expiry in every message of the stock, and link it to its 15-minute chart on TradingView, on Telegram and on the site.
- Alerts are easier to read, on the site and on Telegram: each stock has its own line with its name, what to do and the numbers with their names (stop, target and how far away they are). On Telegram the title and names are bold, with a green or red dot for buy and sell, reached and stopped. The site groups alerts by day and marks only those that were not delivered. Saved alerts are shown the new way too (`server/engine/shared/alertView.mjs`).
- NK F&O Screener: a second view, "Board" (switch at the top right, or `?view=board`): open signals first, then waiting and finished stocks, and beside them the chosen stock's day with its levels, numbers and the reason for each check. Smart money, the AI scan, alerts and rules are tabs below. "Table" stays the default.
- NK F&O Screener: R1 to R3 lists the stocks whose first 15 minutes closed above R1 (it was R2). A signal still needs a later 15-minute close above R2.
- Fixed: those trades trailed their stop from the first small gain and could sell at a loss as "Trailing stop". The 5% stop now stays until the trailing one locks in a profit.
- Strike page: a candle chart of the option's own price from Zerodha (1m, 5m, 15m, 1h, 1D, with volume). It is read when you open a strike, change the candle size or press Refresh, never by a timer. In the option chain: right-click a strike, or "Chart" in its side panel.
- Portfolio: shares without a purchase date show where they can have come from. When the cost is the issue price of the IPO, one button fills in the listing day; rights shares are taken out with their own day and price. A later bonus or split gets its own day. Reading the holdings again also removes undated shares that a bonus has since explained.
- Fixed: a bonus and a split on one day (Bosch on 23 December 2026, Bajaj Finance in 2016 and 2025) are both counted in the portfolio. Before, such holdings had too few shares. NSE's list is read every evening.
- Fixed: after a restart, share prices show the last saved copy when NSE is slow, instead of nothing.
- Fixed: 1-minute prices of 11 stocks (Tech Mahindra, BPCL, IOC, Vedanta and others) before mid-2024 had a dividend or rights issue taken off; they match the daily candles again.
- Fixed: the company note no longer describes a song, a person or a foreign company with the same name.
- Changed: a pip of gold is $0.10 everywhere (it was $0.01), worth $10 a lot. Pip values typed for gold before mean ten times as much now.
- Tests keep their saved answers in a temporary folder, apart from the app's.
- Portfolio: Holdings has a Chart view with a daily candle chart for each stock (volume, 20 and 50-day averages), and a small trend line for each stock in the table. One dropdown sets 1, 3 or 6 months or a year. From saved daily candles, not live.
- Forex backtester: "All strategies" tests every forex strategy on one pair over the last two years, on 1m, 5m, 15m, 30m, 1H, 4H and 1D candles side by side: trades, won, lost and
  profit or loss. You set the maximum loss per trade in pips or dollars (0 keeps each strategy's own stop) and a trailing stop: to the entry once 1R ahead, a fixed distance or an ATR
  distance. A click on a strategy shows all its trades on the chart. The earlier test is under "One strategy". After an update run `npm run desk:bridge` once.
- New page "Chart patterns": stocks with a trend line break, cup and handle, head and shoulders, double top or double bottom on daily, weekly and monthly candles, each drawn on its chart.
  "Candlesticks" on the same page lists 30 candlestick patterns with the price that confirms each; the stock chart's "Candle patterns" know the 20 new ones too.
  The swing engine works them out once every trading evening from 18:00 IST. None is a buy signal by itself (`docs/SCORING.md`).
- Forex playbook, backtester and chart: four strategies from an "Entry models" card, "Sweep MSS FVG", "Sweep OTE", "Sweep IFVG" and "Sweep Breaker Block". Each needs a sweep at a 4-hour or
  daily level first. None has a proven profit (`docs/SCORING.md`), so they are announced for starred pairs only.
- Stock and forex charts: a fair value gap disappears once a candle closes inside it or price has filled it, and is no longer redrawn as an inverted gap. The strategies' entry rules are unchanged.
- Docker: with `LAN_PASSWORD` in `.env`, a phone or another computer on the home network can open the site on port 4005, behind that password.
- Portfolio: a "Trend" tab with the account value day by day, gain or loss of each day, week or month, return against NIFTY, falls from the highest point, the stocks behind the gain, a month table and a comparison of several portfolios. Every portfolio report has a chart.
- Price charts of the option chain, watchlist and scanners: a "1 day" button with two years of daily candles. The stock and forex charts call theirs "1D" instead of "D".
- Stock chart: the EMA 40/75 cross is in the strategy list, with its trades on 15-minute candles, buys and sells, and four exits: 2R, the opposite cross, or a stop trailing 3 or 6 ATR.
- Stock and forex charts: order blocks, fair value gaps, structure and liquidity are read by stricter rules, from closed candles only, and more is drawn: breaker and propulsion
  blocks, inverted, balanced and breakaway gaps, CHoCH+, high and low of the previous week and month, equal highs and lows, grabs, sweeps, CISD and SMT. "Supply and demand" and
  "Premium and discount" are new switches, off at first. A level counts as swept only if price closed back. `docs/SCORING.md` has the rules and their test: none is a signal by itself.
- Portfolio: a "Company check" tab with each stock's company score, its fundamental strength, price changes from a day to a year as coloured
  blocks, and P/E, P/B, ROCE, ROE, debt, margin, growth and dividend. A chart button on every holding opens the full swing chart.
  Ratios are green, amber or red by common limits, P/E, P/B and ROCE show the sector's median, and stocks can be found, filtered and grouped by sector.
- Portfolio: the tax by year now includes the tax on dividends at your slab, which you choose there or on the Tax tab. Years without a sale were missing.
- Fixed: a stock chart could stop with "Cannot update oldest data" after its candle length was changed or its candles were renewed in market hours.
- Stock and forex charts: a fair value gap that price has entered shows only the part still open, and an arrow says whether it is bullish or
  bearish. The panel beside daily candles gives dates, and no opening range, VWAP or buyers' share, which need shorter candles.
- NK F&O Screener: "Paper trades in options". The engine buys one lot of the nearest option for every new signal on paper, and shows what each strategy earned.
  The stop is 5% and follows the price up once in profit; a 15-minute close through the 09:30 candle also ends it. Trades are carried over days until four
  sessions before the expiry, each with a list of what to watch: stop, 09:30 level, expiry, time decay, IV, spread and ban. It needs a live source of option prices.
- Telegram: the 09:30 and 10:15 lists of the NK F&O Screener now come with the chart of each stock (the first ten), like the signals. The
  5-minute updates stay text. "Chart pictures" switches them all.
- Swing lab: "Breakouts" lists stocks about to break a 50-day, 52-week or 24-month high, and "Monthly momentum" the 20 strongest stocks of
  the month. Both are worked out after each close; `docs/SCORING.md` has their test.
- Stock charts: "Support and resistance" and "Candle patterns" are switches of their own, off at first and then remembered. Ten patterns, as
  small flags; "All levels" shows the older ones too.
- Strategy screener: five setups from the Market Strength PDFs, "10 EMA box breakout", "Flat base breakout", "21/50 EMA cross, then base",
  "Pullback to 21 EMA after a run" and "IPO base", with their record; companies listed for less than a year are now checked for the last one.
  None has a steady edge in the five-year record; `docs/SCORING.md` has 20 years. The record itself was rebuilt with candles up to 29 December.
- Charts draw the moving averages of the chosen strategy, such as EMA 40 and 75, in place of EMA 50 and 200, on the candles its rule reads: stock
  charts, forex pop-ups and the ICT tracker, also for your own strategies.
- Strategy screener: a 15-minute view with the EMA 40/75 cross of the F&O stocks, buys and sells, renewed every minute of market time from the
  stored candles. The same rule is in the Forex screener and the forex backtester. The test found no edge.
- AI news scanner (`/news-scanner`): choose a stock, and an AI picks its headlines of 7, 30 or 90 days that could move the price, and which way.
  Numbers that no headline mentions are dropped. Opening the page shows the last scan and costs no AI request.
- AI reviews: true sentences with "FY26" or an amount in lakh crore are no longer thrown out, and sentences left out are counted.
- Portfolio: a demo portfolio with 40 invented trades at real prices, kept apart from the reader's own, and an "AI review" tab: buy more, keep
  or sell for each holding, from its results, headlines and trend. It needs an AI model (STOCKSENSE_CONFIG).

## Unreleased: support, resistance and the entry at them

- Forex ICT tracker: "Support and resistance" lists the nearest levels each way (1H and 4H order blocks and fair value gaps; 1H, 4H
  and daily swings and broken swings; previous day), which Fibonacci lines of the 1-hour swing lie on them, and where to wait for an entry. The nearest two each way
  are drawn on the chart.
- New setup "Key Level Reversal" on the Forex playbook, backtester and Telegram ("Enter now", starred pairs, with a chart): a level in the 61.8
  to 79% pullback and a 15-minute hammer, engulfing candle or morning star (upside down for selling). About break-even in the test, see
  `docs/SCORING.md`.

## Unreleased: fair value gap entries on Telegram

- Telegram: "Enter now: gaps and key levels". For starred pairs only, when one of the playbook's gap setups can be entered at market or its
  waiting order is filled, with the 5-minute chart, the gap, entry, stop and exits. Switch under Alerts, Notifications, Forex playbook; the
  picture follows the "Chart pictures" switch.
- Forex playbook, backtester and strategy book: new setup "FVG Intraday" for 50 to 100 pips within 4 hours. It broke even in the test, see
  `docs/SCORING.md`.

## Unreleased: forex in dollars and pips

- Forex ICT tracker: "Strategy performance" of the chosen pair under the chart. Picking a strategy draws its trades in place of the ICT signals.
- Forex money is in dollars everywhere, for a lot size that starts at 0.01 and is remembered ("Lots"). It replaces "Risk per trade ₹". The
  backtester starts with 0.01 lots too.
- Forex charts write a trade's target, stop and result as its own gain or loss, in the pair's pips and dollars. A sale's target used to
  read "-4.0%", the fall of the price, though that is its profit.
- Strength of a forex signal now follows the 1-hour and 4-hour direction, on the pages and on Telegram. It no longer changes the lots.
  It has not told better past signals from worse ones: see `docs/SCORING.md`.

## Unreleased: how the alerts ended

- Alerts, Performance: every trade alert (forex ICT/SMC, forex playbook, swing stocks, R1 to R3, Fire and Forget) as active, target,
  stop or closed, with its result in R, by day and by alert type. Checked every 15 minutes, filled from the log of the last 30 days
  and then kept for a year.

## Unreleased: alerts on the pages, favourites only, pictures from Docker

- "Alerts sent" on the forex pages, Smart money, the strategy screener and the NK F&O Screener, and all of them under Alerts, Sent: what
  went to Telegram, with every pair or stock opening its chart.
- Forex ICT/SMC buy setups are listed and sent for the starred pairs only, once there are any.
- Chart pictures on Telegram also work in Docker: the image has a browser to draw them. They still need the switch under
  Alerts, Notifications, Both scanners.
- The background log on the Alerts page showed its oldest 50 entries, not the newest.
- The smart money lights rest while their market is closed. Play then shows the last session for this visit.

## Unreleased: moving lights and MetaTrader's new Wine

- Smart money (stocks and forex): the lights now move even when the device asks for less motion, with a Pause/Play button that is
  remembered. Until that button is used, "Reduced" under Personalise keeps them still.
- The MetaTrader daemon finds Wine under its old and new name, so it keeps working after MetaTrader moved to Wine 11.

## Unreleased: forex favourites and signal strength

- Favourite pairs are saved by the desk service (`services/desk/data/fx/favourites.json`), so they outlast browser data and are the same
  in every browser. They are copied, scanned, listed and announced before the other pairs.
- Each forex signal (ICT tracker, playbook, Telegram) has a strength and lots for it. Strength is what past signals like it earned after
  the spread, not a count of reasons: see `docs/SCORING.md`. It lowers the risk below $100 and never raises it.

## Unreleased: forex structure, chart labels and MetaTrader copies

- The MetaTrader reader can no longer start MetaTrader. When an open one did not answer, every retry had started another copy of it.
- Structure (ICT tracker and forex playbook): a wick through a swing no longer hides the break that follows, so some BOS, order blocks
  and swing ranges are new, and past results moved a little. All three timeframes of the ICT tracker still lost money.
- ICT tracker chart: lines start at the candle that made the level (gold's were one candle late), names of long lines stay in view, OTE
  and 50% show their prices, zones show their direction. The chart's reading stands above it in words, with a key to the labels below.
- Forex charts: a "Sessions" button shades the Asia, London, New York and Silver Bullet windows on candles up to 1 hour (`src/lib/desk/sessions.ts`).

## Unreleased: Docker for the desk service, and a MetaTrader daemon

- `npm run docker` now also runs the desk service, so the strategy screener and all forex pages work in Docker. The containers reach
  ClickHouse, the Kite CLI and the TradingView scraper, and use the data folders of `npm run dev`.
- `npm run desk:bridge` installs a daemon on a Mac that stays connected to an open MetaTrader 5 and passes its prices to the containers.
  It starts at login, never opens MetaTrader and places no orders. `npm run desk:bridge:stop` removes it.

## Unreleased: Forex ICT tracker

- New page `/forex-ict`, separate from the forex screener and the playbook: order blocks, fair value gaps, BOS and CHoCH, resting highs
  and lows, 50% and OTE of the 1-hour, 4-hour or daily chart on 30 pairs. You pick the larger timeframe; its levels stay at the same
  prices and times on 1-minute to daily candles.
- Signals: a level touched with the larger trend and confirmed by a smaller candle (5 minutes for 1H, 15 for 4H, 1 hour for daily),
  with entry, stop, two exits and lots. Scanned after every 5-minute candle; the chosen pair's price moves every 2 seconds.
- The page shows what the same signals earned since August 2025. So far all three timeframes lost money.

## Unreleased: NK F&O Screener matches Chartink and Zerodha, and shows why signals failed

- The stock list is today's F&O list from Zerodha's public file, read once a day (new route `/api/x/fno-stocks`). The built-in list
  was old: 31 stocks such as ADANIPOWER were missing and 17 had left F&O.
- R1, R2, R3 and S1, S2, S3 equal Zerodha's intraday chart: they use the last price traded the day before, and R3/S3 are the pivot
  plus or minus twice the day's range, everywhere in the app. Which stocks get listed still follows the official close, as on Chartink.
- R1 to R3 signals now come from 15-minute closes (09:45 to 15:00) instead of 5-minute ones. The stop is the low of that candle.
- Fire and Forget signals now come from 1-hour closes (11:15 to 14:15) instead of 5-minute ones. S2 and S3 count only when reached after
  the signal. Both scans still follow a running trade on 5-minute candles.
- An R1 to R3 signal needs more than 99,999 shares traded that day, as on Chartink.
- Backtest: how many signals reached the target, "Why signals failed" with a switch to leave out each circumstance, a figure for
  each since 2022, and what was against every single trade.
- Stocks whose daily and minute candles are on different sides of a split (BOSCHLTD, TECHM) are left out instead of giving wrong signals.

## Unreleased: Zerodha Kite CLI as a price source

- Broker settings, "Where prices come from": choose which live source is asked first (Automatic, Zerodha Kite CLI, Zerodha API keys,
  Dhan) and which delayed one gives chart candles (Yahoo Finance or TradingView). The background engine follows the live choice.
- New container `optionhub-kite` (`npm run kite`) around Zerodha's official `kite` program: option chains, quotes, candles, index
  ticks, holdings and today's trades with your own login (`kite auth login`, once a day) and no paid Kite Connect key. Read-only.
- The Kite CLI login is used gently: only for what is on screen and for option alerts. One request at a time with an uneven pause of
  1.5 to 3.5 s, one answer shared by all pages (8 to 15 s for quotes, 30 minutes outside the session), 5,000 requests a day, and a rest of 5 minutes
  or more when Kite refuses one. Daily candles and the saved candles of all stocks come from the other sources.
- Option prices from Zerodha now reach the background engine with their bid and ask.

## Unreleased: rotation graph, volume flow, forex stage and signal backtest

- Sector rotation: arrows and dated tails show where each sector is heading, Play goes through the last ten days or weeks, and a
  list says who is strong, weak or turning. The table has two tabs: own performance first, then against NIFTY, both over 5 periods.
- Smart money: traded volume from 5-minute candles. Threads and lights grow with it, a strip shows the money of every 5 minutes,
  and the table has volume against normal and net flow. Before, only prices were drawn. With "reduce motion" on, the page now says
  why nothing moves and can switch it on. On holidays the time axis covers the whole last session.
- Forex smart money page: the same stage for 57 pairs and 8 currencies, with tick volume, spread, RSI, volatility and structure.
- NK F&O Screener: Backtest tests past or recorded signals with your own amount, stop, target, exit time and trades a day.
- `docs/SCORING.md` explains every score, why two scores of one stock differ, and which to use. The research note's score is now
  called "Company score", the rotation table's "Strength in sector".
- The header shows NSE and forex separately. Forex hours follow New York time and know Christmas and New Year's Day.
- Forex backtester: a strategy without trades no longer claims that the candles are missing.
- The daily candle fetch asks for nothing on weekends and holidays once the last session is saved. The morning run of a trading
  day stays, because it finds splits.
- ClickHouse no longer keeps `metric_log` and `asynchronous_metric_log`, whose merging took a whole CPU core.

## Unreleased: bullish call condor

- Strategy builder: "Bullish Call Condor" template from `docs/tradestrategy.mp4`. It buys the call 5 strikes above ATM and the one 12
  strikes higher, and sells the two between them, with the bought legs first.
- F&O backtester: "Weekly bullish call condor" starting point, 3 days before expiry, with profit taken at 3 times the premium.

## Unreleased: forex playbook

- Forex playbook page: the eight setups of `docs/ICT and SMC strategy playbook.pdf` (ICT 2022 Model, Silver Bullet, Order Block
  Continuation, Optimal Trade Entry, Judas Swing, CRT Turtle Soup, Unicorn, Inversion FVG) on 30 pairs after each closed
  5-minute candle, with entry, stop, two exits and lot size, and each setup's past record.
- New ones go to Telegram as a message type of their own, with a warning when major US news is due.
- The forex backtester tests the same eight setups on 16 months of 5-minute candles, copied from an open MetaTrader 5.

## Unreleased: chart pictures on Telegram

- NK F&O Screener: new signals, R3, S2 or S3 reached and stops hit can come with the stock's 5-minute chart. Switched on under
  Alerts, Notifications, "Chart pictures"; off by default. Up to ten pictures go out as one album, and when a picture fails its
  text is sent alone. Drawn by Playwright with its Chromium or an installed Google Chrome.

## Unreleased: full-window charts, indicators and forex backtester

- Every candle chart opens over the full window and keeps refreshing until it is closed: Indian prices every 3 seconds in trading
  hours, forex every 2 seconds straight from an open MetaTrader 5.
- Charts draw EMA 50, EMA 200, Bollinger bands, pivot points and VWAP. The choice is remembered. VWAP needs candles shorter than a
  day and traded volume, which an index does not have.
- Forex backtester page: a strategy on saved MetaTrader candles with lots, spread, stop and target in pips, buying, selling or
  both. Results in dollars and pips, by month, pair and trade.

## Unreleased: stock portfolio and stock journal

- Portfolio: several portfolios of shares, filled from broker CSV files, a connected broker or by hand. Holdings show whether a
  sale is long-term and how many days are left. Splits, bonus shares and dividends come from the company database.
- Tax: capital gains of the year with set-off and losses carried forward, losses that would lower the tax, gains that fit into
  the ₹1.25 lakh exemption, and lots that are soon long-term.
- Portfolio reports: capital gains, tax by year, profit by stock and month, holdings, sectors, dividends and transactions, with CSV.
- Alerts on portfolio stocks (price, move of a day, a date), checked by the background engine every 5 minutes in trading time and
  sent as a message type of their own, which can go to its own Telegram bot.
- Stock journal: setup, stop, target, feeling, confidence, rules, mistakes and lessons for each share trade, with results by each of them.
- Company figures and statements are read once in 30 days instead of every day and every week. Prices still come daily.
- The pause between two requests to the TradingView container is random, 3 to 9 seconds.

## Unreleased: UI test fixes

- Max pain and gamma exposure no longer show rupee figures 65 times too large when some strikes hold positions of an older lot size.
- Futures build-up uses the open interest of all expiries, so rolling in expiry week is no longer called unwinding.
- Volatility and max pain across expiries use NSE's closing prices when there is no live chain, instead of sample data.
- Faster ClickHouse reads of daily candles and a faster Sector map. All findings: `docs/UI-TEST-REPORT.md`.

## Unreleased: forex tools, sector table, own strategies and Telegram bots

- Sector performance: sectors and industries over nine periods from 1 day to 5 years, in two tabs: own returns, and against
  NIFTY. Baskets by market value or equal weight; a row opens to its companies.
- Forex screener: currency strength meter, top gainers and losers with pips, RSI, volatility and how unusual the move is, and
  a currency heatmap over six periods. Both forex pages have a search and favourites.
- A pair's chart shows below it how every strategy did on that pair and its last signals, in rupees at your risk per trade.
- Forex chart: 1-minute and 5-minute candles. While a chart is open and MetaTrader runs, its candles are copied again every 10 s
  (1m) or 30 s (others), and order blocks, gaps, structure, liquidity and VWAP are read anew from the chosen candle length.
- Forex calendar: major and medium events of the week in Indian time.
- Strategies (Settings): the rules of all built-in forex and swing strategies, and a form for your own. Own strategies
  also run in the forex screener and the strategy screener.
- Backtester: Forex and Swing modes for these strategies, with monthly results, results by symbol and the latest trades.
- Telegram bots (Settings): up to five, each with its chats. Each alert can go to one bot; the bot set up before is kept.
  Publish buttons on the forex, sector, calendar, screener, scanner and backtest pages and in the alerts log send to the bot you choose.
- ICT/SMC buy alerts for forex pairs and swing stocks, sent by the background engine. For forex it copies new candles once an
  hour while MetaTrader 5 is open.

- The TradingView container is asked for one stock at a time, 20 a minute at most. Any error pauses all requests: 5 minutes,
  doubling up to 4 hours; the stock that failed is left out for a day. ICICIPRULI is asked for under its new name, ICICILIFE.
- Indian market data is polled in trading time only. After the close the swing engine asks once more from 16:00, and looks
  hourly until 21:00 for the day files of NSE. Open pages start again by themselves when the market opens.

## Unreleased: company data in ClickHouse

- A small Docker service, `company-sync`, saves figures, statements, index membership, dividends, splits and daily candles
  of every NSE company to ClickHouse each evening after 18:30, with the app closed too. It catches up after a missed day.
  Start it with `docker compose -f docker-compose.clickhouse.yml up -d`.
- The strategy screener and the AI read company figures from there; StockDB is only the backup now. The expected P/E is on
  this financial year's profit (TradingView), no longer on the year after (Yahoo).
- Service health shows the company data sync and when it last succeeded.

## Unreleased: service health

- Settings has a Service health page: the proxy, swing engine, desk service, AI model, MetaTrader 5, databases, TradingView
  scraper, NSE and Yahoo, each with its address, green when running and red when down, with the time the status last changed. The proxy checks them every
  15 minutes, also with no page open; "Check now" asks at once.
- Forex: the first copy from MetaTrader could never finish. It needs about 40 seconds a pair, was stopped after 5 minutes and
  saved nothing before the last pair. Now each pair is saved as it arrives, the main ones first, with a count on the page.
  A failed copy says why; before, the page kept showing "Copying".
- Smart money: the moving lights, the glide between readings and the price flashes follow Personalise › Motion. "Full" shows
  them on a device set to reduce motion; before, that setting had no effect there.

## Unreleased: guided tours

- Every page has a Tour button beside its title. It walks through the sections and tabs one at a time and says what each
  is for, how it helps, who it is for and which pages to read it with. It starts only on a click; Escape ends it, and the
  open tab and scroll position come back. The sector map has a tour for each of its three views.

## Unreleased: NSE's MCP servers

- Indices, sectors, F&O share prices and India VIX history come from NSE's two public MCP servers instead of its website,
  which refuses many networks. No key is needed. They have no option chain, OI, FII/DII, holidays or events: those keep their sources.
- F&O share prices: a connected Dhan account comes first, then NSE, which is 1 to 3 minutes behind. The feed pill says "Delayed" for NSE.
- The swing engine uses the same servers, so it asks Yahoo for far fewer prices. After the close the sector map shows
  NSE's official closes instead of the last trade.
- Candle store: a split stock that TradingView has not adjusted yet no longer puts the saved history back on the old scale.

## Unreleased: swing trading

Market Lab's swing-trading features, in this site under a new "Swing trading" menu with sub-menus. Its Python
calculations are copied unchanged (`services/market-lab`), so the numbers are the same.

- Three screens, grouped as in Market Lab: Smart money, Sector map (sector, then stock) and Swing lab (system, radar,
  kinds of stock, leaderboard), plus an Index journal, which had no screen before.
- A click on a stock opens its chart, levels, past trades and research note over the page. `?chart=TCS` in the address
  opens it directly; Back or Escape closes it.
- Smart money and the chart pop-up look like Market Lab's own, except the candles' levels: the nearest order blocks and fair
  value gaps, breaks of structure drawn from the swing they broke, volume, and all prices in one label column. "All levels"
  brings back the rest.
- The sector map's replay uses real 5-minute index candles, so it covers the whole day even when the swing engine was off
  for part of it. Market Lab's own replay stands still there. Railways has no candles and keeps the engine's record.
- The sector map is one page, as in Market Lab: a click on a sector shows its stocks as a web, a click on a stock its own
  view, and the side panel follows. Old `/sector-map/sector` and `/sector-map/stock` links still work.
- The radar scans until it has the last close's candles (it could miss a day), then compares its stocks with the live
  prices every minute of market hours and marks those above their trigger or at their stop. Market Lab only scans once a day.
- The Swing lab page works like Market Lab's: a click anywhere on a radar or leaderboard row opens the chart, the radar and
  "What kind of stocks" lists stand side by side, both tables show every year, and the verdict, scan time, "Filter off" label,
  risk to reward, cash labels and stock selection summary are back.
- "Company size" in the Swing lab shows small, mid and large caps instead of "Unknown". Market Lab itself still shows "Unknown":
  it only looked again when the sectors were missing too.
- NIFTY's daily smart-money chart works: the engine writes a missing VWAP as `NaN`, which browsers refuse.
- `npm run dev` also starts the swing engine; set it up once with `npm run swing:setup` (Python 3.10+). Docker has it as
  the `swing-engine` service.
- Sidebar: a page can have a sub-menu of its parts and sub-pages.

## Unreleased: strategy screener, AI scan and forex

A second Python service, `services/desk` (port 8811), started by `npm run dev`; set it up once with `npm run desk:setup`.

- Strategy screener (Swing trading): Nifty 500 and F&O stocks where one of 23 swing strategies fired in the last 5
  sessions, with entry, stop, 2R level, the same setup's 5-year record on that stock, and ROE, debt, growth and P/E.
- Scan using AI, there and in the NK F&O Screener: a request in plain words becomes strategies and number filters. The
  page shows what each rule removed and which parts of the request it could not check. AI review gives reasons for and
  against one stock. Built with Agno on the stock-research platform's model settings, keys and stockdb API.
- NK F&O Screener: the Smart money picture of the stocks the scan lists (latest session only).
- Forex trading: Forex pairs (currency strength, 57 registered pairs) and Forex screener (30 of Market Lab's strategies,
  buying and selling, with the record on each pair). Candles are copied from an open MetaTrader 5; Option Hub never opens
  it and never sends an order. `npm run desk:mt5` installs the reader (Mac).

## Unreleased: stock scanners and sector rotation

Features taken over from Tradersplatform, rewritten on Option Hub's own data and design
([docs/TRADERSPLATFORM-INTEGRATION.md](docs/TRADERSPLATFORM-INTEGRATION.md)).

- Stock scanner: 13 daily scans over the F&O stocks, own scans, and a backtest of any scan.
- NK F&O Screener (first called Intraday scanner): R1 to R3 breakout and Fire and Forget, with a replay of past days and optional background
  alerts on Telegram or a webhook. It never places orders.
- Daily record of the NK F&O Screener in ClickHouse (optional, `docker-compose.clickhouse.yml`): see saved days, and
  check a replay against the signals seen live.
- Notification hub (Alerts, Notifications): switch each Telegram and webhook message on or off, per chat. New messages:
  morning watchlist, follow-ups at R3 or the stop, timed updates, early warnings, day summary, prices stopped, option
  levels, and one evening message with sector rotation changes and finished backtests.
- Price chart: 1, 5, 15-minute and 1-hour candles, refreshed every minute in market hours; times are in IST (were UTC).
- Data sources: Zerodha is listed first and is the first choice for chart candles. The tradingview-scraper container is a
  backup candle source (`/api/source-candles`), and both show their state in the Data sources lists.
- Live candles use any connected broker first, and the tradingview-scraper container only when neither a broker nor Yahoo
  answers. Backtests and replays use the saved candles, and fill missing days from tradingview-scraper first.
- Option chains from a broker other than Dhan now carry that broker's name on every badge (they said "Dhan").
- Option chains without a broker: the real listed strikes, closing prices and OI from NSE's daily F&O file, for every F&O
  stock and NSE index, instead of generated sample strikes. The symbol picker now lists
  every stock in NSE's current F&O list.
- Sector rotation: relative rotation graph against NIFTY, sector ranking and leaders.
- Backtester: EMA 9/21 cross, long and short, one side only, or with modelled option prices.
- Proxy: `/api/yahoo-chart` takes `priority=background`; new engine routes `scanners`, `hub` and `backtests`.
- New [docs/FEATURES.md](docs/FEATURES.md): every page, its code and its data.

## Unreleased: live-market fixes

Found by running every page against live Dhan data during market hours.

### Numbers
- IV and Greeks are solved with Black-76 on the chain's parity forward for every strike. Dhan's own IVs are
  spot-based (call and put at one strike 1-2 points apart, deep ITM legs at 0% or 59%), which skewed ATM IV,
  expected moves and IV rank.
- Premium traded, flow-tape premium and "contracts", and unusual-activity premium no longer multiply Dhan's
  unit volumes by the lot size again (NIFTY premium was 65x too high, SENSEX 20x).
- Margin estimate recalibrated against Dhan's calculator (index scan 9%, stock 13.5%): a short ATM NIFTY lot
  was estimated about 30% low.
- Stock chains show moves in rupees, not points; "−0 pts" reads "0 pts"; phone LTP change shows the sign on
  the percentage; axes in crores keep digit grouping; the expiry-day chart says "First 10:10" when recording
  started after the open.

### Live data
- Stock option chains (RELIANCE, HDFCBANK, …) come from Dhan instead of falling back to NSE or sample data.
- Futures page: live near, next and far futures from Dhan quotes, with basis, carry, rollover and OI change
  against yesterday's bhavcopy (new `/api/x/futures-live`).
- F&O screener, F&O volume and breadth work when NSE is blocked: every F&O stock quote from Dhan
  (new `/api/x/fno-quotes`); India VIX from Dhan's index quotes.
- The proxy backs off from NSE when it times out, not only on 403 (calls took up to 45 s each and delayed
  every fallback); Dhan quote calls get their own 1-per-second lane (bursts were answered with 429 and
  froze other Dhan calls for a minute).
- The feed pill no longer flashes "Connected" when Dhan accepts the socket and drops it at once; reconnects
  back off instead of retrying every 2 s.
- Volatility shows the nearest three expiries while the full term structure loads, and says "Loading"
  instead of "Last saved · Offline".

### Speed
- The option chain recomputes gamma walls at most every 30 s (or on a 0.25% spot move) and compares Greeks
  at display precision, so fewer rows re-render per poll.

### Rust proxy
- Trusts native roots plus `SSL_CERT_FILE`, `SSL_CERT_DIR` and `NODE_EXTRA_CA_CERTS` (webpki roots as a
  fallback), so it works behind inspecting corporate proxies. Same feed "connected" confirmation as Node.

## 3.1

### Make it yours
- Personalise page: accent colour, density, text size, corners, motion, number grouping, startup page, default
  symbol, refresh rate, toolbar widgets, and backup and restore (broker keys are never exported).
- Build your own dashboards: several boards, 26 widgets, drag and resize, templates, share links.
- Sidebar favourites and hidden pages, your own phone tabs, recents in Cmd K, saved option-chain column presets.

### Trade better
- Tick-live option chain: visible strikes stream from the Dhan feed with cell flashes.
- Exact Dhan margin with hedge benefit in Strategy builder and Optimizer.
- Read-only Dhan positions, funds and trades in Positions, 1Cliq and Journal.
- Strategy lab: adjustments with before/after payoff, compare up to 3 strategies, what-if heatmap, replay, undo.
- Ideas: the market read turned into explained, ranked strategy ideas.
- Backtester: intraday tests on recorded snapshots, monthly returns heatmap, parameter sweep.

### Under the hood
- Proxies route ticks per browser tab and answer rate limits explicitly; the Rust proxy gains margin-calc.
- Dead code removed; a GEX test no longer depends on the time of day.

## 3.0

### Design and shell
- New clean, broker-app-style design: flat page, hairline borders, capsule controls, one accent colour.
- Island sidebar, macOS-style toolbar, own icon set, light and dark themes, colour-blind palette.
- Native-style tab bar on phones (Dashboard, Option Chain, Futures, Strategy, More) with safe-area support.
- Option chain opens in a trader's view with stacked bid and ask, key levels, market depth and price headers.
- Lighter dashboard, row rules instead of stripes, calmer ATM rows.

### Native apps
- Tauri v2 shell for macOS, Windows and iOS around the same React UI.
- Rust proxy (`crates/proxy-rs`): security model, market data, snapshots and the live Dhan `/ws` feed. The trading port is in progress.

### Data
- Index prices come from Dhan when NSE is unavailable; the feed pill reports what is actually connected.
- New Watchlist.
- Futures: untraded contracts use NSE's settlement price; build-up scanner, basis and carry, VWAP.
- Fixes to Dhan intraday dates and Greeks for contracts without saved snapshots.

### Trading safety
- The trading lock now blocks new orders but allows exits; fresh installs start unlocked.
- Exits no longer wait on the audit log.

### Performance and quality
- Route-level code splitting and vendor chunks.
- Dependency security upgrades (npm audit findings 26 to 4, none high or critical).
- `npm run screenshots` regenerates the documentation screenshots from `docs/screenshots/manifest.json`.
