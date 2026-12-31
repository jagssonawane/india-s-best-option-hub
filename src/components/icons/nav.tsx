import { createIcon } from "./createIcon";

/** Accent helper props: soft filled areas / dots that inherit currentColor. */
const soft = { fill: "currentColor", fillOpacity: 0.16, stroke: "none" } as const;
const dot = { fill: "currentColor", stroke: "none" } as const;

/** Dashboard: asymmetric tile board. */
export const DashboardIcon = createIcon("DashboardIcon", <>
  <rect x="3.5" y="3.5" width="7" height="9" rx="2" />
  <rect x="13.5" y="3.5" width="7" height="5" rx="2" />
  <rect x="13.5" y="11.5" width="7" height="9" rx="2" />
  <rect x="3.5" y="15.5" width="7" height="5" rx="2" />
  <rect x="3.5" y="3.5" width="7" height="9" rx="2" {...soft} />
</>);

/** Watchlist: rounded star. */
export const WatchlistIcon = createIcon("WatchlistIcon", <>
  <path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />
  <path d="M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.7L12 16.6l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" {...soft} />
</>);

/** Events: calendar with a diamond marker. */
export const EventsIcon = createIcon("EventsIcon", <>
  <rect x="3.5" y="5" width="17" height="15.5" rx="3" />
  <path d="M3.5 10h17M8 3v3.5M16 3v3.5" />
  <path d="M12 12.6l2.2 2.4-2.2 2.4-2.2-2.4z" {...dot} />
</>);

/** Option chain: calls | strike | puts ladder with the ATM row highlighted. */
export const OptionChainIcon = createIcon("OptionChainIcon", <>
  <rect x="2.8" y="9.3" width="18.4" height="5.4" rx="2.7" {...soft} />
  <path d="M3.5 5.5h5.5M3.5 12h5.5M3.5 18.5h5.5M15 5.5h5.5M15 12h5.5M15 18.5h5.5" />
  <circle cx="12" cy="5.5" r="1" {...dot} />
  <circle cx="12" cy="12" r="1.4" {...dot} />
  <circle cx="12" cy="18.5" r="1" {...dot} />
</>);

/** OI analysis: paired call/put bars on a baseline. */
export const OiAnalysisIcon = createIcon("OiAnalysisIcon", <>
  <rect x="4" y="11" width="3.2" height="9" rx="1" />
  <rect x="8.4" y="5.5" width="3.2" height="14.5" rx="1" {...soft} />
  <rect x="8.4" y="5.5" width="3.2" height="14.5" rx="1" />
  <rect x="13" y="14" width="3.2" height="6" rx="1" />
  <rect x="17.4" y="8.5" width="3.2" height="11.5" rx="1" {...soft} />
  <rect x="17.4" y="8.5" width="3.2" height="11.5" rx="1" />
</>);

/** Max pain and PCR: horseshoe magnet pulling toward the strike. */
export const MaxPainIcon = createIcon("MaxPainIcon", <>
  <path d="M5.5 3.5v8a6.5 6.5 0 0 0 13 0v-8" />
  <path d="M5.5 8h4v3.5a2.5 2.5 0 0 0 5 0V8h4" strokeWidth="1.2" strokeOpacity="0.55" />
  <path d="M3.5 3.5h4M16.5 3.5h4" />
  <circle cx="12" cy="20.5" r="1.1" {...dot} />
</>);

/** F&O screener: funnel above result rows. */
export const ScreenerIcon = createIcon("ScreenerIcon", <>
  <path d="M3.5 4.5h17L14.2 12v4.8L9.8 19.5V12z" />
  <path d="M3.5 4.5h17L14.2 12H9.8z" {...soft} />
  <path d="M17 16.5h3.5M17 20h3.5" />
</>);

/** Expiry day: calendar with a countdown dial. */
export const ExpiryDayIcon = createIcon("ExpiryDayIcon", <>
  <rect x="3.5" y="4.5" width="17" height="16" rx="3" />
  <path d="M8 3v3.5M16 3v3.5M3.5 9.5h17" />
  <circle cx="12" cy="15" r="3.2" />
  <path d="M12 13.3v1.8l1.3.8" strokeWidth="1.4" />
</>);

