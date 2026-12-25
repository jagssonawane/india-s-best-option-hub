import { useEffect, useMemo, useState } from "react";
import { pct } from "@/components/stockScan/format";
import { Levels } from "@/components/swing/ChartPanels";
import { SmartChart, type Layer, type Layers } from "@/components/swing/SmartChart";
import { PairPerformance } from "@/components/desk/PairPerformance";
import { LabState } from "@/components/swing/parts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useDesk, type FxChart, type FxChartTf, type FxLive, type FxTf, type FxTrades } from "@/lib/desk/api";
import type { LabChart, Trade, TradesAnswer } from "@/lib/swing/api";
import { useStudies } from "@/components/chart/studyLayer";
import { STUDIES } from "@/lib/chart/studies";
import { cn } from "@/lib/utils";
import "@/components/swing/smart-money.css";

const LAYERS: [Layer, string][] = [
  ["ob", "Order block"],
  ["fvg", "Fair value gaps"],
  ["structure", "Structure"],
  ["liquidity", "Liquidity"],
  ["vwap", "VWAP"],
  ["trades", "Trades"],
];
export const FX_TFS = [
  { value: "15m", label: "15m" },
  { value: "60m", label: "1H" },
  { value: "4h", label: "4H" },
] as const;
const CHART_TFS = [{ value: "1m", label: "1m" }, { value: "5m", label: "5m" }, ...FX_TFS, { value: "1d", label: "D" }] as const;
const clock = (t: number | string) => new Date(Number(t) * 1000).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false });
const OLD: Record<string, string> = {
  "mt5-closed": "MetaTrader is closed, so they are not refreshing",
  "mt5-not-set-up": "the MetaTrader reader is not installed, so they are not refreshing",
  "mt5-no-answer": "MetaTrader is not answering, trying again",
};
const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });

export interface FxOpen {
  sym: string;
  tf: FxTf;
  strat?: string;
}

/** The smart-money chart of a pair, with one strategy's trades on it. */
export function FxChartDialog({ open, strategies, onClose }: { open: FxOpen | null; strategies: readonly string[]; onClose: () => void }) {
  const [tf, setTf] = useState<FxChartTf | "1d">("60m");
  const [strat, setStrat] = useState("");
  const [studies, toggleStudy] = useStudies();
  const [full, setFull] = useState(false);
  const [off, setOff] = useState<Layer[]>([]);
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
  // Each refresh copies this pair's candles again and reads its order blocks, gaps and structure from them.
  const every = tf === "1m" ? 10_000 : 30_000;
  const q = useDesk<FxChart>("fx/chart", { sym, tf }, { enabled: !!sym, every });
  const t = useDesk<FxTrades>("fx/trades", { sym, tf, strat }, { enabled: !!sym && !!strat && tf !== "1d", every });
  const layers = useMemo(() => Object.fromEntries(LAYERS.map(([k]) => [k, !off.includes(k)])) as Layers, [off]);
  const d = q.data;
  // The price itself comes from MetaTrader's memory, so it can be asked for every 2 seconds while the chart is open.
  const l = useDesk<FxLive>("fx/live", { sym, tf }, { enabled: !!sym && !!d, every: (x) => (!x || x.reason ? 30_000 : 2000) });
  const tick = l.data && !l.data.reason && l.data.bid !== null && l.data.ask !== null ? { ...l.data, bid: l.data.bid, ask: l.data.ask } : null;
  const bar = tick?.candles[tick.candles.length - 1] ?? null;
  const newest = d?.candles[d.candles.length - 1]?.time ?? 0;
  const { refetch } = q;
  // A new candle began: read the finished one and its levels again now.
  useEffect(() => {
    if (newest && bar && bar.time > newest) void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bar?.time]);
  const price = tick?.bid ?? d?.ltp;
  const moving = !!tick?.at && Date.now() / 1000 - tick.at < 120;
  const trades = strat && tf !== "1d" ? t.data : undefined;
  const s = trades?.summary;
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
            </div>
            <div className="grp" role="group" aria-label="Indicators">
              {STUDIES.filter((s) => s.key !== "vwap").map((s) => (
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
                  <SmartChart data={d as unknown as LabChart} digits={d.digits} layers={layers} all={false} trades={(trades as TradesAnswer | undefined) ?? null} hot={hot} live={bar} goTo={goTo} studies={studies} />
                ) : (
                  <div className="wait">
                    <LabState label="Chart" error={q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
                  </div>
                )}
              </div>
            </div>
            <div>
              {strat && tf !== "1d" ? (
                <div className="tpanel">
                  <div className="tt">
                    <span>{strat}</span>
                    <span>after spread</span>
                  </div>
                  {s ? (
                    <div className="ts">
                      {(
                        [
                          ["Trades", String(s.n)],
                          ["Win rate", s.win === null ? "–" : `${s.win}%`],
                          ["Total", `${s.totR}R`],
                          ["Average", s.avgR === null ? "–" : `${s.avgR}R`],
                          ["Profit factor", s.pf === null ? "–" : String(s.pf)],
                          ["Worst fall", s.dd === null ? "–" : `${s.dd}R`],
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
                        <span>{x.status === "CLOSED" ? <b className={(x.R ?? 0) > 0 ? "up" : "down"}>{x.R}R</b> : <b>{x.status === "SIGNAL" ? "New signal" : "Open"}</b>}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {d ? <Levels read={d.read} /> : null}
            </div>
          </div>
          {sym && tf !== "1d" ? <PairPerformance sym={sym} tf={tf} strat={strat} onPick={setStrat} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
