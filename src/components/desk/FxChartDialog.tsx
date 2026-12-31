import { useEffect, useMemo, useState } from "react";
import { num, pct } from "@/components/stockScan/format";
import { Levels } from "@/components/swing/ChartPanels";
import { SmartChart, type Layer, type Layers } from "@/components/swing/SmartChart";
import { TradeMoney } from "@/components/desk/SizeCells";
import { PairPerformance } from "@/components/desk/PairPerformance";
import { LabState } from "@/components/swing/parts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDesk, type FxChartTf, type FxTrades } from "@/lib/desk/api";
import { dollars, pipText, tradeWords, useLots } from "@/lib/desk/lots";
import { CHART_TFS, OLD, clock, useFxChart, when } from "./useFxChart";
import type { LabChart, Trade, TradesAnswer } from "@/lib/swing/api";
import { hasSessions, sessionHours, sessionSpans, useSessions } from "@/lib/desk/sessions";
import { AverageKey } from "@/components/chart/AverageKey";
import { useAverages } from "@/components/chart/useAverages";
import { useStudies } from "@/components/chart/studyLayer";
import { STUDIES } from "@/lib/chart/studies";
import { cn } from "@/lib/utils";
import "@/components/swing/smart-money.css";

const LAYERS: [Layer, string][] = [
  ["ob", "Order block"],
  ["fvg", "Fair value gaps"],
  ["sd", "Supply and demand"],
  ["structure", "Structure"],
  ["liquidity", "Liquidity"],
  ["range", "Premium and discount"],
  ["vwap", "VWAP"],
  ["trades", "Trades"],
];
export const FX_TFS = [
  { value: "15m", label: "15m" },
  { value: "60m", label: "1H" },
  { value: "4h", label: "4H" },
] as const;

export interface FxOpen {
  sym: string;
  tf: FxChartTf;
  strat?: string;
}

