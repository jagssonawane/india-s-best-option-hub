/** One stock or index as Market Lab's pop-up shows it: chart, today's events, research note, levels and trades. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ENGINE_OFF, useLab, type BreakTf, type Candle, type LabChart, type LabMeta, type LabTf, type Quote, type Research, type Shapes, type SmLive, type SwingLab, type Trade, type TradesAnswer } from "@/lib/swing/api";
import { CROSS_15, CROSS_EXITS, INTRADAY_EXITS, applyQuote, isIndex } from "@/lib/swing/calc";
import { formatDateIST } from "@/lib/options";
import { cn } from "@/lib/utils";
import { num, pct } from "@/components/stockScan/format";
import { AverageKey } from "@/components/chart/AverageKey";
import { useAverages } from "@/components/chart/useAverages";
import { useStudies } from "@/components/chart/studyLayer";
import { STUDIES } from "@/lib/chart/studies";
import { Levels, Trades } from "./ChartPanels";
import { ResearchNote } from "./ResearchNote";
import { PATTERN_FLAGS, shownPatterns } from "./chartLevels";
import { SmartChart, type Layer, type Layers } from "./SmartChart";
import { LabState } from "./parts";
import { daysAgo, signed } from "./shapeSignal";
import { pc } from "./stage";
import "./smart-money.css";

const TFS: [LabTf, string][] = [
  ["1m", "1m"],
  ["5m", "5m"],
  ["15m", "15m"],
  ["60m", "1H"],
  ["1d", "1D"],
];
const LAYERS: [Layer, string][] = [
  ["ob", "Order block"],
  ["fvg", "Fair value gaps"],
  ["sd", "Supply and demand"],
  ["structure", "Structure"],
  ["liquidity", "Liquidity"],
  ["range", "Premium and discount"],
  ["vwap", "VWAP"],
  ["sr", "Support and resistance"],
  ["patterns", "Candle patterns"],
  ["trades", "Trades"],
];

/** Off until the reader turns them on, so that the chart stays readable. The choice is remembered. */
const OPTIONAL: Layer[] = ["sd", "range", "sr", "patterns"];
const OFF_KEY = "mc_chart_layers_off_v2";
const OLD_KEY = "mc_chart_layers_off_v1"; // from before the layers "sd" and "range"
function readOff(): Layer[] {
  try {
    const old = localStorage.getItem(OLD_KEY);
    const saved = JSON.parse(localStorage.getItem(OFF_KEY) ?? (old && JSON.stringify([...(JSON.parse(old) as string[]), "sd", "range"])) ?? "null") as unknown;
    return Array.isArray(saved) ? LAYERS.map(([k]) => k).filter((k) => saved.includes(k)) : OPTIONAL;
  } catch {
    return OPTIONAL;
  }
}

/** The swing system whose trades are drawn when no strategy is chosen. */
const SYSTEM = "VCP tightening break";

/** What the reader chose; a missing choice means the default. */
export interface View {
  tf?: string;
  trades?: boolean;
  strat?: string;
  exit?: string;
  /** The chart pattern to draw, as in ChartOptions. */
  shape?: string;
}

function Source({ meta }: { meta?: LabMeta }) {
  if (!meta) return null;
  const at = meta.asOf === null ? null : new Date(typeof meta.asOf === "number" ? meta.asOf * 1000 : meta.asOf);
  const day = meta.state === "eod" ? ({ day: "numeric", month: "short" } as const) : {};
  return (
    <span className={cn("src", meta.stale ? "off" : meta.state)} title={[meta.source, meta.reason].filter(Boolean).join(" · ")}>
      <i />
      <b>{meta.stale ? "Last saved" : { live: "Live", delayed: "Delayed", eod: "End of day" }[meta.state]}</b>
      {at ? ` · ${at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...day, hour: "2-digit", minute: "2-digit", hour12: false })} IST` : ""}
    </span>
  );
}

export interface ChartViewProps {
  symbol: string;
  onSymbol: (symbol: string) => void;
  view: View;
  onView: (change: View) => void;
  /** The Smart money list, for the stock's sector and rank. */
  board?: SmLive;
  /** The heading around the symbol: a dialog needs its own. */
  title: ReactNode;
  full: boolean;
  onFull: (full: boolean) => void;
}

