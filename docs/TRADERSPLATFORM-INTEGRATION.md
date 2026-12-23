# Tradersplatform integration

Tradersplatform is a Python (Flask) application with its own database, brokers and pages. This file lists its
features, says which ones were added to Option Hub, and why the others were not.

Rules followed: Option Hub is the base; its stack, design and data sources stay; features both apps have are not
copied; the rest is rewritten for Option Hub, not ported line by line.

## Feature list and decision

| Tradersplatform feature | Source folder | Decision | In Option Hub |
|---|---|---|---|
| Stock scanners and own scanners | `scanner/` | Added | Stock scanner |
| Scanner backtest | `scanner/` | Added | Stock scanner, Backtest tab |
| Sector rotation monitor | `rotation/` | Added | Sector rotation |
| R1 to R3 breakout | `pivots/` | Added | NK F&O Screener |
| Fire and Forget | `desk/rules.py` | Added | NK F&O Screener |
| Replay of past days | `replay/` | Added | NK F&O Screener, Past days |
| Telegram message for a new scanner signal | `bots/`, `notifications/` | Added on the existing channel | NK F&O Screener, Background alerts |
| Scanner bots: morning list, follow-ups, timed updates, early warnings, day summary, prices stopped | `bots/` | Added | Alerts, Notifications |
| Messages for rotation changes and finished backtests | `rotation/`, `scheduling/` | Added as one evening message | Alerts, Notifications |
| MACD support and resistance | `levels/macd_sr.py` | Added | Support and resistance columns of the stock scanner |
| EMA 9/21 backtester | `strategy/`, `backtest/` | Added | Backtester, EMA cross |
| Market overview: breadth, movers, sectors | `overview/` | Already here | Dashboard |
| Floor pivots, stock chart | `pivots/`, `charting.py` | Already here | Chart levels |
| Paper trading | `desk/`, `execution/` | Already here | Paper trading |
| Broker connections | `brokers/` | Already here | Broker settings |
| Option strategy backtests, F&O screening | `backtest/`, `desk/` | Already here | Backtester, F&O screener |
| EMA auto-trader (paper and live) | `live/`, `execution/` | **Not added yet** | – |
| F&O desk: strikes for each scanned stock, and a watch of each option's own R1 and R3 | `desk/monitor.py`, `pivots/strikes.py` | Added as messages, without the VWAP check and the watchlist page | Alerts, Notifications |
| Forex and gold | `markets.py`, `integrations/` | Left out: needs an MT5 terminal, a new data source | – |
| Minute recorder | `minutes/` | Added for the F&O stocks and indices. Its history was copied once | All scanner pages |
| Postgres | `timeseries/` | Left out | – |
| ClickHouse | `timeseries/` | Candles and the daily record of scans, in its own container | All scanner pages |
| Groww feed | `marketdata/` | Left out: data sources stay as they are | – |

**Not added yet, and why.** The live auto-trader places broker orders by itself, and Option
Hub's engine deliberately has no order path. It needs its own decision on limits and safety.

## Where the code is

| Part | Files |
|---|---|
| Daily scans, scan backtest, MACD levels | `src/lib/stockScan/`, `src/components/stockScan/`, `src/pages/StockScanner.tsx` |
| Intraday rules, shared by page and engine | `server/engine/shared/intradayScan.mjs` |
| Intraday page | `src/pages/IntradayScanner.tsx` |
| Background scan and messages | `scanTick` and `eveningTick` in `server/engine/engine.mjs`, texts in `server/engine/scanReport.mjs` |
| Daily record and its check against a replay | `server/engine/scanRecorder.mjs`, `src/lib/stockScan/recordCheck.ts`, `docker-compose.clickhouse.yml` |
| Saved candles | `server/engine/candleStore.mjs`, `candleSync.mjs`, `candleSources.mjs`, `scripts/import-candle-history.mjs` |
| Notification hub | `server/engine/hub.mjs`, `src/components/alerts/NotificationHub.tsx` |
| Rotation | `server/engine/shared/rotation.mjs`, `src/lib/rotation/`, `src/components/rotation/`, `src/pages/SectorRotation.tsx` |
| EMA backtest | `src/lib/backtest/emaCross.ts`, `src/components/backtest/EmaBacktest.tsx` |

They read the candles saved in ClickHouse, and Yahoo through the existing `/api/yahoo-chart` route for the rest. Its new `priority=background`
parameter lets an open chart go ahead of a scan.

## Results will differ from Tradersplatform

| Topic | Tradersplatform | Option Hub |
|---|---|---|
| Stocks scanned | All of NSE | The built-in F&O list, about 200 stocks |
| Sectors | NSE sector indices | Equal-weight average of the F&O stocks in each sector |
| Rotation benchmark | Nifty 500 by default | NIFTY 50 |
| Intraday candles | Recorded minutes | Saved 1-minute candles; without a database Yahoo 5-minute candles of the last 58 days |
| Brokerage on stocks | Groww rates | ₹20 or 0.03% per order, whichever is lower |
| Rotation shortlist | Pass and fail lists, second benchmark, 52-week range | Score and leaders only |
| EMA on options | Recorded option prices | Prices modelled with Black-Scholes and the previous India VIX close; indices and intraday only |

## Notifications compared

| Topic | Tradersplatform | Option Hub |
|---|---|---|
| Option levels | 1-minute close above R1 or R3 and the VWAP | Last price above R1 or R3, checked every 5 minutes for up to 15 stocks. No VWAP: no source gives it for options |
| Start of a scanner | Per bot | Per scanner, from 09:30 and 10:15 |
| Early warnings | Held for the next update | Sent as they happen |
| Rotation changes | Also breadth, score jumps and stock shortlists | Quadrant moves, scores crossing 70 or 30, weekly and daily alignment |
| Choosing the day's bots | Each morning | Stays on until switched off |

## Known limits

- Live option levels need Zerodha or Dhan keys. Strikes do not: they come from the last day's NSE file.
- Both apps can use the same Telegram bot. If both run at once, similar messages arrive twice.

- Yahoo does not adjust for demergers and some bonus issues. The daily pages scale the earlier prices when a stock
  opens more than 30% away from its last close, and name those stocks under the table. A real shock of that size
  would be scaled too. The intraday scanner uses the prices as they are, so its levels and 20-day average are wrong
  for such a stock on that day and for some days after.
- The first scan of a day loads about 200 stocks and takes around half a minute.
- Yahoo candles can be delayed, so an intraday signal arrives after the price moved. Signals more than 20 minutes old
  are logged and not sent.
- Background alerts need the Node proxy. The Rust proxy has no engine. It also ignores
  `priority`, so in the desktop app a chart opened during a scan can wait behind it.