/** The smart-money chart of a pair, with one strategy's trades on it. */
export function FxChartDialog({ open, strategies, onClose }: { open: FxOpen | null; strategies: readonly string[]; onClose: () => void }) {
  const [tf, setTf] = useState<FxChartTf | "1d">("60m");
  const [strat, setStrat] = useState("");
  const [studies, toggleStudy] = useStudies();
  const [sessionsOn, toggleSessions] = useSessions();
  const [full, setFull] = useState(false);
  const [off, setOff] = useState<Layer[]>(["sd", "range"]);
  const [hot, setHot] = useState<Trade | null>(null);
  const [goTo, setGoTo] = useState<Trade | null>(null);
  useEffect(() => {
    if (!open) return;
    setTf(open.tf);
    setStrat(open.strat ?? "");
    setGoTo(null);
    setFull(false);
  }, [open]);
  const sym = open?.sym;
  const { q, d, tick, bar, price, moving, every } = useFxChart(sym, tf);
  const t = useDesk<FxTrades>("fx/trades", { sym, tf, strat }, { enabled: !!sym && !!strat && tf !== "1d", every });
  const layers = useMemo(() => Object.fromEntries(LAYERS.map(([k]) => [k, !off.includes(k)])) as Layers, [off]);
  const sessions = useMemo(() => (sessionsOn && d && hasSessions(d.tf) ? sessionSpans(d.candles) : undefined), [sessionsOn, d]);
  const trades = strat && tf !== "1d" ? t.data : undefined;
  const averages = useAverages("intraday", strat && tf !== "1d" ? strat : undefined);
  const s = trades?.summary;
  const cash = trades?.cash;
  const lots = useLots();
  const pip = d?.pip;
  const pipUsd = d?.pip_usd ?? null;
  const words = useMemo(() => (pip ? tradeWords({ pip, pip_usd: pipUsd }, lots) : undefined), [pip, pipUsd, lots]);
  const live = trades?.trades.filter((x) => x.status !== "CLOSED") ?? [];
  const first = d?.candles[0]?.time ?? 0;
  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent 
        onEscapeKeyDown={(e) => {
          if (!full) return;
          e.preventDefault();
          setFull(false);
        }}
        className={cn("ml window block max-h-[94dvh] max-w-[1240px] overflow-hidden p-0 sm:top-[3dvh] sm:max-h-[94dvh]", full && "full")}
      >
        <div className="box">
          <div className="mh">
            <div>
              <DialogTitle asChild>
                <h2>{sym}</h2>
              </DialogTitle>
              <DialogDescription className="muted">
                {d ? (
                  <>
                    {price?.toFixed(d.digits)} · {price && d.prev ? pct((price / d.prev - 1) * 100) : ""} since the last New York close · times in IST
                    {d.meta.asOf ? ` · candles from ${clock(d.meta.asOf)}${d.meta.reason ? `; ${OLD[d.meta.reason] ?? "they are not refreshing"}` : ""}` : ""}
                    {tick ? (
                      <span className="block">
                        <b className={moving ? "up" : undefined}>{moving ? "Live" : "No new prices: the market is quiet or closed"}</b> · sell {tick.bid.toFixed(d.digits)}, buy {tick.ask.toFixed(d.digits)}
                        {tick.at ? ` · last price ${when(tick.at)}` : ""}
                      </span>
                    ) : null}
                  </>
                ) : (
                  "Loading"
                )}
              </DialogDescription>
            </div>
          </div>
          <div className="bars">
            <div className="grp" role="group" aria-label="Candle length">
              {CHART_TFS.map((x) => (
                <button key={x.value} type="button" className={cn("btn", x.value === tf && "on")} aria-pressed={x.value === tf} onClick={() => setTf(x.value)}>
                  {x.label}
                </button>
              ))}
            </div>
            <div className="grp" role="group" aria-label="Layers on the chart">
              {LAYERS.map(([k, label]) => (
                <button key={k} type="button" className={cn("btn", layers[k] && "on")} aria-pressed={layers[k]} onClick={() => setOff((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]))}>
                  {label}
                </button>
              ))}
              <button type="button" className={cn("btn", sessionsOn && hasSessions(tf) && "on")} aria-pressed={sessionsOn && hasSessions(tf)} disabled={!hasSessions(tf)} title={hasSessions(tf) ? sessionHours(Date.now() / 1000) : "Shown on candles up to 1 hour"} onClick={toggleSessions}>
                Sessions
              </button>
            </div>
            <div className="grp" role="group" aria-label="Indicators">
              <AverageKey averages={averages} />
              {STUDIES.filter((s) => s.key !== "vwap" && !(averages.length && s.key.startsWith("ema"))).map((s) => (
                <button key={s.key} type="button" className={cn("btn", studies[s.key] && "on")} aria-pressed={studies[s.key]} title={s.title} onClick={() => toggleStudy(s.key)}>
                  {s.label}
                </button>
              ))}
            </div>
            <button type="button" className={cn("btn", full && "on")} aria-pressed={full} onClick={() => setFull(!full)}>
              Full window
            </button>
            <span className="tctl">
              <select aria-label="Strategy whose trades are drawn" value={strat} onChange={(e) => setStrat(e.target.value)} disabled={tf === "1d"}>
                <option value="">No strategy</option>
                {strategies.map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </span>
          </div>
          <div className="mg">
            <div style={{ minWidth: 0 }}>
              <div className="mcw">
                {d ? (
                  <SmartChart data={d as unknown as LabChart} digits={d.digits} layers={layers} all={false} trades={(trades as TradesAnswer | undefined) ?? null} hot={hot} live={bar} goTo={goTo} studies={studies} averages={averages} sessions={sessions} words={words} />
                ) : (
                  <div className="wait">
                    <LabState label="Chart" error={q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
                  </div>
                )}
              </div>
              {d && live.length ? (
                <ul className="mt-2 text-body-sm" aria-label="Running trades">
                  {live.map((x) => (
                    <li key={`${x.t_in}-${x.side}`}>
                      <b className={x.side > 0 ? "up" : "down"}>{x.side > 0 ? "Buy" : "Sell"}</b> {x.p_in.toFixed(d.digits)} · <TradeMoney t={x} v={d} digits={d.digits} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div>
              {strat && tf !== "1d" ? (
                <div className="tpanel">
                  <div className="tt">
                    <span>{strat}</span>
                    <span>{num(lots)} lots, after spread</span>
                  </div>
                  {s ? (
                    <div className="ts">
                      {(
                        [
                          ["Trades", String(s.n)],
                          ["Win rate", s.win === null ? "–" : `${s.win}%`],
                          ["Total", cash ? dollars(cash.net * lots) : "–"],
                          ["Average", cash && s.n ? dollars((cash.net * lots) / s.n) : "–"],
                          ["Profit factor", cash?.pf == null ? "–" : String(cash.pf)],
                          ["Worst fall", cash ? dollars(-cash.dd * lots) : "–"],
                        ] as const
                      ).map(([k, v]) => (
                        <div key={k}>
                          {k}
                          <b>{v}</b>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="muted">{t.error ? t.error.message : "Loading trades…"}</div>
                  )}
                  <div className="tl" role="group" aria-label="Trades, newest first" onMouseLeave={() => setHot(null)}>
                    {[...(trades?.trades ?? [])].reverse().map((x) => (
                      <button key={`${x.t_in}-${x.side}`} type="button" className={cn("tr", x.status !== "CLOSED" && "live")} disabled={x.t_in < first} onMouseEnter={() => setHot(x)} onFocus={() => setHot(x)} onBlur={() => setHot(null)} onClick={() => setGoTo(x)}>
                        <span>
                          {when(x.t_in)} <b className={x.side > 0 ? "up" : "down"}>{x.side > 0 ? "Buy" : "Sell"}</b>
                        </span>
                        <span>{x.status === "CLOSED" ? <b className={(x.R ?? 0) > 0 ? "up" : "down"} title={x.pips === undefined ? undefined : pipText(x.pips)}>{dollars((x.usd ?? 0) * lots)}</b> : <b>{x.status === "SIGNAL" ? "New signal" : "Open"}</b>}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {d ? <Levels read={d.read} /> : null}
            </div>
          </div>
          {sym && d && tf !== "1d" ? <PairPerformance sym={sym} tf={tf} strat={strat} onPick={setStrat} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
