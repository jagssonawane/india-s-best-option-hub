/** One strategy's trades of the last two years on the pair's candles. */
import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AverageKey } from "@/components/chart/AverageKey";
import { useAverages } from "@/components/chart/useAverages";
import { num } from "@/components/stockScan/format";
import { candleAt } from "@/components/swing/chartLevels";
import { LabState } from "@/components/swing/parts";
import { SmartChart } from "@/components/swing/SmartChart";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DEFAULT_STUDIES } from "@/lib/chart/studies";
import { deskGet, type BenchChart, type FxLength } from "@/lib/desk/api";
import { dollars, pipText, tradeWords } from "@/lib/desk/lots";
import type { Trade } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import { LENGTHS } from "./fxLengths";
import "@/components/swing/smart-money.css";

const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });
const STUDIES_OFF = { ...DEFAULT_STUDIES, ema50: false, ema200: false };
const LAYERS = { trades: true };
/** Two years of these are more candles than one chart should hold: the service sends those around the chosen trade. */
const IN_PARTS: readonly FxLength[] = ["1m", "5m"];
const STEP = 200;

export function FxTradesDialog({ sym, tf, strat, exits, onClose }: { sym: string; tf: FxLength; strat: string; exits: Record<string, string | undefined>; onClose: () => void }) {
  const [view, setView] = useState<FxLength>("1d");
  const [picked, setPicked] = useState<Trade | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const [hot, setHot] = useState<Trade | null>(null);
  const [shown, setShown] = useState(STEP);
  const [full, setFull] = useState(false);
  const params = { sym, tf, strat, view, at: IN_PARTS.includes(view) && at !== null ? String(at) : undefined, ...exits };
  const q = useQuery({ queryKey: ["desk", "backtest/chart", params], queryFn: ({ signal }) => deskGet<BenchChart>("backtest/chart", params, signal), staleTime: Infinity, retry: false, placeholderData: keepPreviousData });
  const d = q.data;
  const averages = useAverages("intraday", strat);
  const candles = useMemo(() => d?.candles.map(([time, open, high, low, close]) => ({ time, open, high, low, close })) ?? [], [d]);
  // On longer candles than the strategy's own a trade stands on the candle it began in.
  const drawn = useMemo(() => {
    const out = new Map<number, Trade>();
    if (!d || !candles.length) return out;
    const [first, last] = [candles[0].time, candles[candles.length - 1].time + 86_400];
    const on = (t: number) => candles[candleAt(candles, t)].time;
    d.trades.forEach((t, i) => {
      if (t.t_in >= first && t.t_in <= last) out.set(i, { ...t, t_in: on(t.t_in), t_out: t.t_out === undefined ? undefined : on(t.t_out) });
    });
    return out;
  }, [d, candles]);
  const find = (t: Trade | null) => (t && d ? (drawn.get(d.trades.findIndex((x) => x.t_in === t.t_in && x.side === t.side)) ?? null) : null);
  const ready = d?.view === view && !q.isPlaceholderData;
  const goTo = useMemo(() => (ready ? find(picked) : null), [ready, picked, drawn]); // eslint-disable-line react-hooks/exhaustive-deps
  const chart = useMemo(() => (d ? { sym, tf: d.view, ltp: null, prev: null, candles, read: null, meta: { source: "MetaTrader 5", asOf: d.to, state: "delayed" as const, stale: false, reason: null } } : null), [d, candles, sym]);
  const answer = useMemo(() => ({ sym, trades: [...drawn.values()] }), [sym, drawn]);
  const words = useMemo(() => (d ? tradeWords({ pip: d.pip, pip_usd: null }, 1) : undefined), [d]);
  const newest = useMemo(() => [...(d?.trades ?? [])].reverse(), [d]);
  useEffect(() => setHot(null), [d]);
  const pick = (t: Trade) => {
    const inside = d?.view === tf && candles.length > 0 && t.t_in > candles[0].time && t.t_in <= candles[candles.length - 1].time;
    if (!inside) setAt(t.t_in);
    setView(tf);
    setPicked(t);
  };
  const label = (x: FxLength) => LENGTHS.find((l) => l.value === x)!.label;
  const r = d?.row;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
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
                <h2>
                  {strat} on {sym}, {label(tf)}
                </h2>
              </DialogTitle>
              <DialogDescription className="muted">{d ? `${d.trades.length} trades from ${when(d.from)} to ${when(d.to)} IST. Choose one to see it on ${label(tf)} candles.` : "Loading"}</DialogDescription>
            </div>
          </div>
          <div className="bars">
            <div className="grp" role="group" aria-label="Candle length">
              {LENGTHS.slice(LENGTHS.findIndex((l) => l.value === tf)).map((l) => (
                <button key={l.value} type="button" className={cn("btn", l.value === view && "on")} aria-pressed={l.value === view} onClick={() => setView(l.value)}>
                  {l.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setPicked(null);
                setView("1d");
              }}
            >
              All two years
            </button>
            {view === tf ? <AverageKey averages={averages} /> : null}
            <button type="button" className={cn("btn", full && "on")} aria-pressed={full} onClick={() => setFull(!full)}>
              Full window
            </button>
            {q.isPlaceholderData ? <span role="status" className="muted">Loading candles…</span> : null}
          </div>
          <div className="mg">
            <div style={{ minWidth: 0 }}>
              <div className="mcw">
                {chart && d ? (
                  <SmartChart key={picked || view !== "1d" ? "near" : "all"} data={chart} digits={d.digits} layers={LAYERS} all={false} trades={answer} hot={find(hot) ?? goTo} live={null} goTo={goTo} studies={STUDIES_OFF} averages={d.view === tf ? averages : undefined} words={words} fit={!picked && d.view === "1d"} />
                ) : (
                  <div className="wait">
                    <LabState label="Chart" error={q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
                  </div>
                )}
              </div>
              {d && q.error ? <p role="alert" className="mt-2 text-body-sm text-destructive">{q.error.message}</p> : null}
            </div>
            <div className="tpanel">
              <div className="tt">
                <span>{strat}</span>
                <span>{exits.lots} lots, after spread</span>
              </div>
              {r ? (
                <div className="ts">
                  {(
                    [
                      ["Trades", num(r.n, 0)],
                      ["Won", num(r.won, 0)],
                      ["Lost", num(r.lost, 0)],
                      ["Result", dollars(r.usd)],
                      ["Worst trade", r.worst === null ? "–" : dollars(r.worst)],
                      ["Worst fall", dollars(-r.dd)],
                    ] as const
                  ).map(([k, v]) => (
                    <div key={k}>
                      {k}
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="tl" style={{ maxHeight: 420 }} role="group" aria-label="Trades, newest first" onMouseLeave={() => setHot(null)}>
                {newest.slice(0, shown).map((x) => (
                  <button key={`${x.t_in}-${x.side}`} type="button" className={cn("tr", x.status !== "CLOSED" && "live")} aria-pressed={x === picked} onMouseEnter={() => setHot(x)} onFocus={() => setHot(x)} onBlur={() => setHot(null)} onClick={() => pick(x)}>
                    <span>
                      {when(x.t_in)} <b className={x.side > 0 ? "up" : "down"}>{x.side > 0 ? "Buy" : "Sell"}</b>
                    </span>
                    <span>{x.status === "CLOSED" ? <b className={(x.usd ?? 0) > 0 ? "up" : "down"} title={x.pips === undefined ? undefined : pipText(x.pips)}>{dollars(x.usd ?? 0)}</b> : <b>{x.status === "SIGNAL" ? "New signal" : "Open"}</b>}</span>
                  </button>
                ))}
                {newest.length > shown ? (
                  <button type="button" className="btn" onClick={() => setShown(shown + STEP)}>
                    Show {Math.min(STEP, newest.length - shown)} more of {num(newest.length - shown, 0)}
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
