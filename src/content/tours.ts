/**
 * The guided tour of every page: what each section is for, how it helps, who it suits and what to read it with.
 * Loaded only when a tour starts.
 */
export interface TourStep {
  title: string;
  /** Start of the section's heading ("*" before it: any part), or a CSS selector ("[", "." or "#"). Default: the title, or the open tab. */
  at?: string;
  /** Start of the label of the tab that holds the section. */
  tab?: string;
  purpose: string;
  helps: string;
  /** Default: the page's. */
  who?: string;
  /** Route paths. Default: the page's. */
  with?: readonly string[];
}

export interface PageTour {
  who: string;
  with: readonly string[];
  steps: readonly TourStep[];
}

const HEADER = "[data-page-header]";

/** By route path. The sector map has one tour for each of its three views. */
export const TOURS: Record<string, PageTour> = {
  // ── Markets ──
  "/": {
    who: "Everyone, as the first stop of the day",
    with: ["/option-chain", "/events"],
    steps: [
      { title: "Market dashboard", at: HEADER, purpose: "One screen that answers: is the market up or down, calm or nervous, and what is due today?", helps: "Read it from top to bottom before you open any trade. It tells you which pages deserve your time today." },
      { title: "Indices", purpose: "Price, day's change and range of NIFTY, BANKNIFTY, FINNIFTY and MIDCPNIFTY. The dashed line is the previous close.", helps: "A price near the day's high with the line above the dashes shows buyers in control. Indices that disagree warn you of a mixed day." },
      { title: "Daily market brief", purpose: "The opening gap, India VIX, put-call ratio, max pain, FII position and today's events in plain sentences.", helps: "Saves you opening six pages. If two or three of the readings point the same way, the day has a clearer bias." },
      { title: "Key market metrics", purpose: "The main numbers behind the brief, each with its own source tag.", helps: "Use it to check a reading before you act on it. The tag tells you if the number is live, saved or sample." },
      { title: "Positioning", purpose: "Four gauges: where option writers are heavy (gamma levels), money into calls against puts (premium tide), how foreign funds lean (FII), and whether options are dear or cheap (IV rank).", helps: "The walls mark prices where a move often slows. A high IV rank favours selling options with a hedge, a low one favours buying.", who: "Option buyers and sellers", with: ["/gex", "/flow", "/participants", "/volatility"] },
      { title: "Expected move", purpose: "The range the option prices imply up to expiry: the inner band is 1 sigma (about 68% of outcomes), the outer one 2 sigma.", helps: "Place short strikes outside the band, and do not expect a target far beyond it. It is an estimate, not a limit.", who: "Option sellers and anyone setting targets", with: ["/volatility", "/strategy-builder"] },
      { title: "Expiries", purpose: "How many days each contract still has.", helps: "Options lose value fastest in the last days. Know the expiry before you pick a contract.", with: ["/expiry-day"] },
      { title: "Top movers", purpose: "The F&O stocks that rose and fell most today.", helps: "Shows where the action is. Look for the reason (results, news, sector) before you follow a move.", who: "Intraday and stock-option traders", with: ["/stock-scanner", "/screener"] },
      { title: "Index performance and VIX", purpose: "Indices side by side, with India VIX, the market's 30-day fear gauge.", helps: "VIX normally rises when NIFTY falls. When both rise, traders are paying for protection in a rising market: be careful.", with: ["/volatility"] },
      { title: "IV rank scanner", purpose: "Compares today's implied volatility of each symbol with its own past year.", helps: "Finds where options are dear (candidates to sell) or cheap (candidates to buy) without checking symbols one by one.", who: "Option buyers and sellers", with: ["/volatility"] },
      { title: "Sector performance", purpose: "Today's change of each NSE sector.", helps: "A stock moving with its sector is more dependable than one moving alone. Pick from the strong sectors for longs.", who: "Stock traders", with: ["/sector-rotation", "/sector-map"] },
      { title: "Most active F&O", purpose: "The stocks with the most shares traded today.", helps: "Active stocks have tighter spreads, so you lose less getting in and out.", who: "Intraday and option traders", with: ["/screener"] },
      { title: "Market breadth", purpose: "How many stocks rise against how many fall.", helps: "An index that rises while most stocks fall is carried by a few heavyweights, and such rallies fade more easily.", with: ["/smart-money"] },
    ],
  },
  "/watchlist": {
    who: "Anyone who follows the same stocks every day",
    with: ["/alerts", "/option-chain"],
    steps: [
      { title: "Watchlist", at: HEADER, purpose: "Your own list of indices and F&O stocks.", helps: "A short list you know well beats scanning the whole market. Add a symbol with the box on the right." },
      { title: "Your watchlist table", at: '[aria-label^="Watchlist “"]', purpose: "Price, change, volume, open interest and a 3-month trend line for each symbol. Click a heading to sort.", helps: "Sort by change to see what needs attention. The small trend line tells you if today's move goes with or against the last three months." },
    ],
  },
  "/events": {
    who: "Everyone who holds a position overnight",
    with: ["/volatility", "/ideas"],
    steps: [
      { title: "Events calendar", at: HEADER, purpose: "Dates that move prices: company results, RBI, Budget, inflation, the US Fed, expiries and holidays.", helps: "Options get dearer before a known event and cheaper right after it. Check the calendar before you hold anything overnight." },
      { title: "Today", purpose: "What is due today, with the time in IST.", helps: "Avoid opening a trade minutes before a big release unless the event is your reason for the trade." },
      { title: "This week", purpose: "How many events are still ahead this week.", helps: "Helps you choose between a weekly contract that contains the event and one that ends before it." },
      { title: "Next high-impact event", purpose: "A countdown to the next event that usually moves the index.", helps: "Reduce size or add a hedge before it if you do not want that risk." },
      { title: "Event filters", at: '[aria-label="Filter events"]', purpose: "Show only the kinds of event you care about.", helps: "Stock-option traders can keep results only; index traders can keep the macro dates." },
      { title: "Month calendar", at: '[role="region"]:not(#results-moves)', purpose: "Every event of the month on its day. Dates marked \u201cVerify date\u201d are not confirmed yet.", helps: "Shows quiet and crowded weeks at a glance, so you can plan trades around them." },
      { title: "Results: implied vs realised move", at: "#results-moves", purpose: "The move the options priced in before past results, next to the move that really came.", helps: "If the priced move was usually larger, buyers overpaid. If it was smaller, sellers were hurt. It shows which side had the odds, not what comes next.", who: "Traders of results-day options" },
    ],
  },
  "/stock-scanner": {
    who: "Swing and positional traders looking for candidates",
    with: ["/sector-rotation", "/option-chain"],
    steps: [
      { title: "Stock scanner", at: HEADER, purpose: "Searches all F&O stocks for daily price and volume patterns.", helps: "Turns about 200 charts into a short list that you can study properly." },
      { title: "Scanners", at: '[aria-label="Scanners"]', purpose: "Ready-made searches, for example volume surge, gap up or range expansion. The number is how many stocks match.", helps: "Start with one pattern you understand. A scan finds candidates, it does not say buy." },
      { title: "Results", tab: "Results", purpose: "The stocks that match, with price, volume and the reason.", helps: "Open the chart of each and check trend and sector before you go to its option chain." },
      { title: "Backtest", tab: "Backtest", purpose: "What happened after the same signal on past days.", helps: "Tells you whether the pattern has paid at all, and for how many days. Few past signals mean weak evidence.", with: ["/backtest"] },
    ],
  },
  "/nk-fno-screener": {
    who: "Intraday stock-option traders",
    with: ["/smart-money", "/paper-trading"],
    steps: [
      { title: "NK F&O Screener", at: HEADER, purpose: "Two fixed intraday setups. R1 to R3 breakout looks for strength, Fire and Forget for strong opens that fail and turn down.", helps: "Fixed rules keep emotion out. Choose the setup with the switch on the right." },
      { title: "Day's summary", at: "[data-page-header] ~ dl", purpose: "How many signals came, how many won after charges and the net result with \u20b910,000 in each.", helps: "Look at several past days, not only at today. One good day proves nothing." },
      { title: "Backtest these signals", purpose: "Choose Backtest above for past days, or Saved days for signals recorded live: what the signals earned with your own amount, stop, target and exit time.", helps: "Look at the two halves of the period. A plan that earned only in one of them is not reliable." },
      { title: "Scan using AI", purpose: "Type what you want in plain words and the AI sorts the stocks this scan found.", helps: "Useful for combining chart and company facts. It reads the same data you see and can be wrong, so check its reasons.", with: ["/strategy-screener"] },
      { title: "Smart money", purpose: "The smart-money picture for only the stocks in this scan: how far each moved since the open.", helps: "Shows which signals have real strength behind them and which are already stretched.", with: ["/smart-money"] },
      { title: "Scan results", at: '[aria-label="Scan results"]', purpose: "Each stock with its state and signal time. The coloured line shows the price between the stop, the entry and the levels, with the change since the signal.", helps: "\u201cOn the watchlist\u201d is not a signal yet. Click a stock to see its levels on the chart." },
      { title: "Background alerts", purpose: "The local proxy scans after every 5-minute candle and can notify you.", helps: "You do not have to watch the screen. Works while the app's proxy is running.", with: ["/alerts"] },
    ],
  },
  "/sector-rotation": {
    who: "Swing and positional stock traders",
    with: ["/sector-map", "/stock-scanner"],
    steps: [
      { title: "Sector rotation", at: HEADER, purpose: "Shows which sectors money moves into and out of, measured against NIFTY.", helps: "Choosing the right sector first makes choosing the stock easier. Switch between daily and weekly on the right." },
      { title: "Rotation graph", at: "#rot-graph", purpose: "Right means stronger than NIFTY, up means that strength is growing. Sectors usually travel clockwise: Improving, Leading, Weakening, Lagging. The arrow shows where a sector is heading, the tail where it came from, and Play goes through the last ten days.", helps: "Look for sectors moving from Improving to Leading for longs, and be careful with those turning into Weakening. Leading does not mean the price rises: the sector can simply fall less than NIFTY." },
      { title: "Sectors", at: "#rot-table", purpose: "The same reading in numbers: rank, score, return against NIFTY over 1 week to 6 months, and breadth.", helps: "Breadth is the share of the sector's stocks that take part. High rank with high breadth is healthier than one big stock pulling the rest." },
      { title: "Top stock in each sector", at: "#rot-leaders", purpose: "The strongest stock of every sector.", helps: "A quick list of leaders to study. Leaders of leading sectors are the usual first choice.", with: ["/stock-scanner"] },
    ],
  },

  // ── Swing trading ──
  "/smart-money": {
    who: "Intraday and swing traders who read price structure",
    with: ["/sector-map", "/nk-fno-screener"],
    steps: [
      { title: "Smart money", at: HEADER, purpose: "Every F&O stock's move since the open, strongest to weakest, with the price levels where large orders may sit.", helps: "Shows at once whether buying is broad or in a few names, and which stocks lead. \u201cSmart money\u201d is a way of reading charts, not proof of who traded." },
      { title: "Index cards", at: ".ml .cards", purpose: "NIFTY, BANKNIFTY and SENSEX with their structure. BOS (break of structure): the trend continued. CHoCH (change of character): the first sign that it may turn; with a +, the old trend had already failed to go further.", helps: "Trade stocks in the direction of the index when you can. The arrow gives the direction of the last break." },
      { title: "Ranked board", at: ".ml .stage", purpose: "Bullish stocks on one side, bearish on the other, the strongest in front. The chips group them by sector. More lights and thicker threads mean more volume; the strip below is the money traded in each 5 minutes.", helps: "Point at a sector to follow only its stocks. Click a stock for its chart with the order block (the last candle before a strong move), the fair value gap (prices skipped in a fast move) and highs or lows that were swept: run, then closed back." },
      { title: "All stocks", purpose: "The same stocks as a table. Displacement is the move since the open divided by a normal day's range.", helps: "Displacement above 1 means the stock already made a full day's move, so a late entry has less room left. Use the filter to find one stock." },
    ],
  },
  "/sector-map": {
    who: "Swing traders and investors who choose the sector first",
    with: ["/sector-rotation", "/smart-money"],
    steps: [
      { title: "Sector map", at: HEADER, purpose: "20 NSE sectors against NIFTY for today, the week, 1 month or 3 months.", helps: "Compare the periods: a sector that is strong in all of them has a trend, one strong only today may be a one-day story." },
      { title: "Sector horizon", purpose: "Each bubble is a sector: higher is stronger, bigger is a bigger sector. Above the blue line it beats NIFTY.", helps: "Shows in one look where strength and weakness are. Click a bubble to open the stocks inside it." },
      { title: "NIFTY 50 and the latest catalysts", purpose: "NIFTY's chart with markers for news (N), results (R) and policy (P).", helps: "Links a jump in price to its reason, so you can judge whether the reason still holds.", with: ["/events"] },
      { title: "Themes beating NIFTY", purpose: "Smaller industry groups that beat the index, with the number of stocks that did.", helps: "Finds strength that the big sectors hide. \u201c9 of 12\u201d is broad, \u201c3 of 5\u201d rests on few stocks." },
      { title: "Climbing the ranks", purpose: "Sectors that gained places since the open, and below it those that slipped.", helps: "An early hint of money moving during the day." },
      { title: "All 20 sectors", purpose: "The full ranking. The dashed line is NIFTY.", helps: "Sectors above the line are where longs have the wind behind them." },
      { title: "News and policy", purpose: "Headlines of the last 30 days with the sector's move since then.", helps: "Shows whether the market cared about the news. Good news with no rise is a warning." },
    ],
  },
  "/sector-map?name": {
    who: "Swing traders choosing a stock within a sector",
    with: ["/sector-rotation", "/strategy-screener"],
    steps: [
      { title: "Inside the sector", at: "Inside ", purpose: "The sector in the middle, its industry groups around it and their stocks at the ends. A bigger dot moved more today; a dashed ring is below its 50-day average.", helps: "Shows whether the whole sector moves or one group pulls it. Click a stock for its own view." },
      { title: "News and results", purpose: "Recent headlines and results of this sector.", helps: "Check for a reason behind the move before you trade it.", with: ["/events"] },
      { title: "Government and policy", purpose: "Policy news that touches the sector.", helps: "Policy can move all stocks of a sector together, which spreading over several of them does not protect you from." },
      { title: "Index against its stocks", purpose: "The sector index next to the move of its middle stock.", helps: "If the index is far above the middle stock, a few large companies do the work." },
      { title: "Rank among 20 sectors", purpose: "The sector's place by 1-month move over the last 10 weeks.", helps: "A steady climb is worth more than one good day." },
      { title: "Inside the sector: health", at: "Inside the sector", purpose: "How many stocks are above their 50-day average, rose this week, sit near a 52-week high or trade on heavy volume.", helps: "More than half above the average is a healthy sector. Few of them means the rise is narrow." },
      { title: "Valuation", purpose: "Price divided by earnings (P/E) of the sector and of NIFTY.", helps: "A high P/E means much good news is already in the price. Useful for investors, less so for a trade of a few days.", who: "Investors and longer swing traders" },
      { title: "Moved most this week", purpose: "The week's strongest stocks of the sector.", helps: "Leaders to study. Check that they are not already far from a sensible stop." },
      { title: "Sector against NIFTY", at: "*against NIFTY 50", purpose: "The sector and NIFTY from the same start, with headlines marked.", helps: "When the sector's line pulls away upward, it is gaining strength against the market." },
      { title: "Every stock of the sector", at: "Every stock of", purpose: "All stocks in a sortable table. The picture above shows at most 14 for each group.", helps: "Sort by the week or the month to find steady strength." },
    ],
  },
  "/sector-map?symbol": {
    who: "Swing traders checking one stock before a trade",
    with: ["/strategy-screener", "/option-chain"],
    steps: [
      { title: "The stock up close", at: "*up close", purpose: "The stock in the middle: the ring shows how near it is to its 52-week high, with its peers around it.", helps: "Strong stocks tend to trade near their highs. Compare it with its peers before you settle on this one." },
      { title: "News and policy", at: "News and policy naming", purpose: "Headlines that name this company.", helps: "Look for results or orders ahead that could upset a trade.", with: ["/events"] },
      { title: "Last 3 months", purpose: "The stock, its sector and NIFTY, all starting at 100.", helps: "The highest line is the strongest. A stock below its own sector is rarely the best choice." },
      { title: "Where the price sits", purpose: "The price between its 52-week low and high, with the moving averages.", helps: "Above its averages the trend is up. Far above them, a pullback is more likely." },
      { title: "Against its sector", purpose: "The stock's return less its sector's over several periods.", helps: "Tells you whether the company or only its sector is strong." },
      { title: "Delivery", purpose: "The share of traded stock that buyers took home instead of selling the same day.", helps: "A rise with high delivery suggests holders, a rise with low delivery suggests day traders." },
      { title: "Shares traded", purpose: "Today's volume against its 60-day normal.", helps: "A breakout on 1.5 times normal volume or more is more believable than one on thin volume." },
      { title: "Peers", purpose: "Companies in the same business, best first.", helps: "If all peers move, the reason is the industry. If only this one does, look for company news." },
    ],
  },
  "/news-scanner": {
    who: "Traders who want the news that matters without reading all of it",
    with: ["/events", "/sector-map"],
    steps: [
      { title: "AI news scanner", at: HEADER, purpose: "The headlines of one stock that could move its price, and the likely direction.", helps: "Choose a stock and press \u201cScan news\u201d before you buy, or when a share you own moves and you want the reason." },
      { title: "Effect on the price", at: '[aria-label="Effect on the price"]', purpose: "Shows only good, bad or unclear news.", helps: "Good news on a share that did not rise is a warning: the price at the top shows it." },
    ],
  },
  "/sector-performance": {
    who: "Swing and position traders who start from the sector",
    with: ["/sector-map", "/sector-rotation"],
    steps: [
      { title: "Sector performance", at: HEADER, purpose: "Every sector and industry over nine periods, from one day to five years.", helps: "Read across a row: green in every column is a lasting trend, green only on the left is a fresh move." },
      { title: "Own returns", tab: "Own returns", purpose: "What each sector gained or lost by itself. From one year on, the figure is per year.", helps: "Open a row to see which companies carried it." },
      { title: "Against NIFTY", tab: "Against NIFTY", purpose: "The same figures minus NIFTY's, in percentage points, and in how many periods the sector was ahead.", helps: "A sector can rise and still be a worse choice than the index. This tab shows it." },
    ],
  },
  "/strategy-screener": {
    who: "Swing traders who hold for days or weeks",
    with: ["/swing-lab", "/sector-map"],
    steps: [
      { title: "Strategy screener", at: HEADER, purpose: "Checks Nifty 500 and F&O stocks for 28 swing strategies, and lists those that fired in the last 5 sessions with the stop still intact.", helps: "You get the entry, the stop and how the same setup did on the same stock before, in one place." },
      { title: "15 minutes", tab: "15 minutes", purpose: "F&O stocks whose 40 EMA just crossed the 75 on 15-minute candles, up or down.", helps: "Live in market hours. The test found no edge, so use it to find ideas, not as a reason by itself." },
      { title: "Scan using AI", tab: "Daily setups", at: '[data-tour="ai-scan"]', purpose: "Describe the stock you want in plain words; the AI searches all checked stocks.", helps: "Good for mixing chart and company conditions, for example \u201cbreakout with low debt\u201d. Read its reasons, it can be wrong." },
      { title: "Strategies", tab: "Daily setups", at: '[data-tour="filters"]', purpose: "Opens a list of every strategy with its record and the number of stocks where it fired. Pick one or several.", helps: "Start with \u201cOnly strategies with an edge\u201d: those that beat simply owning every stock in the 5-year test. Most did not." },
      { title: "List or risk map", tab: "Daily setups", at: '[aria-label="Show the setups as"]', purpose: "The same setups as a list or as a map. On the map each dot is a setup. Left means a closer stop, up means a better average result in the past, bigger means more past trades.", helps: "The top left corner is best: small risk, good record. Distrust small dots, few trades prove little." },
      { title: "Stocks with a setup", tab: "Daily setups", at: '[aria-label="Stocks with a setup"]', purpose: "The list with entry, stop, risk, past record and company figures.", helps: "Compare risk and record first, then debt, profit growth and P/E. Click a stock for its chart." },
    ],
  },
  "/chart-patterns": {
    who: "Swing traders who read chart shapes and want a list to check",
    with: ["/swing-lab", "/strategy-screener"],
    steps: [
      { title: "Chart patterns", at: HEADER, purpose: "Trend line breaks, four classic patterns and 30 candlestick patterns on about 500 stocks, worked out once every trading evening.", helps: "Saves you looking through 500 charts. Every pattern is found by the same fixed rule, not by eye." },
      { title: "Patterns", purpose: "Which patterns to list, with how many stocks show each and what stocks did after it. The buttons above choose the kind, bullish or bearish, the candles and how far the pattern has come.", helps: "\u201cThrough, not closed yet\u201d means the week or month is not over yet, so the break can still fail." },
      { title: "The list", at: '[aria-label="Stocks with a chart pattern"]', purpose: "The signal price is the close that broke the line, with the days and the move since. The line shows the price between the stop and the pattern's height as a target. Click a stock for its chart.", helps: "Compare the distance to the stop with the distance to the target before anything else." },
      { title: "How they are found, and what they earned", purpose: "Each rule in plain words, with its result since 2015.", helps: "Most of these patterns earned no more than the average stock. Use them to find charts, not as a buy signal." },
    ],
  },
  "/swing-lab": {
    who: "Swing traders who want tested rules, not tips",
    with: ["/strategy-screener", "/paper-trading"],
    steps: [
      { title: "Swing lab", at: HEADER, purpose: "One swing system tested on 5 years of NSE stocks after costs, and the stocks it watches today.", helps: "Shows what a rule really earned, its bad stretches included, before you risk money on it." },
      { title: "The system's record", tab: "The system's record", purpose: "Yearly results and growth of 100 for the system, for owning all stocks and for NIFTY. The flat stretches are cash.", helps: "Compare the worst fall as well as the growth: could you have sat through it? Past results do not promise future ones.", who: "Anyone thinking of following the system" },
      { title: "Market filter", at: "[data-tour='market-filter']", purpose: "New buys are allowed only while NIFTY closes above its 200-day average.", helps: "Keeps you out of most long falls. When it is off, the system buys nothing." },
      { title: "The rules", tab: "The system's record", at: "The rules", purpose: "Exactly which stocks, which setup, which trigger and which exits the system uses.", helps: "You can check every signal by hand. If you change a rule, the record above no longer applies." },
      { title: "Stocks in radar", tab: "Stocks in radar", purpose: "Stocks that are ready but not triggered, and open trades, compared with live prices every minute in market hours.", helps: "\u201cAbove trigger\u201d is not a buy yet: the rule needs a close above it on 1.3 times normal volume. The bar shows how far the trigger is." },
      { title: "Triggered and open trades", tab: "Stocks in radar", at: '[aria-label="Radar list"]', purpose: "Switch to setups that fired, trades the system still holds with the price between stop and target, and trades that just ended.", helps: "Shows how the system manages a trade. Entering days later changes the risk, so use the stop distance shown." },
      { title: "Breakouts", tab: "Breakouts", purpose: "Stocks just under a high that has stood for a while, on daily, weekly or monthly candles.", helps: "Weekly and monthly highs told more than daily ones in the test. Wait for the close above the high." },
      { title: "Monthly momentum", tab: "Monthly momentum", purpose: "The 20 strongest stocks of the last 12 months, chosen again once a month.", helps: "The best rule in the 19-year test, with a worst fall of 47%. Only for those who can sit through that." },
      { title: "What kind of stocks it works in", tab: "What it works in", purpose: "The average result by sector, company size, liquidity, base width and strength.", helps: "Shows where the edge came from, so you can choose between two signals." },
      { title: "Swing leaderboard", tab: "Leaderboard", purpose: "The strategies that beat the average stock in the test.", helps: "Most popular strategies are missing from the list. That is the lesson: test before you trust.", with: ["/strategy-screener", "/backtest"] },
    ],
  },
  "/swing-lab/index-journal": {
    who: "Index day traders who want an honest record",
    with: ["/swing-lab", "/journal"],
    steps: [
      { title: "Index trade journal", at: HEADER, purpose: "Trades of an intraday opening-range system on the indices, written down as they happen and never traded with money.", helps: "A live record cannot be polished afterwards. Over 3 years the system was about break-even." },
      { title: "Totals", at: "[data-page-header] ~ dl", purpose: "Number of trades, share won, total and average in R. 1R is the amount risked on a trade.", helps: "R lets you compare trades of any size. A system can win under half its trades and still earn if its winners are larger." },
      { title: "Trades", at: '[aria-label="Index paper trades"]', purpose: "Each trade with entry, stop, target, exit and result.", helps: "Read the losing runs: they show how much patience the method needs." },
    ],
  },

  // ── Forex ──
  "/forex": {
    who: "Currency and gold traders using MetaTrader 5",
    with: ["/forex-screener", "/events"],
    steps: [
      { title: "Forex pairs", at: HEADER, purpose: "Which currencies are strong, which are weak, and 57 pairs with trend, range and spread.", helps: "The usual idea is to pair a strong currency with a weak one, so that both sides work for you." },
      { title: "Registered pairs", at: "[data-page-header] ~ section", purpose: "The pairs in four groups: major, cross, exotic and metal. Prices fill in after the first copy from your MetaTrader 5.", helps: "Majors have the smallest spreads. Exotics cost more to trade and jump more. Check which currency pairs your broker may legally offer in India." },
    ],
  },
  "/forex-screener": {
    who: "Forex traders who work with fixed rules",
    with: ["/forex", "/forex-calendar", "/backtest"],
    steps: [
      { title: "Forex strategy screener", at: HEADER, purpose: "The state of the currency market first, then the strategies on every pair, traded only in the direction of the daily trend.", helps: "The switch sets the candle length: shorter gives more signals and more noise." },
      { title: "Currency strength meter", purpose: "How strong each of the eight main currencies was in the last 24 hours, from 0 to 10.", helps: "Look for a strong currency against a weak one. Around 5 there is no clear direction." },
      { title: "Top gainers and losers", purpose: "The pairs that moved most, with pips, RSI, volatility and how unusual the move is.", helps: "A move of more than twice the usual size is rare. It may run on, but it is late for a first entry." },
      { title: "Currency heatmap", purpose: "Each currency over six periods, and every currency against every other.", helps: "A currency that is green in all columns is in a real trend, not only in a short move." },
      { title: "ICT/SMC buy setups", purpose: "Pairs whose last closed 1-hour candle gave a smart-money buy setup, with entry, stop and target.", helps: "The same list is sent to Telegram, if you switched that on in Alerts." },
    ],
  },
  "/forex-smart-money": {
    who: "Forex traders who read price structure",
    with: ["/forex-screener", "/forex-playbook"],
    steps: [
      { title: "Forex smart money", at: HEADER, purpose: "Every pair's move since the forex day began at 17:00 New York, strongest to weakest.", helps: "Shows in one look which currencies lead the day." },
      { title: "The stage", at: ".ml .stage", purpose: "The chips are the eight main currencies. Lights and thread width show tick volume: more means busier than usual at this hour.", helps: "Point at a currency to follow only its pairs. A move on low volume fades more easily." },
      { title: "All pairs", purpose: "The same pairs as a table with volume, spread, RSI, volatility, structure and order block.", helps: "Check the spread first: on exotic pairs it can eat a small move." },
    ],
  },
  "/forex-playbook": {
    who: "Forex traders who use ICT and smart-money patterns",
    with: ["/forex-backtest", "/forex-calendar", "/alerts"],
    steps: [
      { title: "Forex playbook", at: HEADER, purpose: "Ten named setups, checked on 30 pairs after each closed 5-minute candle.", helps: "It does the watching. You decide whether to take the trade." },
      { title: "Trade suggestions", purpose: "Setups that are complete: the order, the stop, where to close half and the rest, and the lots for a $100 risk.", helps: "A limit order has an end time. After that the idea is dead, so cancel it." },
      { title: "How the setups did", purpose: "Each setup's past trades on the same pairs, with the spread paid.", helps: "Read the verdict before you trade one. Fewer than 20 trades prove nothing." },
    ],
  },
  "/forex-ict": {
    who: "Forex traders who read the larger timeframe and enter on a smaller one",
    with: ["/forex-playbook", "/forex-calendar"],
    steps: [
      { title: "Forex ICT tracker", at: HEADER, purpose: "Order blocks, fair value gaps, structure and liquidity of the 1-hour, 4-hour or daily chart on 30 pairs. The switch on the right picks that timeframe.", helps: "Start with 4H for fewer, wider levels, or 1H for more signals." },
      { title: "The chart", at: "[data-ict-chart]", purpose: "Change the candles from 1 minute to a day: the levels stay at the same prices and times.", helps: "Go down to 5 or 15 minutes to watch how price behaves inside a level." },
      { title: "Pairs", purpose: "The trend, the nearest level and the state of every pair: watching, touched, new signal or running.", helps: "Your favourites (star) stand first and are scanned first, then pairs with something going on. Click one to see it on the chart." },
      { title: "Signals", purpose: "New, running and past signals with entry, stop, both exits, strength and lots.", helps: "They are worked out again from closed candles only, so an old signal never changes afterwards." },
      { title: "How these signals did", purpose: "The same rules on the saved candles, with the spread paid.", helps: "Read the verdict before you follow a signal." },
    ],
  },
  "/forex-backtest": {
    who: "Forex traders who want to test a rule before risking money",
    with: ["/forex-screener", "/strategies"],
    steps: [
      { title: "Forex backtester", at: HEADER, purpose: "Tests every strategy on one pair over two years of MetaTrader 5 candles, or one strategy in detail, and shows what it would have earned.", helps: "A strategy that lost in the past needs a good reason before you trade it." },
      { title: "Settings", at: '[aria-label="Backtest settings"]', purpose: "Pair, timeframe, the most a trade may lose (0 keeps the strategy's own stop), trailing stop, lots and spread.", helps: "Raise the spread by a pip and run again. If the profit is gone, the strategy is too tight for real trading." },
    ],
  },
  "/forex-calendar": {
    who: "Anyone with an open forex trade",
    with: ["/forex", "/forex-screener"],
    steps: [
      { title: "Forex calendar", at: HEADER, purpose: "The week's major and medium events in Indian time.", helps: "Check it before you open a trade: around a major event spreads widen and stops can slip." },
    ],
  },

  // ── Chain & OI ──
  "/option-chain": {
    who: "Every option trader",
    with: ["/oi-analysis", "/strategy-builder"],
    steps: [
      { title: "Option chain", at: '[aria-label="Chain view"]', purpose: "All strikes of one expiry: calls on the left, puts on the right. Choose symbol, expiry and view at the top.", helps: "This is where you see which contracts are traded, what they cost and where others hold positions." },
      { title: "Strike range", at: '[aria-label="Strike range around ATM"]', purpose: "How many strikes to show around the current price (ATM, at the money).", helps: "\u00b110 is enough for most trades. Widen it to see far hedges." },
      { title: "Chain summary", at: '[aria-label="Chain summary"]', purpose: "Spot, ATM volatility, put-call ratio, max pain, straddle price and expected move for this expiry.", helps: "The straddle price tells you the move the market already expects. Buyers need more than that to profit.", with: ["/max-pain-pcr", "/volatility"] },
      { title: "Volume spikes", at: '[aria-label="Strikes with volume spikes"]', purpose: "Strikes where volume jumped.", helps: "Shows where fresh interest is right now. Volume alone does not tell you whether they bought or sold." },
      { title: "The chain table", at: '[aria-label*="option chain,"]', purpose: "OI is the number of open contracts, Chg OI today's change, IV how dear the option is, LTP the last price.", helps: "Large call OI often acts as resistance and large put OI as support, because writers defend those strikes. Prefer strikes with a small gap between bid and ask. B and S add a leg to your basket." },
    ],
  },
  "/oi-analysis": {
    who: "Index and stock-option traders reading support and resistance",
    with: ["/option-chain", "/max-pain-pcr"],
    steps: [
      { title: "OI analysis", at: HEADER, purpose: "Open interest (OI) counts contracts that are still open. This page shows where they are and how they change.", helps: "Price shows what happened; OI shows whether new money came in. OI cannot tell you who is right." },
      { title: "OI by strike", tab: "OI by strike", purpose: "Call and put OI at every strike as bars.", helps: "The tallest call bar above the price is a likely ceiling, the tallest put bar below it a likely floor. A wall that shrinks is losing its force." },
      { title: "OI change", tab: "OI change", purpose: "Contracts added or closed today at each strike.", helps: "Total OI is history, the change is today's opinion. New put writing below the price suggests support is being built." },
      { title: "Buildup", tab: "Buildup", purpose: "Price and OI together: long build-up (both up), short build-up (price down, OI up), short covering (price up, OI down), long unwinding (both down).", helps: "A rise from short covering often ends when the shorts are out. A rise from long build-up has new buyers behind it." },
      { title: "Quadrant", tab: "Quadrant", purpose: "Every strike as a dot: right is premium up, top is OI up.", helps: "Shows at a glance which of the four kinds of activity dominates the day." },
      { title: "Writer delta", tab: "Writer delta", purpose: "How exposed option writers are to a move in the price, strike by strike.", helps: "Writers under pressure must hedge or close, which can speed a move up.", who: "Experienced option traders", with: ["/gex"] },
      { title: "Strike PCR", tab: "Strike PCR", purpose: "Put OI divided by call OI at each strike.", helps: "Strikes well above 1 lean towards support, well below 1 towards resistance." },
      { title: "PCR", tab: "PCR", purpose: "The put-call ratio of the whole expiry.", helps: "Many Indian traders read a high PCR as put writing, so support; others read it as fear. Look at its direction, and treat extremes as a warning.", with: ["/max-pain-pcr"] },
      { title: "Multi-expiry", tab: "Multi-expiry", purpose: "OI of up to three expiries side by side.", helps: "A level that is heavy in both the weekly and the monthly expiry is stronger than one in the weekly alone." },
      { title: "Replay", tab: "Replay", purpose: "Plays back how OI built up during the day.", helps: "Good for learning: see how the walls moved before the price did, or did not." },
      { title: "IV smile", tab: "IV smile", purpose: "Implied volatility of every strike.", helps: "Shows which strikes are dear against their neighbours. Index puts are usually dearer, as they are bought as insurance.", with: ["/volatility"] },
      { title: "ATM zone", purpose: "Calls against puts in the five strikes around the price.", helps: "The strikes near the price react first, so this is the fastest reading of the day's mood." },
      { title: "OI heatmap", purpose: "Darker cells hold more open interest.", helps: "Find the crowded strikes without reading numbers." },
      { title: "Support and resistance from OI", purpose: "The strongest put and call strikes as levels.", helps: "Use them as zones for stops and targets, not as exact prices.", with: ["/gex"] },
      { title: "Intraday OI", at: "#intraday-oi", purpose: "How call and put OI changed from minute to minute, with the price.", helps: "Put OI rising faster than call OI supports the price, the reverse caps it. Needs snapshots recorded during the day.", who: "Intraday traders" },
    ],
  },
  "/max-pain-pcr": {
    who: "Expiry-week and option traders",
    with: ["/expiry-day", "/oi-analysis"],
    steps: [
      { title: "Max pain & PCR", at: HEADER, purpose: "Two gauges of the crowd: where option buyers lose most at expiry, and how puts compare with calls.", helps: "Use them as background for a view you already have. Neither is a signal by itself." },
      { title: "Max pain payout curve", purpose: "What writers would pay at each closing price. The lowest point is max pain.", helps: "Quiet expiries sometimes drift towards it. In a trending market it is of little use." },
      { title: "Max pain across expiries", purpose: "Max pain of each expiry, its distance from the price and the expected move.", helps: "A distance larger than the expected move is unlikely to close by expiry." },
      { title: "Put-call ratio suite", purpose: "PCR by open interest, by today's change and by volume.", helps: "OI shows held positions, volume shows today's activity. Traders disagree on what a high PCR means, so watch its change." },
      { title: "Intraday PCR vs spot", purpose: "The ratio during the day against the price.", helps: "A price that rises while PCR falls lacks support from put writers.", who: "Intraday traders" },
      { title: "PCR history", purpose: "The end-of-day PCR of the last 60 days, as recorded on this device.", helps: "Tells you what is high or low for this symbol; a fixed limit does not fit all." },
      { title: "Max pain drift", purpose: "How max pain moved from day to day next to the closing price.", helps: "Often max pain follows the price, not the other way round. This chart shows you which." },
    ],
  },
  "/screener": {
    who: "Stock-option and futures traders",
    with: ["/oi-analysis", "/futures"],
    steps: [
      { title: "F&O screener", at: HEADER, purpose: "Searches F&O stocks by build-up, volatility, put-call ratio, ban list and rollover.", helps: "Finds stocks where derivatives traders are active, which a price scan cannot see." },
      { title: "Screener", tab: "Screener", purpose: "Presets and filters over the F&O list.", helps: "Start with a preset, such as long build-up, then narrow it by volatility." },
      { title: "Buildup quadrant", tab: "Buildup quadrant", purpose: "Each dot is a stock: price change across, OI change upwards.", helps: "Top right: new longs. Top left: new shorts. Bottom right: shorts closing. Bottom left: longs leaving." },
      { title: "Ban list & MWPL", tab: "Ban list", purpose: "Stocks above 95% of the market-wide position limit (MWPL). In the ban you may only reduce positions.", helps: "Avoid opening a trade in a stock near 95%: you could be stuck without a way to adjust it." },
      { title: "Rollover & basis", tab: "Rollover", purpose: "How much futures OI has moved to the next month and at what premium.", helps: "High rollover with a rising premium shows longs staying in. A discount can show shorts, or a dividend ahead.", with: ["/futures"] },
      { title: "Big money", tab: "Big money", purpose: "Bulk and block deals, and stocks whose futures OI jumped over 10%.", helps: "Names real large trades in the cash market. The other side of the deal is just as large, so look at the price afterwards.", with: ["/participants"] },
    ],
  },
  "/expiry-day": {
    who: "Expiry-day option traders with experience",
    with: ["/straddles", "/max-pain-pcr"],
    steps: [
      { title: "Expiry day", at: HEADER, purpose: "Everything for the day an option series ends: straddle, decay, walls and the clock.", helps: "Prices move fastest on this day and small mistakes cost a lot. If you are new, watch or paper trade it first." },
      { title: "Contract", at: '[aria-label="Contract"]', purpose: "Choose the index and expiry.", helps: "NIFTY weekly options end on Tuesday, SENSEX on Thursday." },
      { title: "ATM straddle", at: "ATM straddle", purpose: "Price of the call plus the put at the current price, through the day, with its average (VWAP).", helps: "Falling below the average favours sellers. Rising above it warns them that a move is on." },
      { title: "Decay vs theory", tab: "Decay vs theory", purpose: "The real straddle against the value a model gives with nothing moving.", helps: "Shows whether today's loss of value came from time, from the price or from falling volatility." },
      { title: "Multi-straddle", tab: "Multi-straddle", purpose: "Several straddles and strangles on one scale.", helps: "Compare which combination decays more evenly before you choose one.", with: ["/straddles"] },
      { title: "Hero-zero", tab: "Hero-zero", purpose: "Cheap options far from the price that gain sharply if a late move comes.", helps: "Most of them expire at zero. Risk only what you can lose entirely.", who: "Speculators with very small stakes" },
      { title: "OI walls & flow", tab: "OI walls", purpose: "The heaviest call and put strikes and how they change today.", helps: "The price often stays between the walls until one of them gives way.", with: ["/gex"] },
      { title: "NIFTY vs SENSEX", tab: "NIFTY vs SENSEX", purpose: "The two weekly index expiries compared by cost and expected move.", helps: "Shows which index offers more premium for the same risk." },
      { title: "Rules", tab: "Rules", purpose: "What changes on expiry day: margin, taxes and settlement.", helps: "Letting an in-the-money option expire has its own STT cost. Read this before you hold to the end.", with: ["/calculators"] },
    ],
  },
  "/straddles": {
    who: "Option sellers, and buyers waiting for a big move",
    with: ["/expiry-day", "/volatility"],
    steps: [
      { title: "Straddles", at: HEADER, purpose: "The combined price of a call and a put. It rises when a move comes, whichever way.", helps: "It is the cleanest view of whether options as a whole gain or lose value." },
      { title: "Contract and strikes", at: '[aria-label="Contract and strikes"]', purpose: "Symbol, expiry and strikes. A straddle uses one strike, a strangle two.", helps: "A strangle is cheaper but needs a larger move to pay." },
      { title: "Intraday", tab: "Intraday", purpose: "The premium through the day with its average (VWAP), its legs and the price.", helps: "Premium below VWAP suits sellers, above it buyers are in control. Needs snapshots recorded that day." },
      { title: "Daily", tab: "Daily", purpose: "The straddle's close on each day of the contract, from NSE's files.", helps: "Shows how premium usually melts over the life of a contract." },
    ],
  },
  "/contract/:symbol/:expiry/:strike/:type": {
    who: "Anyone about to trade this one option",
    with: ["/option-chain", "/strategy-builder"],
    steps: [
      { title: "One contract", at: HEADER, purpose: "Everything about a single option. Its name reads: symbol, expiry, strike, CE for call or PE for put.", helps: "Check it here before you order: the right strike and expiry avoid costly slips." },
      { title: "Contract summary", at: '[aria-label="Contract summary"]', purpose: "Price, Greeks and probabilities. Delta: move for each point of the index. Theta: value lost each day. Vega: effect of volatility.", helps: "Tells you how much the option gains if you are right and what each day of waiting costs." },
      { title: "Intraday", purpose: "Price, OI and volatility of this contract during the day.", helps: "Price up with OI up shows new positions. Appears once snapshots have been recorded.", who: "Intraday traders" },
      { title: "Market depth", purpose: "The best buy and sell orders waiting now.", helps: "A wide gap between them is a hidden cost. Use limit orders when it is marked wide." },
      { title: "Contract facts", purpose: "Lot size, value of a lot, breakeven and daily decay.", helps: "Shows the full amount at risk for one lot before you decide on size.", with: ["/calculators"] },
      { title: "Daily history", at: "Daily history", purpose: "Close, OI and volume of every day this contract traded.", helps: "See how the premium behaved on past moves, and whether it is traded enough to leave easily." },
    ],
  },

  // ── Volatility ──
  "/volatility": {
    who: "Option buyers and sellers",
    with: ["/strategy-builder", "/events"],
    steps: [
      { title: "Volatility", at: HEADER, purpose: "Volatility is what you pay for in an option. This page shows whether it is dear or cheap.", helps: "You can be right on direction and still lose if you buy when volatility is high and it then falls." },
      { title: "Overview", tab: "Overview", purpose: "Implied volatility (what options price in) against realised volatility (what really happened), with IV rank and percentile.", helps: "Rank places today between the year's low and high; percentile is the share of days that were lower. Both high favours selling with a hedge, both low favours buying." },
      { title: "Skew & IV history", tab: "Skew", purpose: "How the price of puts against calls changed over time.", helps: "Puts getting dearer shows rising demand for protection, often before the index reacts." },
      { title: "Smile", tab: "Smile", purpose: "Implied volatility at each strike of one expiry.", helps: "Helps you choose which strike to sell (dear) and which to buy (cheap) in a spread.", who: "Spread traders" },
      { title: "Term structure", tab: "Term structure", purpose: "Volatility by time to expiry.", helps: "Normally it slopes upward. A bump on one date points to an event; a near expiry above the far one shows stress now.", who: "Calendar-spread traders", with: ["/events"] },
      { title: "Vol cone", tab: "Vol cone", purpose: "The usual range of past volatility for each length of time, with today's options as dots.", helps: "A dot near the top of the cone means options are dear against history, near the bottom cheap." },
      { title: "Surface", tab: "Surface", purpose: "Volatility for every strike and expiry in one coloured grid.", helps: "Spots the odd one out: a cell that stands apart may be an opportunity or an old price.", who: "Advanced option traders" },
      { title: "Expected move", tab: "Expected move", purpose: "The range options imply for each expiry, and how often it held before.", helps: "Use it to set targets and to place short strikes outside the likely range." },
      { title: "India VIX", tab: "India VIX", purpose: "NSE's 30-day volatility index for NIFTY, with its normal bands.", helps: "Very low readings rarely last and spikes fade. The table shows how NIFTY did after each level.", who: "Everyone trading NIFTY" },
      { title: "Compare", tab: "Compare", purpose: "Several symbols side by side.", helps: "Find where the same strategy pays more, for example BANKNIFTY against NIFTY." },
      { title: "Screener", tab: "Screener", purpose: "ATM volatility of many symbols against yesterday.", helps: "A sudden rise in one stock often means the market expects news.", with: ["/events"] },
    ],
  },

  // ── Positioning ──
  "/gex": {
    who: "Index traders and option sellers with some experience",
    with: ["/oi-analysis", "/expiry-day"],
    steps: [
      { title: "Gamma exposure", at: HEADER, purpose: "Estimates how much futures option writers must trade to stay hedged when the price moves.", helps: "Explains why some days stay pinned and others run. It rests on an assumption about who sold the options, which you can change on this page." },
      { title: "GEX profile", purpose: "Net gamma at each price level, with the walls and the flip.", helps: "Where gamma is positive, hedging calms moves. Where it is negative, hedging adds to them." },
      { title: "Key levels", purpose: "Call wall, put wall and gamma flip in numbers.", helps: "Walls are strikes where moves often stall. Below the flip expect larger swings, so use wider stops and smaller size." },
      { title: "Exposure by strike", purpose: "Which strikes hold the most gamma, calls and puts apart.", helps: "Tall bars attract the price near expiry. The further away the expiry, the weaker the effect." },
      { title: "Levels through the session", purpose: "How the walls and the flip moved during the day.", helps: "A wall that moves with the price is following it. One that stays put is a firmer level.", who: "Intraday traders" },
      { title: "Hedging pressure", purpose: "The futures that writers would buy or sell, interval by interval.", helps: "Shows whether hedging pushes with the price or against it.", with: ["/flow"] },
      { title: "Strike \u00d7 expiry heatmap", purpose: "Gamma for each strike and each expiry.", helps: "Tells you whether a level comes from this week's options, and so vanishes with them." },
    ],
  },
  "/flow": {
    who: "Active option traders",
    with: ["/gex", "/oi-analysis"],
    steps: [
      { title: "Options flow", at: HEADER, purpose: "Where option money went during the day. It is worked out from snapshots, as NSE does not publish single trades.", helps: "Read it as tendencies, not as a list of real orders." },
      { title: "Tape", tab: "Tape", purpose: "Each interval's notable activity: contract, premium and likely side.", helps: "Large premium near the ask suggests buyers, near the bid sellers." },
      { title: "Premium tide", tab: "Premium tide", purpose: "Money into calls against money into puts, added up through the day.", helps: "Calls pulling away while the price rises confirms the move. If they part ways, be careful." },
      { title: "Unusual", tab: "Unusual", purpose: "Contracts traded far more than their open interest or their 5-day normal.", helps: "Points to fresh interest. It can also be a hedge, so do not follow it blindly." },
      { title: "Leaderboards", tab: "Leaderboards", purpose: "The busiest chains, the contracts with most premium and the largest OI jumps.", helps: "Shows where liquidity is, which matters more than any signal when you want to get out." },
      { title: "How it works", tab: "How it works", purpose: "How every number on the page is made and where it can mislead.", helps: "Read it once before you trade on this page.", who: "Everyone new to this page" },
    ],
  },
  "/participants": {
    who: "Positional index traders",
    with: ["/futures", "/oi-analysis"],
    steps: [
      { title: "FII / DII positioning", at: HEADER, purpose: "NSE publishes each evening how foreign funds (FII), Indian funds (DII), brokers' own desks (Pro) and Clients are placed.", helps: "Shows how the large players lean. It is end-of-day data, so it suits a view of days, not minutes." },
      { title: "FII index futures long %", at: "#fii-long-title", purpose: "The share of FII index futures that are long.", helps: "Very low readings mean heavy shorts, which can fuel a sharp rally when they cover. The extreme alone does not say when." },
      { title: "FII summary by segment", at: "#fii-stats-title", purpose: "FII positions in index and stock futures and options.", helps: "Futures show direction; options are often hedges for shares they own." },
      { title: "Participant-wise positions", at: "#participant-table-title", purpose: "Longs, shorts and changes for all four groups.", helps: "Look at the change since yesterday first: it shows what they just did." },
      { title: "FII index options", at: "#fii-options-title", purpose: "Calls and puts, bought and sold, by FIIs.", helps: "Net bought puts can be protection and not a bet on a fall. Read it with their futures." },
      { title: "Pro and other participants", at: "#pro-positioning-title", purpose: "The same for the brokers' own desks and others.", helps: "Pro desks are mostly option sellers, so their strikes are worth watching." },
      { title: "Client vs FII mirror", at: "#mirror-title", purpose: "How often Clients stand opposite FIIs.", helps: "Near minus 1 means small traders take the other side almost one for one." },
      { title: "Is it extreme, and does it lead?", at: "#lead-lag-title", purpose: "Tests whether FII positions came before NIFTY's next move.", helps: "An honest check: when the link is weak, do not trade on it alone." },
      { title: "Cash market flows", at: "#cash-flows-title", purpose: "Shares bought and sold by FIIs and DIIs each day, in crore rupees.", helps: "DII buying often cushions FII selling. Several days in one direction mean more than one day.", who: "Investors and positional traders" },
    ],
  },
  "/futures": {
    who: "Futures and positional traders",
    with: ["/participants", "/screener"],
    steps: [
      { title: "Futures & rollover", at: HEADER, purpose: "Index and stock futures: their premium to the share price, build-up, and the move to the next month.", helps: "Futures show positions held with conviction, as both sides must put up margin." },
      { title: "Index futures", purpose: "Price, OI and premium of each index future.", helps: "A growing premium with rising OI shows buyers paying up." },
      { title: "Build-up scanner", purpose: "Sorts F&O stocks into long build-up, short build-up, short covering and long unwinding.", helps: "Prefer trades in the direction of new positions, long or short build-up." },
      { title: "Top movers by OI change", purpose: "Stocks where futures positions grew or shrank most.", helps: "A big OI change with a small price change can come before a move." },
      { title: "Top movers by price change", purpose: "Stocks whose future moved most.", helps: "Check it against the OI list: a move without OI is mostly covering." },
      { title: "Term structure", purpose: "Near, next and far month prices against a fair value.", helps: "Futures below fair value can point to shorts or a dividend ahead." },
      { title: "Rollover vs last 3 expiries", purpose: "The share of positions carried to the next month, against the usual pace.", helps: "Higher than usual means traders want to keep their positions.", who: "Traders in expiry week" },
      { title: "Futures OI vs price", purpose: "OI and price on one time axis.", helps: "Rising together confirms a trend. OI falling as the price rises is a tired one." },
      { title: "Expiry-week roll tracker", purpose: "Rollover on each of the last days before expiry.", helps: "Shows whether the roll runs early or late this time.", who: "Traders in expiry week" },
      { title: "Basis and cost of carry", purpose: "Futures price less spot, also as a yearly rate.", helps: "The rate lets you compare contracts with different days left.", with: ["/calculators"] },
      { title: "Lot size and margin", purpose: "Contract size and an estimate of the money needed.", helps: "Know the real size: one lot can be worth many lakh. Your broker's margin figure decides.", with: ["/calculators"] },
      { title: "Calendar spreads", purpose: "The price gap between months, day by day.", helps: "Traders buy one month and sell the other when the gap is unusually wide or narrow.", who: "Spread traders" },
      { title: "Intraday with VWAP", purpose: "Today's price with VWAP, the average price paid.", helps: "Above VWAP the average buyer of today is in profit. Many use it as the line between buying and selling.", who: "Intraday traders" },
    ],
  },

  // ── Strategy ──
  "/strategy-builder": {
    who: "Anyone combining two or more options",
    with: ["/optimizer", "/paper-trading"],
    steps: [
      { title: "Strategy builder", at: HEADER, purpose: "Build a position from several options and see profit, loss, margin and costs before you trade.", helps: "Nothing here sends an order. Try things freely." },
      { title: "Legs", at: '[aria-label^="Leg 1"]', purpose: "Each leg is one option bought or sold, with strike, lots and price.", helps: "A bought leg limits the loss of a sold one. Check that every sold option has such a hedge." },
      { title: "Payoff", purpose: "Profit and loss at each price: one line at expiry, one on the date you choose.", helps: "Look for the flat ends first: they are the most you can lose and win. A line that keeps falling means unlimited loss." },
      { title: "Strategy stats", at: '[aria-label="Strategy stats"], [aria-controls$="builder-stats"]', purpose: "Max loss, max profit, breakevens, chance of profit and the money needed. “Show stats” opens it.", helps: "A high chance of profit usually comes with a rare large loss. Judge both together." },
      { title: "P&L heatmap", purpose: "Profit or loss for every price on every date until expiry.", helps: "Shows when to leave: often most of the profit is there well before expiry." },
      { title: "Greeks", purpose: "How the whole position reacts to price (delta), time (theta) and volatility (vega).", helps: "Delta near zero means you do not depend on direction. A large negative vega is hurt by a jump in volatility.", with: ["/volatility", "/learn"] },
      { title: "Charges", purpose: "Brokerage, STT and other costs in and out.", helps: "With four legs, costs can eat a small credit. Compare them with the max profit.", with: ["/calculators"] },
    ],
  },
  "/ideas": {
    who: "Newer option traders learning which strategy fits when",
    with: ["/strategy-builder", "/paper-trading"],
    steps: [
      { title: "Ideas", at: HEADER, purpose: "Turns today's market reading into example strategies by fixed rules.", helps: "Teaches the link between a view and a strategy. They are for learning, not advice." },
      { title: "Idea settings", at: '[aria-label="Idea settings"]', purpose: "Symbol, expiry and how much risk to accept.", helps: "Choose limited risk while you learn." },
      { title: "Market read", at: "#market-read-heading", purpose: "The direction, volatility and levels that the ideas are based on.", helps: "If you disagree with the reading, skip the ideas below it." },
      { title: "Top ideas", at: "#ideas-heading", purpose: "Each idea with its legs, payoff, best and worst case, and the reason.", helps: "Read the worst case first. Send one to paper trading and follow it to the end." },
    ],
  },
  "/optimizer": {
    who: "Traders who have a price target and a date",
    with: ["/strategy-builder", "/volatility"],
    steps: [
      { title: "Strategy optimizer", at: HEADER, purpose: "Tell it where the price will be and when; it ranks the strategies that would earn most.", helps: "Often a spread pays more for the same view than simply buying a call." },
      { title: "Your view", at: '[aria-label="Optimizer settings"]', purpose: "Target price, date, budget and mood.", helps: "The result is only as good as this target. Try a less hopeful one too and see what still works." },
      { title: "Best strategies", at: "#opt-results-h", purpose: "Ranked cards with profit at your target, the most you can lose and the chance of profit.", helps: "Do not take the highest return blindly: it usually has the lowest chance. The tabs sort the results by kind." },
    ],
  },
  "/backtest": {
    who: "Traders who want proof before they risk money",
    with: ["/strategy-builder", "/journal"],
    steps: [
      { title: "Data", purpose: "Choose sample data or NSE's real daily files, the index and the period.", helps: "Use the real files for any decision; sample data is only for trying the page." },
      { title: "Strategy", purpose: "The option strategy to test.", helps: "Test what you really trade, with the same number of lots." },
      { title: "Entry", purpose: "Which expiry, and how many days before it to open.", helps: "Change one thing at a time, or you cannot tell what made the difference." },
      { title: "Strikes", purpose: "How strikes are picked: by distance, delta or premium.", helps: "Delta 0.16 is about one sigma away, a common choice for sellers." },
      { title: "Exits", purpose: "Profit target, stop and time exit.", helps: "Exits often decide the result more than entries do." },
      { title: "Costs", purpose: "Brokerage, taxes and slippage.", helps: "Leave them on. Many strategies look good only without them." },
      { title: "Results", at: "#bt-results-h", purpose: "Total profit, worst fall, monthly table and results by VIX level.", helps: "Check the worst fall and the number of trades first. A result that depends on one month or one exact setting is luck." },
    ],
  },
  "/backtest?ema": {
    who: "Intraday and swing traders who follow trends",
    with: ["/stock-scanner", "/journal"],
    steps: [
      { title: "EMA cross test", at: HEADER, purpose: "Buys when the fast average (9 candles) rises above the slow one (21), and leaves on the opposite cross.", helps: "The simplest trend rule there is, and a fair yardstick: a cleverer method should do better than this. Switch to the option tests on the right." },
      { title: "Settings", at: ".space-y-3 aside", purpose: "The index or stock, the candle length and the period.", helps: "Short candles give many trades and many charges. Test the length you can really follow." },
      { title: "Results", at: '[aria-label="EMA backtest results"]', purpose: "Net profit, share won, worst fall and every trade, after you press Run.", helps: "Few large winners must pay for many small losses. Check that the net result survives the charges." },
    ],
  },
  "/calculators": {
    who: "Everyone, before placing an order",
    with: ["/strategy-builder", "/learn"],
    steps: [
      { title: "Calculators", at: HEADER, purpose: "Eight small tools for costs, size and option values. All run in your browser.", helps: "Two minutes here prevent the most common beginner mistakes: too large a size and forgotten costs." },
      { title: "Charges", tab: "Charges", purpose: "Every cost of a trade, and the breakeven for each lot.", helps: "Tells you how far the price must move before you earn anything." },
      { title: "Margin", tab: "Margin", purpose: "An estimate of the money blocked for a position.", helps: "Shows how much a hedge lowers it. Your broker's figure is the final one.", who: "Option sellers and futures traders" },
      { title: "Position size", tab: "Position size", purpose: "How many lots keep the loss within a set share of your capital.", helps: "The most important tool here. Many traders risk 1 to 2% for each trade." },
      { title: "Option price", tab: "Option price", purpose: "The fair value and Greeks of an option from a model.", helps: "Try: what is my option worth if the index moves 100 points by Friday?", who: "Option traders" },
      { title: "IV", tab: "IV", purpose: "The volatility that a market price implies.", helps: "Lets you compare options of different strikes on one scale.", who: "Option traders", with: ["/volatility"] },
      { title: "Exercise STT", tab: "Exercise STT", purpose: "Compares selling an in-the-money option before the close with letting it expire.", helps: "Shows which choice leaves you more money after tax.", who: "Option buyers on expiry day", with: ["/expiry-day"] },
      { title: "Futures basis", tab: "Futures basis", purpose: "The futures premium as a yearly rate, and the fair price.", helps: "Shows whether a future is dear or cheap against the share.", who: "Futures traders", with: ["/futures"] },
      { title: "Lot & expiry", tab: "Lot", purpose: "Lot size, strike step and next expiries of a contract.", helps: "Lot sizes change from time to time. Check them before you work out your size." },
    ],
  },

  // ── Trade ──
  "/one-cliq": {
    who: "Experienced scalpers. New traders: use paper mode",
    with: ["/paper-trading", "/orders"],
    steps: [
      { title: "1Cliq", at: HEADER, purpose: "A fast order screen for very short trades. The badge shows PAPER (simulated) or LIVE (real money).", helps: "Always look at the badge first. Stay in PAPER until every key is second nature. Trading keys are off while this tour is open." },
      { title: "One-click switch", at: "[data-page-header] + div", purpose: "Arms the arrow keys. While armed, one key press sends an order at once.", helps: "It disarms by itself after a while, and with Esc. Leave it off when you are not trading." },
      { title: "Call and put orders", at: '[class]:has(> [aria-label="Call orders"])', purpose: "Buy and sell buttons for the chosen call and put, with the lots and the cost of each click.", helps: "Check the quantity before the first click: every click sends it again." },
      { title: "Protect", at: "Protect", purpose: "Stop-loss, target, trailing stop and time exit set with the order.", helps: "Set a stop before you enter. In a fast market there is no time afterwards." },
      { title: "Panic exits", at: '[aria-label="Panic exits"]', purpose: "F6 closes all positions, F7 cancels all orders. Each asks for a second press.", helps: "Know these two keys before anything else on this page." },
    ],
  },
  "/orders": {
    who: "Traders with a connected Dhan account",
    with: ["/position-tracker", "/one-cliq"],
    steps: [
      { title: "Orders", at: HEADER, purpose: "Today's real orders at your broker, with their state.", helps: "See whether an order was filled, still waits or was refused, and why." },
      { title: "Order book", at: "[data-page-header] ~ div", purpose: "The list of orders. Waiting ones can be cancelled here. It stays empty while live trading is off.", helps: "Check for forgotten orders at the end of the day; they can fill when you do not expect it.", with: ["/broker-settings"] },
    ],
  },

  // ── Portfolio ──
  "/position-tracker": {
    who: "Anyone holding open positions",
    with: ["/strategy-builder", "/journal"],
    steps: [
      { title: "Positions", at: HEADER, purpose: "All open positions with profit, risk and combined Greeks. Switch between tracked, paper and broker positions.", helps: "Several small trades can add up to one large bet. This page shows the total." },
      { title: "Your positions", at: "[data-page-header] ~ div", purpose: "Each position with price, profit after charges and Greeks. Empty until you add, import or connect one.", helps: "Look at the total delta: it tells you how much you gain or lose for each point of NIFTY." },
    ],
  },
  "/paper-trading": {
    who: "Beginners, and anyone testing a new idea",
    with: ["/ideas", "/journal"],
    steps: [
      { title: "Paper trading", at: HEADER, purpose: "Practise with virtual money at real prices, slippage and charges included.", helps: "Make your mistakes here. Real trading feels harder, so treat these trades as if they were real." },
      { title: "Guardrails", at: '[aria-label="Guardrails"]', purpose: "Limits on the loss for each trade and each day, and a kill switch.", helps: "Builds the habit that keeps traders in the game: a fixed, small loss." },
      { title: "Order ticket", at: '[aria-label="Option type"]', purpose: "Choose the option, buy or sell, lots and order type. On a phone, Buy or Sell at the bottom opens it.", helps: "It asks for your maximum loss before it accepts the order. Selling needs a hedge in beginner mode." },
      { title: "Protect", purpose: "Stop-loss, target, trailing stop and time exit.", helps: "Decide your exit before you enter, while you are still calm." },
      { title: "Positions", tab: "Positions", purpose: "Open paper trades with live profit and loss.", helps: "Watch how time and volatility change the price even when the index stands still." },
      { title: "NK F&O Screener", tab: "NK F&O Screener", purpose: "The option trades the screener makes on paper for its own signals: the result of each strategy, every trade, and why a signal was not traded.", helps: "The stop is 5% under the price paid and follows the price only once it locks in a profit. Switch new trades on or off here.", with: ["/nk-fno-screener"] },
      { title: "Orders", tab: "Orders", purpose: "Every order with its state.", helps: "Learn how limit and stop orders behave when the price moves." },
      { title: "Closed trades", tab: "Closed trades", purpose: "Finished trades with their result after charges.", helps: "Read them once a week and look for what repeats." },
      { title: "P&L calendar", tab: "P&L calendar", purpose: "Profit and loss day by day.", helps: "One very red day among many green ones means the stops are too loose." },
      { title: "Ledger", tab: "Ledger", purpose: "Every movement of the virtual cash.", helps: "Shows how much went to charges." },
    ],
  },
  "/journal": {
    who: "Every trader who wants to improve",
    with: ["/paper-trading", "/backtest"],
    steps: [
      { title: "Trade journal", at: HEADER, purpose: "Loads your broker's tradebook and shows where you make and lose money. Until then you see a sample.", helps: "Memory keeps the good trades. The journal keeps all of them." },
      { title: "Edge", tab: "Edge", purpose: "Average result by setup, day, time and other groups.", helps: "Do more of what pays and drop what does not. Groups with few trades prove little." },
      { title: "Gross vs net", tab: "Gross vs net", purpose: "Your profit before and after charges.", helps: "A wide gap means you trade too often or too small for the costs.", with: ["/calculators"] },
      { title: "P&L calendar", tab: "P&L calendar", purpose: "The result of each day after charges.", helps: "Shows losing streaks and days on which you should have stopped." },
      { title: "Trade log", tab: "Trade log", purpose: "Every completed trade in one list.", helps: "Open the largest losses first: they teach the most." },
    ],
  },
  "/portfolio": {
    who: "Anyone who owns shares",
    with: ["/portfolio-reports", "/stock-journal"],
    steps: [
      { title: "Portfolio", at: HEADER, purpose: "All your shares, from one broker or several. Make one portfolio for each account or person, or look at all together.", helps: "\u201cAdd trades\u201d reads your broker's CSV files, asks a connected broker, or takes a single trade. Portfolio options has a demo portfolio to try the pages with." },
      { title: "Holdings", tab: "Holdings", purpose: "What you own, its price trend and gain, and whether a sale today would be long-term.", helps: "The days that are left tell you when waiting lowers the tax. \u201cChart view\u201d shows a daily candle chart of every stock." },
      { title: "Trend", tab: "Trend", purpose: "The value of your account day by day, its gains and falls, and its return against NIFTY. With \u201cAll portfolios\u201d each one has its own colour and a row in the comparison.", helps: "Look at the return, not at the value: money you add raises the value but is no gain." },
      { title: "Company check", tab: "Company check", purpose: "Company score, fundamental strength, price change from a day to a year, and ratios such as P/E and ROCE.", helps: "Choose a stock to open its chart with levels and the full research note." },
      { title: "Transactions", tab: "Transactions", purpose: "Every purchase and sale. Shares from a holdings list ask for their purchase date here.", helps: "With all dates the gains, the tax and the yearly return are right." },
      { title: "Tax", tab: "Tax", purpose: "This year's capital gains tax, losses you could use, gains that are still free, and lots that are soon long-term.", helps: "Look at it in February, while there is time to act before 31 March." },
      { title: "AI review", tab: "AI review", purpose: "Buy more, keep or sell, from each company's results, news and trend.", helps: "Read the reasons, not only the verdict: it can be wrong." },
      { title: "Alerts", tab: "Alerts", purpose: "A message when a stock reaches a price, moves a lot in a day, or turns long-term.", helps: "They can go to a Telegram bot of their own, apart from the trading alerts.", with: ["/alerts"] },
    ],
  },
  "/portfolio-reports": {
    who: "Anyone who files a tax return",
    with: ["/portfolio"],
    steps: [
      { title: "Portfolio reports", at: HEADER, purpose: "Eight ready tables, each with a chart: gains, tax, profit by stock and month, holdings, sectors, dividends and transactions.", helps: "Choose the financial year on the right and save the table as CSV for your accountant." },
    ],
  },
  "/stock-journal": {
    who: "Everyone who trades shares and wants to improve",
    with: ["/portfolio", "/journal"],
    steps: [
      { title: "Stock journal", at: HEADER, purpose: "Every share trade of your portfolio with your own notes.", helps: "Write the plan and your mood before the result is known. Memory changes both later." },
      { title: "Trades", tab: "Trades", purpose: "Setup, stop, target, rules, mistakes and lessons for each trade.", helps: "With a stop the result is also shown in R, so small and large trades can be compared." },
      { title: "What works", tab: "What works", purpose: "Results by setup, feeling, rules kept, mistake, time held and more.", helps: "Do more of what pays. The row of broken rules is often the most expensive one." },
      { title: "Rules", tab: "Rules", purpose: "Your own checklist.", helps: "Few and clear rules are kept more often than many." },
    ],
  },
  "/alerts": {
    who: "Anyone who cannot watch the screen all day",
    with: ["/watchlist", "/nk-fno-screener"],
    steps: [
      { title: "Alerts", at: HEADER, purpose: "Tells you when a price, ratio or signal reaches the level you set.", helps: "Lets you wait for your level without staring at the chart. \u201cNew rule\u201d is on the right." },
      { title: "Rules", tab: "Rules", purpose: "Your alerts, on or off.", helps: "Set them at levels where you would act, not at every small move." },
      { title: "Log", tab: "Log", purpose: "Every alert that fired, with its time.", helps: "Look back: were these alerts useful? Delete those that were not." },
      { title: "Notifications", tab: "Notifications", purpose: "Which messages the scanners and paper trading send you.", helps: "Fewer messages get read more carefully." },
      { title: "Channels", tab: "Channels", purpose: "Where alerts go: screen, sound, browser or a web address of yours.", helps: "The background engine can send them while this tab is closed, as long as the proxy runs." },
      { title: "Ideas", tab: "Ideas", purpose: "Ready-made alert suggestions.", helps: "A quick start if you do not know which levels matter." },
    ],
  },

  // ── Learn ──
  "/learn": {
    who: "Beginners, and anyone who wants to refresh the basics",
    with: ["/paper-trading", "/calculators"],
    steps: [
      { title: "Learn", at: HEADER, purpose: "Short lessons on options with Indian examples.", helps: "If CE, PE or IV mean nothing to you yet, start here and not with the charts." },
      { title: "Learning paths", at: "#paths-h", purpose: "Lessons in a sensible order, from first steps to Greeks and risk.", helps: "Finish Options 101 before you place even a paper trade." },
      { title: "Simulators", at: "#sims-h", purpose: "Move price, time and volatility and watch an option change.", helps: "Playing for five minutes explains decay better than a page of text." },
      { title: "Every metric, explained", at: "#metrics-h", purpose: "The meaning and formula of each number used in the app.", helps: "Come back here whenever a chart uses a word you do not know." },
      { title: "Glossary", purpose: "Short definitions from A to Z.", helps: "Faster than searching the web, and written for Indian markets." },
    ],
  },
  "/learn/:slug": {
    who: "Beginners",
    with: ["/learn", "/paper-trading"],
    steps: [
      { title: "This lesson", at: HEADER, purpose: "One topic in plain words, with an Indian example.", helps: "Read it once, then try the idea in paper trading while it is fresh." },
    ],
  },
  "/ecosystem": {
    who: "Anyone who wants more from Mr. Chartist",
    with: ["/learn"],
    steps: [
      { title: "Mr. Chartist ecosystem", at: HEADER, purpose: "The other tools and courses by the maker of this app.", helps: "Nothing here is needed to use Option Hub." },
      { title: "Products", at: "#eco-products", purpose: "Other websites and tools, each with what it does.", helps: "Useful when you need something outside options, such as IPOs or company figures." },
      { title: "Learn", at: "#eco-learn", purpose: "Courses and books.", helps: "For learning in more depth than the lessons here.", with: ["/learn"] },
      { title: "Market views", at: "#eco-follow", purpose: "Social channels with market views.", helps: "Treat views as education, and do your own check before a trade." },
      { title: "About Mr. Chartist", at: "#eco-about", purpose: "Who is behind the app, with the SEBI registration.", helps: "Check the registration of anyone whose market opinion you follow." },
    ],
  },

  // ── Settings ──
  "/broker-settings": {
    who: "Anyone who wants live prices",
    with: ["/orders", "/personalise"],
    steps: [
      { title: "Broker settings", at: HEADER, purpose: "Connect your broker so that prices are live.", helps: "The app works without it, but with delayed or saved prices." },
      { title: "Where prices come from", purpose: "Which source is asked first for live prices, and which for delayed ones.", helps: "With Zerodha Kite CLI you need no paid API key: sign in once a day in a terminal." },
      { title: "Key storage", purpose: "How your broker keys are kept in this browser.", helps: "On a shared computer choose session only or a passphrase." },
      { title: "Your broker", at: '[aria-label="Broker"]', purpose: "Enter the keys and test the connection.", helps: "Never send your keys to anyone, not even to support." },
      { title: "Data sources", at: '[aria-label="Data sources"]', purpose: "Which sources answer now, and when each last did.", helps: "The first place to look when a page shows old prices." },
      { title: "Live trading", at: '[aria-label="Live trading"]', purpose: "Allows real orders. Off by default.", helps: "Leave it off until you have practised with paper trading.", with: ["/paper-trading", "/one-cliq"] },
      { title: "All brokers", at: "#broker-directory-title", purpose: "41 brokers and what each connection can do.", helps: "Check that yours offers live prices and option chains before you set it up." },
      { title: "Snapshot recorder", purpose: "Saves the option chain every one to three minutes, as you choose.", helps: "The intraday charts (straddles, OI replay, flow) need these records. Turn it on before the session you want to study.", with: ["/straddles", "/flow"] },
      { title: "Market database", purpose: "Instruments and prices stored in this browser.", helps: "Lets pages open faster and work when a source is down." },
      { title: "Chart data downloader", purpose: "Saves candles of many symbols at once.", helps: "Prepare the data once, and scans and charts have it ready." },
    ],
  },
  "/strategies": {
    who: "Traders who want to know what is behind a signal",
    with: ["/backtest", "/forex-screener"],
    steps: [
      { title: "Strategies", at: HEADER, purpose: "The rules of every forex and swing strategy in plain words, with the exact code below.", helps: "Read the rules before you follow a signal, so that you know when it is wrong. New strategy lets you write your own." },
    ],
  },
  "/telegram": {
    who: "Anyone who wants alerts on the phone",
    with: ["/alerts"],
    steps: [
      { title: "Telegram bots", at: HEADER, purpose: "Your bots and the chats each of them writes to.", helps: "Use one bot for yourself and another for a group, then choose the bot for each alert." },
    ],
  },
  "/service-health": {
    who: "Anyone whose page shows old or missing data",
    with: ["/broker-settings"],
    steps: [
      { title: "Service health", at: HEADER, purpose: "Shows which programs and data sources behind the app are running. They are checked every 15 minutes.", helps: "Look here first when a page stays empty. Check now asks all of them again at once." },
      { title: "Services", purpose: "Green is running, red is down, each with the time the status last changed and the pages that need it.", helps: "The time tells you which saved data may have a gap." },
    ],
  },
  "/personalise": {
    who: "Everyone",
    with: ["/broker-settings"],
    steps: [
      { title: "Personalise", at: HEADER, purpose: "How the app looks and which page opens first.", helps: "A comfortable screen makes long sessions easier." },
      { title: "Preview", purpose: "Shows your choices at once.", helps: "Try a setting without leaving the page." },
      { title: "Appearance", purpose: "Theme, colours, text size and density.", helps: "Larger text or the colour-blind palette make gains and losses easier to tell apart." },
      { title: "Startup and defaults", purpose: "The first page, the usual symbol and how often prices refresh.", helps: "Set the symbol you trade most, and every page opens with it." },
      { title: "Toolbar", purpose: "What the bar at the top shows.", helps: "Keep only what you use." },
      { title: "Backup", purpose: "Save or restore your settings, watchlist and alerts.", helps: "Make a copy before you change computer. Broker keys are never included." },
    ],
  },
};
