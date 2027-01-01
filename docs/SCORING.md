# Scores in Option Hub: what each one means and which to use

Written 25 December 2026. Formulas were read from the code; the file is named with each one.

## Why the same stock has two different scores

| | Company score | Strength in sector |
| --- | --- | --- |
| Where | Swing trading and Smart money: the research note under a stock's chart | Sector rotation: the stock table |
| Question it answers | Is this a good company at a fair price? | Is its share price stronger than its sector's other stocks right now? |
| Made from | Sales, profit, debt, valuation, industry. Share price: a tenth | Share price and volume only |
| Compared with | Fixed limits, the same for every company | Only the other F&O stocks of the same sector |
| Changes | When results are filed, slowly in between | Every day, and again when you switch Daily to Weekly |
| 80 means | Strong company | Near the top of its sector |

They are not two attempts at one number, so they should not match. Two examples of how they part:

- A sound company whose share has fallen for three months: company score high, strength low.
- A weak company in a sharp rally: company score low, strength high.

Two more reasons for a gap: strength is a rank, so the best stock of a falling sector still scores near 100; and
Daily and Weekly are two different calculations.

## Which one is right to use

Neither replaces the other. Use the one that answers the question you have:

| Your trade | Use | Leave out |
| --- | --- | --- |
| Intraday | Displacement and volume on Smart money, the NK F&O Screener's rules | Company score |
| Swing, days to weeks | Strength in sector first, then use the company score to drop weak companies | |
| Months and longer | Company score first, then strength to choose the time | |
| Options | IV level, liquidity, the optimizer's rank | Both stock scores, except for direction |

For swing trades a simple order is: choose a sector, take stocks with a strength of 70 or more, drop those with a
company score under 48 (grades Weak and Poor), then look at the chart. The 48 is the app's own grade limit. No test
here shows that dropping them improves results.

We do not add the two into one number. A single 65 could be a good company in a falling share or a poor one in a
rally, and those call for opposite actions.

### What our own data says

I ran the Daily strength score on the app's stored candles: 48 separate 20-session periods from January 2023 to
December 2026, about 200 F&O stocks. The figure is the average return over the next 20 sessions, minus the average of
all these stocks.

| Group | Return above average | Periods it was ahead | t-value |
| --- | --- | --- | --- |
| Strength 70 or more | +0.43% | 58% | 2.3 |
| Strength 70 or more, and sector in the top third | +0.93% | 54% | 1.9 |
| Strength 30 or less | +0.05% | 50% | 0.2 |
| Top third of sectors by sector score | +0.20% | 52% | 0.7 |
| Bottom third of sectors | +0.11% | 52% | 0.4 |
| Leading | +0.22% | 52% | 0.8 |
| Improving | −0.76% | 36% | −1.4 |
| Weakening | +0.16% | 47% | 0.4 |
| Lagging | +0.24% | 51% | 0.8 |

How to read it:

- The strength score helped a little. A t-value above 2 is usually called meaningful, but with nine groups tested one
  such value can also be luck.
- The sector score and the four quadrants on their own did not predict returns. Use the rotation graph to see what is
  happening, not as a buy signal. "Improving" in particular was not an early entry.
- The test is kinder than reality: it uses today's F&O list, so stocks that were dropped are missing, and it has no
  costs. A round trip can cost more than 0.43%.
- The company score cannot be tested this way, because its past values were never stored.

### What published research says

