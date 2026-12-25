/** Under a pair's chart: how every strategy did on it, and the latest signals, in rupees at the user's own risk per trade. */
import { useId, useState } from "react";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, rupees, toneOf } from "@/components/stockScan/format";
import { Spark } from "@/components/swing/Spark";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDesk, type FxChartTf, type FxPair, type RuleTrade } from "@/lib/desk/api";
import { cn } from "@/lib/utils";

const KEY = "mc_fx_risk_v1";
const DEFAULT = 1000;
const startRisk = () => {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v > 0 ? v : DEFAULT;
  } catch {
    return DEFAULT;
  }
};
/** Risk per trade in rupees, remembered. */
export function useRisk() {
  const [risk, setRisk] = useState(startRisk);
  return [
    risk,
    (v: number) => {
      setRisk(v);
      try {
        if (v > 0) localStorage.setItem(KEY, String(v));
      } catch {
        /* blocked storage */
      }
    },
  ] as const;
}
export function RiskField({ risk, onChange }: { risk: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="whitespace-nowrap text-body-sm">
        Risk per trade ₹
      </Label>
      <Input id={id} type="number" min={1} step={100} inputMode="numeric" className="h-8 w-28" value={risk || ""} onChange={(e) => onChange(Math.max(0, Number(e.target.value)))} />
    </div>
  );
}

const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const STATE = { SIGNAL: "New signal", OPEN: "Open now", CLOSED: "Closed" } as const;

export function PairPerformance({ sym, tf, strat, onPick }: { sym: string; tf: FxChartTf; strat: string; onPick: (strat: string) => void }) {
  const q = useDesk<FxPair>("fx/pair", { sym, tf });
  const [risk, setRisk] = useRisk();
  const d = q.data;
  if (!d) return <p className="mt-3 text-body-sm text-muted-foreground" role="status">{q.error ? `Strategy performance is not available: ${q.error.message}` : "Testing every strategy on this pair…"}</p>;
  const most = Math.max(1, ...d.strategies.map((s) => Math.abs(s.summary.totR)));
  const closed = d.signals.filter((s) => s.status === "CLOSED");
  const open = d.signals.filter((s) => s.status === "OPEN");
  const sum = (ts: RuleTrade[]) => ts.reduce((a, t) => a + (t.R ?? 0) * risk, 0);
  return (
    <section className="mt-4 border-t border-separator pt-3" aria-label="Strategy performance">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-headline">Strategy performance on {sym}</h3>
        <RiskField risk={risk} onChange={setRisk} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h4 className="mb-1 text-body-sm font-semibold">Last {d.signals.length} signals</h4>
          <p className="mb-2 text-body-sm">
            {closed.length} closed <b className={cn("font-num tabular-nums", toneOf(sum(closed)))}>{rupees(sum(closed))}</b>
            {open.length ? (
              <>
                {" "}
                · {open.length} open <b className={cn("font-num tabular-nums", toneOf(sum(open)))}>{rupees(sum(open))}</b> so far
              </>
            ) : null}
          </p>
          <ul className="max-h-80 divide-y divide-separator overflow-y-auto pr-1">
            {d.signals.map((s) => (
              <li key={`${s.strat}-${s.t_in}-${s.side}`} className="flex items-center justify-between gap-2 py-1.5 text-body-sm">
                <button type="button" onClick={() => onPick(s.strat!)} className="min-w-0 rounded-chip text-left hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                  <b className={s.side > 0 ? "text-bullish" : "text-bearish"}>{s.side > 0 ? "Buy" : "Sell"}</b> {s.strat}
                  <span className="block font-num tabular-nums text-muted-foreground">
                    {when(s.t_in)} at {s.p_in.toFixed(d.digits)}, stop {s.stop.toFixed(d.digits)}
                  </span>
                </button>
                <span className="flex shrink-0 items-center gap-2 text-right">
                  <span>
                    <b className={cn("block font-num tabular-nums", toneOf(s.R))}>{s.R === undefined ? "Not started" : rupees(s.R * risk)}</b>
                    <span className="text-muted-foreground">{STATE[s.status]}</span>
                  </span>
                  <PublishButton compact title={`${sym} ${s.side > 0 ? "buy" : "sell"}: ${s.strat}`} text={`Entry ${s.p_in.toFixed(d.digits)}, stop ${s.stop.toFixed(d.digits)}, target ${s.target.toFixed(d.digits)}\n${STATE[s.status]}${s.R === undefined ? "" : `, ${num(s.R)}R`}`} />
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <h4 className="mb-2 text-body-sm font-semibold">Every strategy since {new Date(d.from * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</h4>
          <ul className="max-h-96 overflow-y-auto pr-1">
            {d.strategies.map(({ strat: name, summary: s, curve }) => (
              <li key={name}>
                <button type="button" aria-pressed={name === strat} onClick={() => onPick(name)} className={cn("grid w-full grid-cols-[minmax(0,9rem)_minmax(0,1fr)_5rem_5.5rem] items-center gap-2 rounded-md px-1.5 py-1 text-left text-body-sm hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none", name === strat && "bg-selection-unfocused")}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{name}</span>
                    <span className="block truncate text-muted-foreground">{s.win === null ? `${s.n} trades, too few` : `${num(s.win, 0)}% of ${s.n} won`}</span>
                  </span>
                  <span className="relative h-4" aria-hidden="true">
                    <span className="absolute inset-y-0 left-1/2 border-l border-separator" />
                    <span className={cn("absolute inset-y-0.5 rounded-[2px]", s.totR >= 0 ? "left-1/2 bg-bullish" : "right-1/2 bg-bearish")} style={{ width: `${(Math.abs(s.totR) / most) * 50}%` }} />
                  </span>
                  <Spark values={curve} label={`${name}: running total`} />
                  <span className={cn("text-right font-num font-semibold tabular-nums", toneOf(s.totR))}>{rupees(s.totR * risk)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-2 max-w-[90ch] text-body-sm text-muted-foreground">
        Worked out from the rules on past candles, not real trades. Each trade risks ₹{num(risk, 0)} between entry and stop and ends at the stop, at {d.rules.target_r} times the risk or after {d.rules.hold} candles, spread paid. With this many strategies some look good by luck alone.
      </p>
    </section>
  );
}