/** Straddles: V payoff with the strike marked and a zero line. */
export const StraddleIcon = createIcon("StraddleIcon", <>
  <path d="M3.5 13h17" strokeDasharray="1.2 2.6" strokeOpacity="0.6" />
  <path d="M4 4.5l8 14.5 8-14.5" />
  <circle cx="12" cy="19" r="1.5" {...dot} />
</>);

/** Contract: split ticket with a notched tear line. */
export const ContractIcon = createIcon("ContractIcon", <>
  <path d="M3.5 8A2.5 2.5 0 0 1 6 5.5h12A2.5 2.5 0 0 1 20.5 8v2.2a1.9 1.9 0 0 0 0 3.6V16a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 16v-2.2a1.9 1.9 0 0 0 0-3.6z" />
  <path d="M15 8.5v7" strokeDasharray="1.2 2.2" strokeWidth="1.4" />
  <path d="M7 10h4.5M7 14h3" />
</>);

/** Volatility: smile curve with ATM vertex. */
export const VolatilityIcon = createIcon("VolatilityIcon", <>
  <path d="M3.5 6C4.5 14 8 18 12 18s7.5-4 8.5-12" />
  <circle cx="6.6" cy="15" r="1.3" {...dot} />
  <circle cx="17.4" cy="15" r="1.3" {...dot} />
  <circle cx="12" cy="18" r="1.6" {...dot} />
  <path d="M3.5 21h17" strokeOpacity="0.45" />
</>);

/** Gamma exposure: gamma curve crossing the zero line (flip point). */
export const GammaIcon = createIcon("GammaIcon", <>
  <path d="M3 19.5h18" strokeWidth="1.4" strokeOpacity="0.6" />
  <path d="M3.5 19.5C8 19.5 8 7 12 7s4 12.5 8.5 12.5" />
  <circle cx="12" cy="7" r="1.7" {...dot} />
  <path d="M12 10.5v6" strokeDasharray="1.2 2.2" strokeOpacity="0.55" />
</>);

/** Options flow: streaming bars with leading dots. */
export const FlowIcon = createIcon("FlowIcon", <>
  <path d="M3.5 6h8M3.5 12h12.5M3.5 18h5" />
  <circle cx="15" cy="6" r="1.2" {...dot} />
  <circle cx="19.5" cy="12" r="1.2" {...dot} />
  <circle cx="12.5" cy="18" r="1.2" {...dot} />
  <circle cx="19" cy="6" r="0.8" {...dot} fillOpacity="0.45" />
  <circle cx="19.5" cy="18" r="0.8" {...dot} fillOpacity="0.45" />
</>);

/** FII / DII: two institution pillars (foreign taller, domestic shorter). */
export const FiiDiiIcon = createIcon("FiiDiiIcon", <>
  <rect x="4" y="5" width="6.5" height="15.5" rx="1.8" />
  <path d="M4 9.5h6.5" />
  <rect x="13.5" y="10" width="6.5" height="10.5" rx="1.8" {...soft} />
  <rect x="13.5" y="10" width="6.5" height="10.5" rx="1.8" />
  <path d="M13.5 14h6.5" />
</>);

/** Futures and rollover: calendar with a roll-forward arrow. */
export const FuturesIcon = createIcon("FuturesIcon", <>
  <rect x="3.5" y="4.5" width="13" height="13" rx="2.5" />
  <path d="M3.5 9h13M7.5 3v3M12.5 3v3" />
  <path d="M13 20h2.2a4.8 4.8 0 0 0 4.8-4.8V14" />
  <path d="M18.2 15.6l1.8-1.8 1.8 1.8" />
</>);

/** Strategy builder: payoff line with leg nodes. */
export const StrategyBuilderIcon = createIcon("StrategyBuilderIcon", <>
  <path d="M3.5 9.5h5L12.5 4h8" />
  <circle cx="8.5" cy="9.5" r="1.6" {...dot} />
  <circle cx="12.5" cy="4" r="1.6" {...dot} />
  <path d="M3.5 14.5h7M9 19.5h11.5" strokeWidth="2.6" strokeOpacity="0.35" />
  <path d="M3.5 14.5h7M9 19.5h11.5" />
</>);

/** Optimizer: payoff line with a sparkle. */
export const OptimizerIcon = createIcon("OptimizerIcon", <>
  <path d="M3.5 19h5l4.5-8" />
  <path d="M17 3.5l1 2.8 2.8 1-2.8 1-1 2.8-1-2.8-2.8-1 2.8-1z" {...dot} />
  <path d="M13 14.5h7.5" strokeOpacity="0.55" strokeDasharray="1.2 2.4" />
  <circle cx="13" cy="11" r="1.5" {...dot} />
</>);