export function ChartView({ symbol, onSymbol, view, onView, board, title, full, onFull }: ChartViewProps) {
  const index = isIndex(symbol);
  const tf: LabTf = TFS.find(([k]) => k === view.tf)?.[0] ?? (index ? "5m" : "1d");
  const trades = !!view.trades;
  const [off, setOff] = useState(readOff);
  const toggle = (k: Layer) => {
    const next = off.includes(k) ? off.filter((x) => x !== k) : [...off, k];
    setOff(next);
    try {
      localStorage.setItem(OFF_KEY, JSON.stringify(next));
    } catch {
      /* blocked storage */
    }
  };
  const [studies, toggleStudy] = useStudies();
  const [all, setAll] = useState(false);
  const layers = useMemo(() => Object.fromEntries(LAYERS.map(([k]) => [k, k === "trades" ? trades : !off.includes(k)])) as Layers, [off, trades]);

  const chart = useLab<LabChart>("sm/chart", { sym: symbol, tf }, { every: 60_000 });
  const quote = useLab<Quote>("sm/quote", { sym: symbol }, { every: 3000 });
  const lab = useLab<SwingLab>("lab/swing", undefined, { enabled: trades && !index });
  const summary = useLab<{ list: string[] }>("lab/summary", undefined, { enabled: trades && index });
  const answer = useLab<TradesAnswer>("lab/trades", { sym: symbol, tf, strat: view.strat, exit: view.exit }, { enabled: trades, every: 60_000 });
  const shapes = useLab<Shapes>("lab/shapes", undefined, { enabled: !!view.shape });
  const [shapeTf, kind, side] = (view.shape ?? "").split(":");
  const shape = (kind === "candle" ? shapes.data?.candles : shapes.data?.tf)?.[shapeTf as BreakTf]?.find((s) => s.sym === symbol && s.kind === kind && String(s.side) === side) ?? null;
  const note = useLab<Research>("research", { sym: symbol }, { enabled: !index });

  // The forming candle belongs to the candles it was made from: on another length or stock it would be a wrong one.
  const [forming, setForming] = useState<{ of: LabChart; candle: Candle | null } | null>(null);
  const live = forming && forming.of === chart.data ? forming.candle : null;
  const [hot, setHot] = useState<Trade | null>(null);
  const [goTo, setGoTo] = useState<Trade | null>(null);
  useEffect(() => {
    setHot(null);
    setGoTo(null);
  }, [chart.data, symbol, tf]);
  useEffect(() => {
    const of = chart.data;
    if (!of?.candles.length || !quote.data) return;
    const q = quote.data;
    setForming((f) => ({ of, candle: applyQuote(f?.of === of && f.candle ? [...of.candles, f.candle] : of.candles, q, tf) }));
  }, [quote.data, chart.data, tf]);

  const d = chart.data;
  const stock = board?.stocks.find((s) => s.sym === symbol);
  const price = quote.data?.ltp ?? d?.ltp ?? stock?.ltp ?? null;
  const prev = quote.data?.prev ?? d?.prev ?? null;
  const change = price !== null && prev ? (price / prev - 1) * 100 : (stock?.pct ?? null);
  const tone = (change ?? 0) >= 0 ? "up" : "down";
  const strategies = (index ? summary.data?.list : lab.data?.list) ?? [];
  // A name that is not in the list has no trades to draw: the engine then answers with its own system.
  const strat = trades && !index && (!view.strat || (view.strat !== CROSS_15 && lab.data && !lab.data.list.includes(view.strat))) ? SYSTEM : view.strat;
  // Averages of other candles than the rule's own would be other lines.
  const own = index ? tf !== "1d" : strat === CROSS_15 ? tf === "15m" : tf === "1d";
  const averages = useAverages(index || strat === CROSS_15 ? "intraday" : "swing", own ? strat : undefined);
  const exits = index ? INTRADAY_EXITS : strat === CROSS_15 ? CROSS_EXITS : (lab.data?.exits ?? {});
  // The 15-minute rule has its own candles and exits.
  const pick = (s?: string) => onView({ strat: s, ...(!index && (s === CROSS_15 || strat === CROSS_15) ? { tf: s === CROSS_15 ? "15m" : "1d", exit: undefined } : {}) });

  return (
    <div className={cn("box", tone === "down" && "neg")}>
      <div className="mh">
        <div>
          {title}
          <div className="muted">
            {stock ? `${stock.sector} · ${stock.side === "bull" ? "bullish" : "bearish"} #${stock.rank} of ${board?.[stock.side].length}` : index ? "Index" : ""}
          </div>
        </div>
        <Source meta={d?.meta} />
      </div>
      <div style={{ fontSize: 15, fontWeight: 600 }}>
        {price === null ? "–" : `₹${price.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`} · <span className={tone}>{pc(change)}</span>
      </div>
      <div className="bars">
        <div className="grp" role="group" aria-label="Candle length">
          {TFS.map(([k, label]) => (
            <button key={k} type="button" className={cn("btn", k === tf && "on")} aria-pressed={k === tf} onClick={() => onView({ tf: k })}>
              {label}
            </button>
          ))}
        </div>
        <div className="grp" role="group" aria-label="Layers on the chart">
          {LAYERS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={cn("btn", layers[k] && "on")}
              aria-pressed={layers[k]}
              onClick={() => (k === "trades" ? onView({ trades: !trades }) : toggle(k))}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="grp" role="group" aria-label="Indicators">
          <AverageKey averages={averages} />
          {STUDIES.filter((s) => s.key !== "vwap" && !(averages.length && s.key.startsWith("ema"))).map((s) => (
            <button key={s.key} type="button" className={cn("btn", studies[s.key] && "on")} aria-pressed={studies[s.key]} title={s.title} onClick={() => toggleStudy(s.key)}>
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" className={cn("btn", all && "on")} aria-pressed={all} onClick={() => setAll(!all)} title="Off: the two nearest zones on each side of the price and the last six breaks of structure">
          All levels
        </button>
        <button type="button" className={cn("btn", full && "on")} aria-pressed={full} onClick={() => onFull(!full)}>
          Full window
        </button>
        {trades ? (
          <span className="tctl">
            <select aria-label="Strategy whose trades are drawn" value={view.strat ?? ""} onChange={(e) => pick(e.target.value || undefined)}>
              <option value="">{index ? "★ Nifty intraday · Index ORB" : "★ Swing system · VCP"}</option>
              {index ? null : <option value={CROSS_15}>15 minutes · {CROSS_15}</option>}
              {strategies.map((s) => (
                <option key={s} value={s}>
                  {index ? "Intraday" : "Swing"} · {s}
                </option>
              ))}
            </select>
            <select aria-label="Exit rule" value={view.exit ?? ""} onChange={(e) => onView({ exit: e.target.value || undefined })}>
              <option value="">Default exit</option>
              {Object.entries(exits).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </span>
        ) : null}
      </div>
      <div className="mg">
        <div style={{ minWidth: 0 }}>
          <div className="mcw">
            {d ? (
              <SmartChart data={d} layers={layers} all={all} trades={answer.data ?? null} hot={hot} live={live} goTo={goTo} shape={shape} studies={studies} averages={averages} />
            ) : (
              <div className="wait">
                {chart.error ? (
                  <LabState label="Chart" error={chart.error} onRetry={() => void chart.refetch()} />
                ) : (
                  <span className="rp-load" role="status">
                    <span className="rp-spin" /> Loading the chart…
                  </span>
                )}
              </div>
            )}
          </div>
          {shape ? (
            <div className="evs">
              <span className={shape.side > 0 ? "up" : "down"}>{shape.name}</span>
              <span>
                found on {{ "1d": "daily", "1w": "weekly", "1M": "monthly" }[shapeTf]} candles{tf === "1d" ? "" : ". Choose 1D to see it drawn"}
              </span>
              {shape.signal ? (
                <span>
                  Signal ₹{num(shape.signal)} on {formatDateIST(shape.signal_day!)}, {daysAgo(shape.signal_days!)}
                </span>
              ) : (
                <span>No signal yet: {shape.kind === "candle" ? "confirms at" : "the line is at"} ₹{num(shape.line)}</span>
              )}
              {shape.signal && price !== null ? (
                <span>
                  Since the signal <b className={price === shape.signal ? undefined : (price - shape.signal) * shape.side > 0 ? "up" : "down"}>{signed(price - shape.signal)} ({pct((price / shape.signal - 1) * 100)})</b>
                </span>
              ) : null}
            </div>
          ) : null}
          {d?.read ? (
            <div className="evs">
              <span className="muted" style={{ border: "none", paddingLeft: 0 }}>
                Today
              </span>
              {d.read.events.map((e) => (
                <span key={`${e.time} ${e.text}`}>
                  {e.time} {e.text}
                </span>
              ))}
            </div>
          ) : null}
          {d && layers.patterns ? (
            <div className="evs" role="group" aria-label="Candle patterns">
              <span className="muted" style={{ border: "none", paddingLeft: 0 }}>
                Patterns
              </span>
              {[...shownPatterns(d.signs?.patterns ?? [], false)].reverse().map((p) => (
                <span key={p.time} className={p.side > 0 ? "up" : "down"}>
                  {PATTERN_FLAGS[p.name]} {p.name}, {new Date(p.time * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", ...(tf === "1d" ? {} : { hour: "2-digit", minute: "2-digit", hour12: false }) })}
                </span>
              ))}
              {d.signs?.patterns.length ? null : <span>none in these candles</span>}
            </div>
          ) : null}
          {index ? null : (
            <div className="rpt">
              {note.data ? (
                <ResearchNote r={note.data} onPeer={onSymbol} />
              ) : (
                <div className="rp">
                  {note.error ? (
                    <div className="muted">{note.error.message === ENGINE_OFF ? "The swing engine is not running." : note.error.message}</div>
                  ) : (
                    <div className="rp-load" role="status">
                      <span className="rp-spin" />
                      <span>
                        Building the research note for <b>{symbol}</b> from NSE filings… (first time takes up to 20 s)
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <div>
          <div className="tpanel">
            {!trades ? (
              <>
                <div className="tt">
                  <span>{index ? "Nifty intraday" : "Swing system"}</span>
                  <span>off</span>
                </div>
                <button type="button" className="ton" onClick={() => onView({ trades: true })}>
                  ▶ Show {index ? "intraday" : "swing"} trades &amp; risk:reward
                </button>
              </>
            ) : answer.data ? (
              <Trades answer={answer.data} from={d?.candles[0]?.time ?? 0} onHover={setHot} onPick={setGoTo} />
            ) : (
              <div className="muted">{answer.error ? answer.error.message : "Loading trades…"}</div>
            )}
          </div>
          {d ? <Levels read={d.read} daily={d.tf === "1d"} signs={layers.sr ? d.signs : undefined} /> : <div className="lv muted">{chart.error ? "" : "Loading…"}</div>}
        </div>
      </div>
      <div className="note">
        OB: order block, the last opposite candle before a strong move out of a quiet range · breaker: one that price closed through, now working the other way · FVG: fair value gap, prices skipped in a fast move up (↑) or down (↓); it goes once a candle closes inside it or price has filled it ·
        paler: price has been there · BOS: break of structure, the trend goes on · CHoCH: it may turn; with a +, the old trend had already failed to go further · PDH, PWH, PMH: high of the previous day, week, month (L: low) · EQH, EQL: equal highs or
        lows · BSL, SSL: a swing whose stops are still waiting · Sweep, Grab: they were run and price closed back · CISD: it then closed through the candles that ran them · SMT: a related market did not follow. None of these is a signal by itself: in our tests of shares and currency pairs each lost money after costs or earned no more than a random entry with the same stop.
      </div>
      {layers.patterns ? (
        <div className="note">
          A pattern is not a reason to buy or sell by itself: on daily candles since 2015, stocks did no better than the average stock in the 10 days after any of them.
        </div>
      ) : null}
      <div className="note">Scroll or pinch to zoom · drag to move · switch each layer above · the last candle updates every 3 seconds in trading hours, until you close the chart.</div>
    </div>
  );
}
