# UI test report, 24 December 2026

Tested with agent-browser after market hours (21:30 to 22:10 IST), with no broker logged in and the NSE website switched off
(`NSE_SITE=off`). In this setup, 401 and 502 answers from the broker and NSE routes are expected.

## What was tested

| Check | Coverage | Result |
|---|---|---|
| Every page at 1440 × 900 | about 45 pages, symbol, sector and contract pages, 404 | no crash, no console error, no `NaN` or `undefined`, no sideways scroll |
| Every page at 390 × 844 (phone) | 46 pages | the same |
| Tabs, toggles and filters | about 400 clicks on 41 pages | no crash or bad value |
| Dark theme | 9 pages, by eye | fine |
| Search (⌘K) and shortcuts (?) | open, search, go to page, close | fine |

Not tested: live market hours, a logged-in broker, live ticks, real orders, sending Telegram messages, AI scans, filling in and
saving forms. Buttons on 1Cliq, Orders, Positions, Broker settings, Telegram and Service health were not clicked.

## Bugs fixed

| # | Page | Bug | Cause and fix |
|---|---|---|---|
| 1 | Max pain, Gamma exposure | Rupee figures 65 times too large for the front NIFTY expiry | OI in shares was read as contracts: 8% of strikes still hold positions from an older lot size, and the check wanted 95% whole lots. It now wants 80% (`inferQtyUnit`, `inferPrintOiUnit`). |
| 2 | Futures | In expiry week the scan showed 0 long and 0 short build-ups, 163 long unwinding; index badges contradicted the OI beside them | Only the near month was read, which empties as positions roll. Build-up now uses the OI of all expiries: 19 long, 98 short, 24 covering, 60 unwinding. |
| 3 | Volatility, Max pain across expiries | Sample data (NIFTY 24,250) while other pages had the real close (25,280) | The multi-expiry chain had no fallback. It now uses NSE's daily F&O file, like the single chain. |
| 4 | F&O screener, Volatility | "Live" shown with the market closed | The labels now also check the trading session. |
| 5 | Max pain | Left axis labels cut off | Wider axis. |
| 6 | Dashboard | Monthly NIFTY expiry called "weekly" | The text now uses the type of the expiry. |
| 7 | Events | Weekday headings on the right, dates on the left | Headings moved to the left. |
| 8 | Sector performance | "End of day · —, —" | The service sent its cache key as the time. Needs a restart of the app. |
| 9 | Sector map | 0.5 to 0.8 s for each request | Averages of about 500 stocks were calculated each time. Now kept until new candles come: 424 ms to 27 ms, measured outside the server. Needs a restart of the app. |

## ClickHouse

`candles_1d` is now indexed in blocks of 256 rows instead of 8,192, and three queries were rewritten. CPU time, best of 3:

| Query | Before | After |
|---|---|---|
| Daily candles, 215 stocks, 1 year | 6,948 ms | about 2,050 ms |
| Daily highs, 1 year | 2,836 ms | 323 ms |
| Last day of each stock | 1,495 ms | 116 ms |
| Last closes of each company | 9,896 ms | 3,408 ms (memory 654 to 90 MB) |
| Newest minute of each stock | 128 ms | 37 ms |
| One stock | 164 ms | 79 ms |

Row count (8,317,450) and checksum were the same before and after. The old table was deleted after a second comparison.

## Left as they are

- Sector map: labels of bubbles that are close together overlap.
- Backtester: form fields show below the fixed "Run backtest" bar while scrolling.
- F&O screener: the near-ban alert also lists stocks above 95% of the limit, which are past "near".
- SENSEX expected move uses sample data, and says so: NSE's file has no BSE contracts.
- The first load after a start is slow on the dashboard, forex and sector pages; later loads take 0.03 to 0.3 s.
- Every page asks for `market-status`, which answers 502 while the NSE website is switched off.