/** Backtester: rewind arrow wrapped around a chart line. */
export const BacktestIcon = createIcon("BacktestIcon", <>
  <path d="M3.6 12a8.4 8.4 0 1 0 2.5-6" />
  <path d="M3.5 3.8v4.4h4.4" />
  <path d="M8.5 15l2.8-3.2 2 1.6 3.2-4" />
</>);

/** Calculators: keypad. */
export const CalculatorIcon = createIcon("CalculatorIcon", <>
  <rect x="5" y="3" width="14" height="18" rx="3" />
  <path d="M8.5 7.5h7" />
  <circle cx="9" cy="12.5" r=".95" {...dot} />
  <circle cx="12" cy="12.5" r=".95" {...dot} />
  <circle cx="15" cy="12.5" r=".95" {...dot} />
  <circle cx="9" cy="16.5" r=".95" {...dot} />
  <circle cx="12" cy="16.5" r=".95" {...dot} />
  <circle cx="15" cy="16.5" r=".95" {...dot} />
</>);

/** 1Cliq trade: lightning inside a capsule. */
export const OneCliqIcon = createIcon("OneCliqIcon", <>
  <rect x="2.8" y="6" width="18.4" height="12" rx="6" />
  <path d="M13.2 8.6l-3.6 4h3.6l-2.4 3.8" />
</>);

/** Orders: clipboard ledger with a filled row. */
export const OrdersIcon = createIcon("OrdersIcon", <>
  <rect x="4.5" y="4" width="15" height="17" rx="3" />
  <path d="M8.5 10h7M8.5 13.5h7" />
  <path d="M8.5 17h3.5" />
  <circle cx="15.2" cy="17" r="1.1" {...dot} />
</>);

/** Position tracker: briefcase carrying a live pulse. */
export const PositionsIcon = createIcon("PositionsIcon", <>
  <rect x="3.5" y="7.5" width="17" height="12.5" rx="3" />
  <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5" />
  <path d="M6.5 14h2.5l1.5-2.8 2.2 5.2 1.5-2.4h3.3" />
</>);

/** Paper trading: paper sheet carrying a candle. */
export const PaperTradingIcon = createIcon("PaperTradingIcon", <>
  <path d="M6.5 3.5H14l4.5 4.5v10.5a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 18.5v-12.5A2.5 2.5 0 0 1 6.5 3.5z" />
  <path d="M14 3.5V7a1 1 0 0 0 1 1h3.5" />
  <path d="M10.5 10.8v7.7" />
  <rect x="8.7" y="12.5" width="3.6" height="3.5" rx=".8" {...dot} fillOpacity="0.9" />
  <path d="M15 12v5" strokeOpacity="0.55" />
</>);

/** Trade journal: notebook with a trend line. */
export const JournalIcon = createIcon("JournalIcon", <>
  <rect x="5" y="3.5" width="14.5" height="17" rx="2.8" />
  <path d="M9.2 3.5v17" />
  <path d="M12.5 15.5l2-2.6 1.8 1.5 2-3.2" strokeWidth="1.5" />
  <path d="M12.5 8h4" />
  <path d="M2.8 8h2.4M2.8 12h2.4M2.8 16h2.4" strokeOpacity="0.6" />
</>);

/** Stock portfolio: a pie with one slice pulled out. */
export const StockPortfolioIcon = createIcon("StockPortfolioIcon", <>
  <path d="M10.8 5.2a7.8 7.8 0 1 0 8 8h-8z" />
  <path d="M14 3.5a6.6 6.6 0 0 1 6.5 6.5H14z" />
</>);

/** Portfolio reports: a sheet with bars. */
export const PortfolioReportsIcon = createIcon("PortfolioReportsIcon", <>
  <path d="M6.5 3.5H14l4.5 4.5v10.5a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 18.5V6a2.5 2.5 0 0 1 2.5-2.5z" />
  <path d="M8 17v-3M11.2 17v-6M14.4 17v-4.2" />
</>);

/** Stock journal: a notebook with a pen. */
export const StockJournalIcon = createIcon("StockJournalIcon", <>
  <path d="M18.5 11V6A2.5 2.5 0 0 0 16 3.5H7.5A2.5 2.5 0 0 0 5 6v12a2.5 2.5 0 0 0 2.5 2.5H11" />
  <path d="M8.8 8h6M8.8 11.5h3.6" />
  <path d="M13.8 20.5l.5-2.6 5-5a1.45 1.45 0 0 1 2.1 2.1l-5 5z" />
</>);