- **Momentum of industries.** Moskowitz and Grinblatt found that industries carry much of the profit of stock
  momentum. That supports looking at the sector before the stock. Our four years do not confirm it for these sectors.
  [AQR summary](https://www.aqr.com/insights/research/journal-article/do-industries-explain-momentum)
- **Rotation graphs.** StockCharts states that they "are not a trading system, and there are no predefined trading rules
  or signals", that sectors do not always go round clockwise, and that RS-Ratio matters more than RS-Momentum. Our sector score
  follows that: 30% against 25%.
  [ChartSchool](https://chartschool.stockcharts.com/table-of-contents/chart-analysis/chart-types/relative-rotation-graphs-rrg-charts)
- **Momentum at NSE.** The Nifty200 Momentum 30 index scores stocks by 6 and 12-month returns, adjusted for
  volatility. Ours uses one week to three months and no volatility, so it is faster and noisier.
  [Factsheet](https://www.niftyindices.com/Factsheet/Factsheet_Nifty200_Momentum30.pdf)
- **Quality at NSE.** The Nifty200 Quality 30 index uses return on equity, debt to equity and the steadiness of profit
  growth, a third each; financial companies skip the debt part. Our company score covers more, and like NSE it judges
  the debt of financial companies differently.
  [Method](https://archives.nseindia.com/content/indices/Method_NIFTY200_Quality30.pdf)
- **Quality pays.** Asness, Frazzini and Pedersen define quality as profitability, growth and safety, and found higher
  risk-adjusted returns for it in the US and across 24 countries. They leave price out of quality; our company score
  mixes valuation in (15%).
  [Quality minus junk](https://research-api.cbs.dk/ws/portalfiles/portal/60211462/lasse_heje_pedersen_et_al_quality_minus_junk_publishersversion.pdf)

NSE too keeps momentum and quality as two separate indices, which is the same choice as here.

## Every score, section by section

### Swing trading

**Company score**, 0 to 100, `services/market-lab/lab/research.py`. Seven parts, each 0 to 10. A part without data is
left out and the rest are weighted up.

| Part | Weight | From |
| --- | --- | --- |
| Growth | 20 | Sales and profit against a year earlier, and the newest quarter |
| Business | 15 | Company size, share of quarters with a profit |
| Profitability | 15 | Profit margin against what is normal for its kind |
| Financial health | 15 | Debt to equity and the profit record; banks and lenders by the record alone |
| Valuation | 15 | Price to earnings against the sector's |
| Industry and economy | 10 | Sector against NIFTY over 3 months, and oil, rupee, rates and similar |
| Momentum | 10 | Uptrend, distance from the high, 3 months against NIFTY |

Grades: Strong from 75, Good from 62, Average from 48, Weak from 35, Poor below.
Limit: banks and lenders get no debt check, and with few filings a score may rest on two or three parts.

**Fundamental strength**, 0 to 100, Portfolio, "Company check", `src/lib/portfolio/company.ts`. The company score's parts about the
business only: business 15, growth 20, profitability 15, financial health 15, with the same grades. Valuation, industry and the share price are
left out. Shown when three of the four parts are known. The page accepts scores up to a week old. **ROCE** beside it is worked out as operating
profit of the last four quarters on own capital plus debt; banks and lenders have none.

**Colours of the company figures**, same place. Healthy / risk, in between "watch": P/E and P/B up to / above 1.5 times the sector's median;
ROCE and ROE from 15% / below 10%; debt/equity up to 1 / above 2; net margin from 10% / below 5%; sales and profit growth from 10% / below 0.
Debt and margin of the Finance sector get no colour. The sector median counts companies worth ₹1,000 crore or more (TradingView's sectors), so
it differs from the sector P/E of NSE in the research note. These are rules of thumb, not a standard.

**Displacement** (Smart money), `services/market-lab/sm/feed.py`. Move since the open divided by the average daily range
of the last 20 days. 1 means a full normal day's move is already done. It ranks the stage. It is not a forecast.

**Volume × normal and Net flow** (Smart money), `src/lib/swing/flow.ts`. Volume so far divided by the average whole day
of the last 20, so early in the day a figure of 0.3 can be busy. Net flow is the money traded in rising 5-minute candles
minus that in falling ones. Candles do not show who bought.

**Price action on the charts** (Smart money, stock and forex charts), `services/market-lab/sm/pa.py`; its numbers are in `Cfg` there. No score. Everything is
read from closed candles, and nothing is known before the close that confirms it. ATR is the plain average range of 14 candles.

| Drawn | Rule |
|---|---|
| Swing | Higher than the 3 candles before and not lower than the 3 after (lows upside down). The board of today's 5-minute candles uses 2 |
| BOS, CHoCH, CHoCH+ | A close beyond the last swing: with the trend, against it, or against a trend that had already failed to make a new extreme. The first one is only called Break |
| Order block | 6 candles at most 2.5 ATR high, a close out of them and 1.5 ATR within 3 candles. The box is the last opposite candle |
| Breaker, inverted FVG | An order block or gap that a close went through: it now works the other way, once |
| Propulsion block | A return to an order block that holds its middle, then a move of 1 ATR within 5 candles. Ends with its order block |
| FVG | Wicks of candles 1 and 3 do not meet, candle 2 has the largest body and that colour, height 0.1 ATR or more. Jumps between sessions do not count. Charts drop a gap or balanced range once a candle closes inside it or a wick has gone all the way through; inverted ones are not drawn, only named among the day's events. The tests below used the older end, a close beyond it |
| Balanced range, breakaway | Two opposite gaps that overlap within 30 candles; a gap untouched for 10 candles with a breaker, inverted FVG or balanced range beside it |
| Supply and demand | A move of 1.5 ATR, up to 6 small candles at most 1.5 ATR high, then 1.5 ATR back the other way. The box is the small candles |
| Liquidity | High and low of the previous day, week and month; equal highs or lows (0.1 ATR, 5 to 100 candles and 1 ATR between them); the nearest swings not yet reached (BSL, SSL) |
| Grab, sweep | A level is run and price closes back: in one candle with a long wick, or within 10 candles. Later than that it is a break |
| CISD | Within 10 candles after a grab or sweep, a close through the open of the candles that ran the level |
| SMT | NIFTY and BANKNIFTY, EURUSD and GBPUSD, AUDUSD and NZDUSD, gold and silver, EURJPY and GBPJPY: only one makes a new high or low, while their last 50 candles moved together (0.6 or more) |
| Premium, discount | Upper and lower half of the running move, from where the last break began. Gone once a close passes its start |

A zone ends with a close beyond it, not a wick, or 200 candles after it formed. Of two of a kind that mostly overlap the newer is drawn.

**None of these is a signal by itself.** Tested on 31 December 2026: in at the next open after the confirming candle (for zones: the first return that closes away from it), stop
beyond the zone or the extreme, target 2R (order blocks 1.5R), against an entry at a random nearby candle with the same direction and stop. Average per trade after costs, standard error in brackets:

| | 24 shares, 15m, 2023 to 2026, 0.06% | Random | 80 shares, daily, buys, 2010 to 2026, 0.25% | Random | 13 pairs, 1H, Feb to Dec 2026, about 1 pip | Random |
|---|---|---|---|---|---|---|
| Order block | -0.18R (0.01) | -0.16R | 0.03R (0.03) | 0.01R | -0.21R (0.04) | -0.10R |
| FVG | -0.25R (0.01) | -0.24R | -0.02R (0.02) | 0.01R | -0.25R (0.03) | -0.24R |
| Inverted FVG | -0.22R (0.01) | -0.26R | -0.05R (0.02) | -0.01R | -0.21R (0.03) | -0.25R |
| Breaker | -0.17R (0.02) | -0.17R | -0.02R (0.03) | 0.02R | -0.26R (0.05) | -0.14R |
| Sweep | -0.28R (0.01) | -0.31R | -0.05R (0.02) | -0.10R | -0.29R (0.03) | -0.35R |
| CISD | -0.12R (0.01) | -0.13R | 0.11R (0.02) | 0.09R | -0.14R (0.04) | -0.15R |
| BOS | -0.08R (0.02) | -0.06R | 0.09R (0.02) | 0.21R | -0.19R (0.04) | 0.04R |
| CHoCH+ | -0.10R (0.02) | -0.13R | 0.12R (0.03) | 0.11R | -0.08R (0.05) | -0.11R |

SMT (3R): NIFTY and BANKNIFTY 15m 889 trades -0.17R (0.06), random -0.06R; four forex couples 1H 672 trades -0.06R (0.07), random -0.05R. The others did no better, nor did only
trading with the trend or in the cheap half. Breakaway gaps are no entry and were not tested. Daily gains are the market's own rise, and the shares are today's F&O list, which flatters them. As a filter
on the 48,676 past trades of the swing setups (3R or 40 days), 4 of 225 combinations were better in both halves of the record and 10 were worse: luck. So no strategy uses them.

### Sector rotation, `server/engine/shared/rotation.mjs`

**Sector score**, 0 to 100, against the other sectors: RS-Ratio 30%, RS-Momentum 25%, breadth (share of stocks above
their averages) 20%, returns against NIFTY 15%, volume 10%. All but breadth are ranks.

**Strength in sector**, 0 to 100, against the other stocks of the sector: ahead of the sector 30%, ahead of NIFTY 20%,
trend against the averages 20%, volume 15%, last week's and month's return 15%.
Limit: in a sector with four stocks the steps are large, so 100 and 67 can be close together in price terms.

### Forex

**Currency strength**, 0 to 10, `services/desk/market.py`. Average 24-hour move against the other seven main currencies,
each move divided by that pair's usual one. 5 is neutral; 0 and 10 are an average of two usual moves.

**Displacement and Volume × normal** (Forex smart money), `services/desk/stage.py`. As for stocks, but from 17:00 New
York, and the volume is compared with the same hours of the last 20 days. It counts price changes at your broker,
because forex has no central exchange.

**Forex ICT tracker**, `services/desk/htf.py`. No score: a signal is there or not. Measured on 30 pairs, August 2025 to 24 December
2026, recorded spread paid, average per trade with its standard error: 1H levels 1,326 trades, 21% won, -0.23R (0.03); 4H 443 trades,
20% won, -0.16R (0.07); daily 82 trades, 16% won, -0.35R (0.10). All three lost money. Order blocks on 1H lost 0.14R over 49 trades, too
few to mean anything. The rules were set before this was measured and not adjusted to it. "Won" leaves out trades that took half at 1R
and were then stopped, which end near 0R.

**Strength of a forex signal** (ICT tracker, playbook), `strength()` in `services/desk/play.py`. The direction of the 1-hour and 4-hour
charts (last closed candle, last break of structure) when the signal came. Strong: both point its way. Medium: one does. Weak: neither.
The word does not change the lots: every page uses the lots chosen there, 0.01 to begin with. This is a rule by choice, not a tested
edge. Measured on 29 December 2026 on the tracker's past signals, average per trade with its standard error: 1H levels Strong 896
trades -0.25R (0.04), Medium 441 trades -0.21R (0.06); 4H levels Strong 180 trades -0.19R (0.10), Medium 264 trades -0.15R (0.10). So the
page shows the past result of equally strong signals beside the word. A signal follows the trend of its own levels, so 1H and 4H levels
never give a Weak one. Earlier tests: a count of eight agreeing reasons did not help on 3,097 past trades; only a spread up to 10% of the
risk helped in both halves of the time, on 1H -0.05R against -0.31R, which is still a loss.

**FVG Intraday** (Forex playbook), `fvg_intraday()` in `services/market-lab/lab/playbook.py`. Our own setup for 50 to 100 pips within 4 hours,
gold counted at $0.10 a pip. How much room there is, London and New York hours, August 2025 to December 2026: within 30 minutes gold went
50 pips one way in 52% of cases, silver in 11%, EURUSD, GBPUSD and USDJPY in under 1%. Within 4 hours: 80%, 40%, 3%, 7% and 7%. So the rule asks for
enough movement and gives EURUSD almost no trades. 32 variants were fixed beforehand (5 or 15-minute gap, entry at its middle or after a
turn, 30 or 240 minutes, target of 1 or 1.5 times the risk, fixed or up to the 1-hour high), measured on XAUUSD, XAGUSD, EURUSD, GBPUSD and USDJPY, spread
paid. The best of the first half (at least 100 trades) earned +0.07R (0.10) there and -0.01R (0.11) in the second half: no proven profit. The best
30-minute variant went from +0.06R to -0.08R. On the other 25 pairs the chosen rule lost 0.13R (0.06) over 395 trades, which is why it is announced for starred pairs only.

**Key Level Reversal** (Forex playbook, "Support and resistance" on the ICT tracker), `key_level()` in `services/market-lab/lab/playbook.py`. Our own
setup: a support or resistance inside the 61.8 to 79% pullback of the 1-hour swing, and a 15-minute reversal candle on it. Measured on 30 pairs,
August 2025 to December 2026, spread paid. First round, 16 variants fixed beforehand (5 or 15-minute candle, one or two levels, 1H or 1H and
4H trend, pullback from 50% or 61.8%): all lost over all pairs, about -0.3R, mostly to the spread. Second and last round, 16 variants with the
spread capped at 10% of the risk (15-minute or 1-hour candle): the best of the first half on the five starred pairs with at least 100 trades was
kept: +0.10R (0.13) there, +0.03R (0.16) in the second half. That is not told apart from luck. Of 391 trades 81% ended at the stop, some after half was out,
and gold made all of the gain (+0.33R, 0.21); the other four together lost a little. The remaining 25 pairs lost 0.26R (0.08), so it is announced for starred pairs only. Two levels together were not better than one, and no candle
pattern or kind of level stood out.

**Sweep MSS FVG, Sweep OTE, Sweep IFVG, Sweep Breaker Block** (Forex playbook), `_at_key_level()` in `services/market-lab/lab/playbook.py`. Four separate setups read
from the drawings of an "Entry models" post: a resting low is swept inside a higher-timeframe support, then a gap after the structure shift, a 62 to 79% pullback, an inverted gap or a breaker
with a gap. The drawings give no numbers for stop, exit, hours or timeframe; those are the playbook's. 30 pairs, August 2025 to December 2026, spread paid and capped at 10% of the risk. 16 variants fixed
beforehand (four entries, 1H and 4H or 4H and daily levels, any or a rising 1-hour trend). Kept: the best of the first half over all pairs with at least 100 trades; for MSS FVG all three such
variants lost 0.16R there, and it uses the same levels as the others. Average per trade with its standard error:

| Setup | First half | Second half | Starred pairs, second half | Won |
|---|---|---|---|---|
| Sweep Breaker Block | +0.13R (0.15), 110 trades | +0.09R (0.17), 94 | -0.04R (0.19), 67 | 28% |
| Sweep OTE, 1-hour uptrend | 0.00R (0.16), 103 | +0.04R (0.15), 106 | +0.19R (0.22), 64 | 25% |
| Sweep IFVG | -0.05R (0.10), 109 | -0.09R (0.10), 84 | -0.08R (0.13), 58 | 62% |
| Sweep MSS FVG | -0.16R (0.08), 205 | -0.11R (0.10), 179 | -0.26R (0.12), 104 | 20% |

No proven profit: the first two cannot be told from luck, IFVG wins often but small, MSS FVG lost in both halves. So all four are announced for starred pairs only.

### Breakouts, momentum and candle patterns

Tested on the stored daily candles from 2007 to 2026: each day the 500 most traded stocks, delivery costs of 0.34% paid, 2007 to 2016 and 2017 to
2026 apart. "Market" is all of them in equal parts. Every stock in the database is still listed today, so failed companies are missing and
every long-only result is flattered.

| About to break out (`breakout()` in `lab/signs.py`) | Broke out within 5 candles | Other stocks | Gain above the market, on average |
|---|---|---|---|
| 50-day high | 49% | 11% | 0.4% in 20 days |
| 52-week high | 55% | 16% | 1.2% in 8 weeks |
| 24-month high | 59% | 29% | 1.9% in 6 months, median below 0 |

**Chart patterns** (`lab/shapes.py`, page "Chart patterns"). Swing points are the extreme of 5 candles on each side (weekly 3, monthly 2), so a pattern is known that many candles after its last corner.
Trend line: falling or flat over at least 3 swing highs, no close above it before; breakdowns are the same upside down. Double bottom, head and shoulders: after a fall or rise, at least 4 normal candle
ranges high, lows within 15% (shoulders 25%) of the height. Cup: 12 to 50% deep, at least 35 days, 8 weeks or 6 months long, 40% of closes in its lowest third, after a rise of 20%; the handle keeps half.
Test on 237 stocks, 2015 to 2026, rules fixed beforehand (the cup's roundness is measured on closes since a first version found almost none): in at the next open after the break, out after 20 days, 8 weeks
or 6 months, before costs, against the average of the same stocks. Standard error in brackets, counted by month. For a pattern that points down, a minus is what it promises.

| Pattern | Daily | Weekly | Monthly |
|---|---|---|---|
| Trend line breakout | -0.46% (0.13), 10,721 | -0.75% (0.36), 3,435 | +1.20% (2.21), 694 |
| Trend line breakdown | -0.24% (0.11), 12,901 | -0.59% (0.44), 4,375 | -4.86% (1.39), 813 |
| Cup and handle | -0.69% (0.66), 275 | +1.31% (1.30), 108 | too few |
| Head and shoulders | -0.09% (0.42), 921 | -0.50% (0.93), 219 | too few |
| Inverse head and shoulders | -0.15% (0.46), 893 | +0.30% (1.15), 242 | too few |
| Double top | -0.94% (0.58), 379 | too few | too few |
| Double bottom | -1.25% (0.64), 501 | -3.68% (1.54), 80 | too few |

No pattern that points up beat the average stock reliably. The monthly breakdown was behind in both halves (-5.7% to 2020, -3.4% since), a reason to be careful with such a stock, not a tested short sale.
Neighbouring 6-month spans overlap, so its true error is larger than the one shown.

**Swing rules.** The 23 rules of the strategy screener and 5 new ones (internal bar strength, Double 7, weekly breakout, monthly breakout, quiet
pullback), a trade against the market before costs. Ahead in both halves: monthly breakout +1.06%, VCP +0.64% (17 of 19 years), weekly breakout +0.48%,
quiet pullback +0.47%, 3 down days +0.28%. The dip buyers (RSI 2, Double 7, bar strength) lost money after costs. As ten positions with the market filter:
VCP 15.4% a year with a worst fall of 39%, quiet pullback 13.2%, monthly breakout 12.0%, the market 9.6% with 75%. Since 2017 none of these beat
the market's 14.7% a year (VCP made 11.2%); the momentum list below did.

**Setups of the Market Strength PDFs** (`lab/swing.py`), same 20-year test, each with its better exit of 3R or 40 days and the close under an average. VCP, pocket
pivot and a pullback to the 20 EMA were in the screener already.

| Setup | Trades | Won | Net a trade | Above the market | 2007 to 2016 | 2017 to 2026 |
|---|---|---|---|---|---|---|
| VCP tightening break | 12,309 | 49% | +2.46% | +0.64% | +0.73% | +0.58% |
| IPO base | 197 | 58% | +7.94% | +6.21% | +5.97% | +6.31% |
| Flat base breakout | 4,641 | 45% | +1.49% | +0.25% | +0.24% | +0.25% |
| Pullback to 21 EMA after a run | 14,230 | 37% | +1.15% | +0.17% | +0.39% | 0.00% |
| 21/50 EMA cross, then base | 6,845 | 40% | +1.33% | -0.04% | -0.16% | +0.04% |
| 10 EMA box breakout, out at a close under the 10 EMA | 14,442 | 32% | -0.14% | -0.64% | -0.93% | -0.44% |

The 10 EMA box gives the entry and exit days of all seven trades named in its PDF, so the rule is read right; the PDF shows chosen examples. IPO base has few trades, any new
listing was 2.1% ahead over 35 days, and listings that failed are missing, so its figure is flattered most. In the screener's own five years it has 40 trades and was behind
the market since July 2024. A listing counts as new when its candles start 60 days or more after NIFTY's; a demerged company looks the same.

**EMA 40/75 cross on 15-minute candles** (`services/desk/cross15.py`), about 230 F&O stocks, 2022 to 2026, in at the next open, stop beyond the last 20 candles, 0.12% cost as
futures (delivery costs 0.34%). "Above the market" is against all of them in equal parts over the same time, before costs.

| Side and exit | Trades | Won | Net as futures | Above the market |
|---|---|---|---|---|
| Buy, 2R | 32,938 | 40% | +0.18% | 0.00% |
| Buy, 3R | 32,935 | 32% | +0.28% | -0.02% |
| Buy, cross back | 33,228 | 31% | +0.30% | +0.04% |
| Sell, 2R | 33,013 | 36% | -0.06% | +0.16% |
| Sell, cross back | 33,251 | 29% | -0.23% | +0.05% |

Buys earn what the market earned; in 2026 they lost. On 54 forex pairs (15 minutes, February to December 2026, with the daily trend, spread paid) it lost 0.09R a trade over 775 trades.

On gold (XAUUSD, 15 minutes, 7 August 2025 to 31 December 2026, 366 trades both ways, always in at the next open, recorded spread paid, no overnight fee; stops walked through 5-minute candles), dollars an ounce:

| Exit | Net | Profit factor | First half | Second half | Better than the same trades shifted in time |
|---|---|---|---|---|---|
| Opposite cross only | +1,875 | 1.28 | +1,678 | +197 | 93% |
| Stop beyond 20 candles | +1,207 | 1.19 | +1,242 | -34 | 75% |
| Trailing 2 ATR | -531 | 0.80 | -578 | +47 | 8% |
| Trailing 3 ATR | -416 | 0.88 | -335 | -81 | 17% |
| Trailing 6 ATR | +1,164 | 1.21 | +1,280 | -117 | 80% |

Five trades made 93% of the first row's profit, and the first quarter of 2026 more than all of it. A close trailing stop cuts the few long moves that pay for the rest.

**Monthly momentum** (`momentum()` in `lab/swing_live.py`): the 20 biggest rises over 12 months without the newest, ranked at the last close of the month,
changed at the next close, cash while the market is under its 200-day average. 19.3% a year, worst fall 47%, 8 of 19 years down; 13.9% against 4.0% up to 2016,
24.4% against 14.7% after. The test used the 500 stocks' own average as the filter; the page uses NIFTY and today's Nifty 500 and F&O stocks.

**Candle patterns** (`patterns()`): bought at the next open for 10 days. After bullish ones stocks did 0.3 to 0.9% worse than the market, after bearish ones 0.1 to 0.4%
worse too. So they are shown on the chart and used in no signal.

The scanner (page "Chart patterns", "Candlesticks") knows 30. A pattern is confirmed by a close beyond its high (bearish: low) and leaves the list after a close beyond the other end. Test on 237 stocks,
2015 to 2026, bought at the next open without waiting for the confirmation, for 10 days, 4 weeks or 3 months, before costs, against the average of the same stocks (standard error by month, number seen):

| Pattern | Daily | Weekly | Monthly |
|---|---|---|---|
| Bullish engulfing | -0.15% (0.07), 8,818 | -0.04% (0.29), 2,015 | -2.16% (1.20), 370 |
| Bearish engulfing | -0.06% (0.06), 15,706 | +0.01% (0.19), 3,911 | +0.22% (1.06), 1,005 |
| Hammer | -0.05% (0.08), 10,561 | -0.87% (0.28), 2,482 | -1.75% (1.37), 419 |
| Shooting star | -0.07% (0.07), 15,736 | +0.07% (0.23), 4,034 | +0.33% (1.04), 1,116 |
| Morning star | -0.10% (0.09), 7,399 | -0.26% (0.38), 1,632 | -1.35% (1.34), 410 |
| Evening star | +0.05% (0.09), 6,149 | +0.27% (0.29), 1,756 | +0.42% (1.37), 444 |
| Piercing line | -0.05% (0.13), 3,382 | -0.30% (0.49), 779 | -4.16% (4.00), 148 |
| Dark cloud cover | -0.07% (0.10), 6,499 | +0.14% (0.31), 1,891 | +0.58% (1.22), 512 |
| Three white soldiers | -0.54% (0.37), 511 | +0.15% (1.17), 164 | +4.48% (4.67), 56 |
| Three black crows | +0.13% (0.28), 1,244 | +1.36% (0.86), 181 | too few |
| Rising three methods | +0.42% (0.54), 226 | -1.30% (1.06), 74 | too few |
| Falling three methods | +0.45% (0.53), 244 | +1.35% (1.55), 58 | too few |
| Three inside up | -0.31% (0.20), 1,445 | -1.26% (0.81), 206 | too few |
| Three inside down | +0.02% (0.33), 659 | -0.49% (0.91), 99 | too few |
| Three outside up | -0.16% (0.13), 3,704 | +0.76% (0.59), 1,031 | -0.71% (1.63), 216 |
| Three outside down | +0.03% (0.09), 7,474 | -0.05% (0.31), 1,791 | +1.09% (1.40), 517 |
| Bullish kicker | -0.33% (0.57), 147 | too few | too few |
| Bearish kicker | -1.33% (0.95), 135 | too few | too few |
| Tweezer bottom | -0.03% (0.06), 15,284 | -0.14% (0.20), 4,067 | -2.73% (0.83), 1,013 |
| Tweezer top | -0.07% (0.06), 15,835 | -0.16% (0.23), 3,799 | -0.34% (0.76), 890 |
| Bullish harami | +0.01% (0.08), 10,187 | -0.50% (0.28), 2,004 | -2.78% (1.20), 375 |
| Bearish harami | -0.05% (0.10), 5,914 | +0.63% (0.31), 1,508 | +2.48% (1.58), 391 |
| Dragonfly doji | +0.13% (0.53), 507 | -0.74% (0.71), 201 | too few |
| Gravestone doji | +0.01% (0.41), 738 | +0.20% (0.75), 276 | +7.43% (4.25), 66 |
| Inverted hammer | +0.04% (0.16), 2,906 | -0.74% (0.44), 676 | -1.86% (2.25), 126 |
| Hanging man | +0.11% (0.16), 2,485 | -0.35% (0.36), 889 | -0.38% (1.71), 274 |
| Doji after a fall | -0.02% (0.06), 23,508 | +0.17% (0.23), 4,422 | -0.62% (1.04), 745 |
| Doji after a rise | +0.07% (0.05), 27,019 | +0.38% (0.16), 6,406 | +0.39% (0.68), 1,614 |
| Bullish marubozu | -0.02% (0.20), 2,343 | +2.81% (1.60), 792 | +5.14% (2.95), 299 |
| Bearish marubozu | -0.34% (0.19), 2,533 | +0.38% (0.54), 554 | -0.97% (2.77), 66 |

None beat the average stock clearly on daily candles. Among 90 results a few stand out by chance alone, so the single good or bad ones prove nothing.

**Support and resistance** (`levels()`): prices where swings of 5 candles on each side turned at least twice in a year of daily candles, within 0.75 of a normal day's
range, and the year's high and low. Not tested as entries.

### Options

| Score | Range | Formula | File |
| --- | --- | --- | --- |
| Optimizer rank | about 0 to 1 | Your balance between return on funds and chance of profit; +0.1 for a neutral fit to a Neutral view | `src/lib/optimizer/score.ts` |
| Trade ideas | about 0 to 1 | 55% optimizer rank, 40% fit to the market state, 5% time decay | `src/lib/ideas/rank.ts` |
| IV level | 0 to 100 | Average of IV rank and IV percentile; above 50 high, under 20 low | `src/lib/ideas/regime.ts` |
| Liquidity | 1 to 5 | 55% bid-ask spread, 45% volume rank in the chain; 0 without any activity | `src/components/option-chain/chainModel.ts` |
| Support and resistance strength | 0 to 100 | Open interest plus half of today's new open interest, as a share of the strongest strike | `src/lib/oiUtils.ts` |
| Unusual activity | 10 upwards | 10 per flag, plus up to 10 each for volume ÷ open interest, volume ÷ usual, and premium | `src/lib/flow/unusual.ts` |

Optimizer and Trade ideas rank a list against itself. A score of 0.7 on one day and 0.6 on another cannot be compared.

### Dashboard

**Breadth score**, 0 to 100, `src/components/dashboard/dashboardModel.ts`. Starts at 50. Rising against falling NSE
stocks up to ±25, the same for F&O stocks up to ±15, VIX from +10 (under 12) to −15 (over 25). The weights are a rule of
thumb and were not tested.

### Paper trades in options of the NK F&O Screener

`server/engine/optionTrades.mjs`. Every new signal of the background scan, at most 20 minutes old, buys one lot on paper:

- **Option:** a call for R1 to R3, a put for Fire and Forget. Nearest expiry with more than four sessions left; of the three strikes nearest to the price the first that
  traded today with a bid and ask within 2%. None for a stock in the F&O ban.
- **Price:** in at the ask, out at the bid, net of charges. One lot, by NSE's lot-size file.
- **Out:** whichever is first of: the middle of bid and ask is 5% under the price paid, or, once 5% under its best price is at least 2% over the price paid
  (the option was up about 7.4%), 5% under that best price, so a trailing stop sells at a loss only when the price jumps past it (until 1 January 2027 it trailed from the first gain); a
  15-minute candle of the stock closes under the low (call) or over the high (put) of the signal day's 09:15 to 09:30 candle; 15:15 when four sessions
  or fewer are left to the expiry, before brokers ask for money for the delivery of the shares. Otherwise it is carried to the next day. The end of the
  screener's signal is shown and does not close it. Trades until 30 December 2026 also ended with the signal or at 15:15.
- **Limits:** prices are read once a minute with one request for all open trades, and a night can bring a jump, so the loss can be larger than 5%. In the
  first five minutes of a day a bid and ask more than 5% apart are ignored. One lot cannot be halved, so nothing is booked early at R3.
- **What to watch (rules of thumb, not tested):** price within 2% of the stop; stock within 0.5% of its 09:30 level; three sessions or fewer until the
  sale before the expiry; time decay of 3% or more of the option's price a day; IV 10% lower than at the purchase; bid and ask more than 2% apart; the F&O ban.
- **No live price:** the signal is listed as not traded. A trade without a price until its expiry has no result and is not counted.

### NK F&O Screener, strategy screener, playbook

No score. They are rules that are met or not; judge them by their backtest.

"Why signals failed" on the NK F&O Screener compares trades under a circumstance with all others. Measured on 3 January 2022 to
24 December 2026, today's F&O stocks and 17 that left, ₹10,000 a trade, the screener's own exits, after charges, no slippage:
R1 to R3 (15-minute closes) had 5,410 trades, 34% won, average -₹7; Fire and Forget (1-hour closes) 1,623 trades, 44% won,
average -₹5. Neither made money. Other entries for R1 to R3 were no better: 5-minute closes 48% won, -₹8; 15-minute closes with the stop under the
candle before, 47% won, -₹8. Fire and Forget on 5-minute closes: 2,799 trades, 42% won, -₹6. Difference per trade against the other trades, with the 95% range from resampling whole days: no
circumstance of either scan is different from chance (R1 to R3, range over 125%: -₹3, -9 to +3; Fire and Forget, opened less than 0.4%
up: -₹11, -29 to +5), so leaving them out is not a proven improvement. The limits are
fixed in `src/lib/stockScan/signalBacktest.ts`; they were chosen with this same data, so expect less from them on new days. Stocks that left F&O earlier are missing, which flatters the past a little.

## Rules for reading any score here

1. Look at what it is compared with: fixed limits, the sector, or only the list on the page.
2. Never compare scores of two sections.
3. A blank score means data is missing. It does not mean zero.
4. A score orders a list. It does not say when to buy, where to put the stop or how much to risk.