/** Alerts: bell with pulse arcs. */
export const AlertsIcon = createIcon("AlertsIcon", <>
  <path d="M6.6 17.5V11a5.4 5.4 0 0 1 10.8 0v6.5l1.5 2H5.1z" />
  <path d="M10 22a2 2 0 0 0 4 0" transform="translate(0 -1)" />
  <path d="M3.3 10c0-2 .6-3.6 1.8-5M20.7 10c0-2-.6-3.6-1.8-5" strokeOpacity="0.55" />
</>);

/** Learn: graduation cap. */
export const LearnIcon = createIcon("LearnIcon", <>
  <path d="M2.5 9.5L12 5l9.5 4.5L12 14z" />
  <path d="M6.5 11.8v4.2c0 1.5 2.5 3 5.5 3s5.5-1.5 5.5-3v-4.2" />
  <path d="M21.5 9.5v5.5" />
</>);

/** Lesson: open book. */
export const LessonIcon = createIcon("LessonIcon", <>
  <path d="M12 6.5c-1.5-1.5-4-2-8-2v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2z" />
  <path d="M12 6.5v13" />
</>);

/** Ecosystem: connected nodes. */
export const EcosystemIcon = createIcon("EcosystemIcon", <>
  <path d="M9.2 6.5h5.6M7.6 8.8l3.3 6.4M16.4 8.8l-3.3 6.4" strokeOpacity="0.55" />
  <circle cx="6.5" cy="6.5" r="2.7" />
  <circle cx="17.5" cy="6.5" r="2.7" />
  <circle cx="12" cy="17.5" r="2.7" {...soft} />
  <circle cx="12" cy="17.5" r="2.7" />
</>);

/** Settings: tuning sliders. */
export const SettingsIcon = createIcon("SettingsIcon", <>
  <path d="M4 7h8.5M17.5 7H20M4 12h2.5M11.5 12H20M4 17h9M18 17h2" />
  <circle cx="15" cy="7" r="2.5" />
  <circle cx="9" cy="12" r="2.5" />
  <circle cx="15.5" cy="17" r="2.5" />
</>);

/** Fallback: forward arrow. */
export const ArrowIcon = createIcon("ArrowIcon", <>
  <path d="M4.5 12h15M13.5 6l6 6-6 6" />
</>);

/** Stock scanner: rising candles under a scan line. */
export const StockScannerIcon = createIcon("StockScannerIcon", <>
  <path d="M6 9v10M12 6.5V17M18 4.5v10" />
  <rect x="4.5" y="11.5" width="3" height="5" rx="1" />
  <rect x="10.5" y="9" width="3" height="5" rx="1" />
  <rect x="16.5" y="6.5" width="3" height="5" rx="1" />
  <path d="M3.5 21h17" {...soft} />
</>);

/** Intraday scanner: price breaking up through a level. */
export const IntradayScannerIcon = createIcon("IntradayScannerIcon", <>
  <path d="M3.5 17.5l4-3 3 2 4-6.5 5.5-5" />
  <path d="M15.5 5H20v4.5" />
  <path d="M3.5 11h7M3.5 21h17" {...soft} />
</>);

/** Sector rotation: two arrows around a centre. */
export const SectorRotationIcon = createIcon("SectorRotationIcon", <>
  <path d="M4.5 12a7.5 7.5 0 0 1 13-5.1" />
  <path d="M18 3.5V7h-3.5" />
  <path d="M19.5 12a7.5 7.5 0 0 1-13 5.1" />
  <path d="M6 20.5V17h3.5" />
  <circle cx="12" cy="12" r="1.6" {...soft} />
</>);

/** Smart money: a broken level above the block it left from. */
export const SmartMoneyIcon = createIcon("SmartMoneyIcon", <>
  <rect x="3.5" y="14.5" width="6" height="5" rx="1.2" />
  <path d="M9.5 15.5l3.5-6 3 2.5 4-7" />
  <path d="M3.5 8.5h17" {...soft} />
</>);

/** Sector map: bubbles over and under the index line. */
export const SectorMapIcon = createIcon("SectorMapIcon", <>
  <circle cx="7" cy="7.5" r="3.5" />
  <circle cx="16.5" cy="9" r="2.5" />
  <circle cx="13" cy="17.5" r="3" />
  <path d="M3.5 13.5h17" {...soft} />
</>);

/** Swing lab: a price swing with its entry and exit. */
export const SwingIcon = createIcon("SwingIcon", <>
  <path d="M5 16.5c3 0 3-9 7-9s4 6.5 7 0" />
  <circle cx="5" cy="16.5" r="1.6" />
  <circle cx="19" cy="7.5" r="1.6" />
  <path d="M3.5 21h17" {...soft} />
</>);

/** Chart patterns: a cup with its handle under the line it has to break. */
export const ChartPatternsIcon = createIcon("ChartPatternsIcon", <>
  <path d="M4 8c0 6 2 9 5.5 9S15 14 15 8c1 2.5 2 3.5 3 3.5s2-1.5 2.5-4" />
  <path d="M3.5 5h17" {...soft} />
</>);

/** Strategy screener: a funnel of setups with the one that passed. */
export const StrategyScreenerIcon = createIcon("StrategyScreenerIcon", <>
  <path d="M4 5h16l-6 7v6.5l-4-2V12z" />
  <path d="M17 17l1.6 1.6 2.9-3.4" {...soft} />
</>);

/** Forex: two coins changing places. */
export const ForexIcon = createIcon("ForexIcon", <>
  <circle cx="8" cy="9" r="4.5" />
  <circle cx="16" cy="15" r="4.5" />
  <path d="M15 5.5h4.5V10M9 18.5H4.5V14" {...soft} />
</>);

/** Forex screener: candles picked out by a lens. */
export const ForexScreenerIcon = createIcon("ForexScreenerIcon", <>
  <path d="M5 5v12M10 8v6" />
  <path d="M3.5 8h3v6h-3zM8.5 10h3v2h-3z" />
  <circle cx="16" cy="14" r="3.5" />
  <path d="M18.6 16.6l2.4 2.4" />
</>);

/** Forex ICT tracker: a price path that turns at a marked zone. */
export const ForexIctIcon = createIcon("ForexIctIcon", <>
  <rect x="3.5" y="14" width="17" height="5" rx="1" {...soft} />
  <path d="M3.5 14h17M3.5 19h17" />
  <path d="M4 6l5 9 4-6 3 3 4-7" />
</>);

/** Service health: pulse line inside a rounded monitor. */
export const ServiceHealthIcon = createIcon("ServiceHealthIcon", <>
  <rect x="3.5" y="4.5" width="17" height="15" rx="3" {...soft} />
  <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
  <path d="M6.5 12h3l1.7-3.5 2.4 7 1.7-3.5h2.2" />
</>);

/** Forex calendar: a month sheet with a coin on it. */
export const ForexCalendarIcon = createIcon("ForexCalendarIcon", <>
  <path d="M4 6.5h16V20H4zM4 10h16M8 4v4M16 4v4" />
  <circle cx="12" cy="15" r="2.5" {...soft} />
</>);

/** Sector performance: a table with rows of different strength. */
export const SectorPerformanceIcon = createIcon("SectorPerformanceIcon", <>
  <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
  <path d="M3.5 9.5h17M3.5 14.5h17M9 4.5v15" />
  <path d="M12 12h5M12 17h3" {...soft} />
</>);

/** AI news scanner: a newspaper with a spark. */
export const NewsScannerIcon = createIcon("NewsScannerIcon", <>
  <path d="M13 4.5H4v15h16V12" />
  <path d="M7 12h6M7 15.5h10" />
  <path d="M18 3l1.1 2.9L22 7l-2.9 1.1L18 11l-1.1-2.9L14 7l2.9-1.1z" {...soft} />
</>);

/** Telegram bots: a paper plane. */
export const TelegramBotsIcon = createIcon("TelegramBotsIcon", <>
  <path d="M20.5 4L3.5 11l6 2.5L12 20z" />
  <path d="M20.5 4l-11 9.5" {...soft} />
</>);

/** Strategies: a rule list with its checks. */
export const StrategiesIcon = createIcon("StrategiesIcon", <>
  <path d="M11 6.5h9M11 12h9M11 17.5h9" />
  <path d="M4 6.5l1.5 1.5L8 5M4 12l1.5 1.5L8 10.5M4 17.5L5.5 19 8 16" {...soft} />
</>);
