/** Under a pair's chart: how every strategy did on it, and the latest signals, in dollars and pips for the user's lots. */
import { LotsField } from "@/components/desk/SizeCells";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, toneOf } from "@/components/stockScan/format";
import { Spark } from "@/components/swing/Spark";
import { useDesk, type FxChartTf, type FxPair, type RuleTrade } from "@/lib/desk/api";
import { dollars, pipText, useLots } from "@/lib/desk/lots";
import { cn } from "@/lib/utils";

const when = (t: number) => new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const STATE = { SIGNAL: "New signal", OPEN: "Open now", CLOSED: "Closed" } as const;

export function PairPerformance({ sym, tf, strat, onPick }: { sym: string; tf: FxChartTf; strat: string; onPick: (strat: string) => void }) {
  const q = useDesk<FxPair>("fx/pair", { sym, tf });
  const lots = useLots();
  const d = q.data;
  if (!d) return <p className="mt-3 text-body-sm text-muted-foreground" role="status">{q.error ? `Strategy performance is not available: ${q.error.message}` : "Testing every strategy on this pair…"}</p>;
  const most = Math.max(1, ...d.strategies.map((s) => Math.abs(s.usd)));
  const closed = d.signals.filter((s) => s.status === "CLOSED");
  const open = d.signals.filter((s) => s.status === "OPEN");
  const sum = (ts: RuleTrade[]) => ts.reduce((a, t) => a + (t.usd ?? 0) * lots, 0);
  return (
    <section className="mt-4 border-t border-separator pt-3" aria-label="Strategy performance">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-headline">Strategy performance on {sym}</h3>
        <LotsField />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="min-w-0">
          <h4 className="mb-1 text-body-sm font-semibold">Last {d.signals.length} signals</h4>
          <p className="mb-2 text-body-sm">
            {closed.length} closed <b className={cn("font-num tabular-nums", toneOf(sum(closed)))}>{dollars(sum(closed))}</b>
            {open.length ? (
              <>
                {" "}
                · {open.length} open <b className={cn("font-num tabular-nums", toneOf(sum(open)))}>{dollars(sum(open))}</b> so far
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
                    <b className={cn("block font-num tabular-nums", toneOf(s.usd))}>{s.usd === undefined ? "Not started" : dollars(s.usd * lots)}</b>
                    <span className="text-muted-foreground">
                      {s.pips === undefined ? "" : `${pipText(s.pips)} · `}
                      {STATE[s.status]}
                    </span>
                  </span>
                  <PublishButton compact title={`${sym} ${s.side > 0 ? "buy" : "sell"}: ${s.strat}`} text={`Entry ${s.p_in.toFixed(d.digits)}, stop ${s.stop.toFixed(d.digits)}, target ${s.target.toFixed(d.digits)}\n${STATE[s.status]}${s.usd === undefined || s.pips === undefined ? "" : `, ${pipText(s.pips)}, ${dollars(s.usd * lots)} with ${num(lots)} lots`}`} />
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="min-w-0">
          <h4 className="mb-2 text-body-sm font-semibold">Every strategy since {new Date(d.from * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</h4>
          <ul className="max-h-96 overflow-y-auto pr-1">
            {d.strategies.map(({ strat: name, summary: s, usd, pips, curve }) => (
              <li key={name}>
                <button type="button" aria-pressed={name === strat} onClick={() => onPick(name)} className={cn("grid w-full grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4rem_7rem] items-center gap-2 rounded-md px-1.5 py-1 text-left text-body-sm hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none", name === strat && "bg-selection-unfocused")}>
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{name}</span>
                    <span className="block truncate text-muted-foreground">{s.win === null ? `${s.n} trades, too few` : `${num(s.win, 0)}% of ${s.n} won`}</span>
                  </span>
                  <span className="relative h-4" aria-hidden="true">
                    <span className="absolute inset-y-0 left-1/2 border-l border-separator" />
                    <span className={cn("absolute inset-y-0.5 rounded-[2px]", usd >= 0 ? "left-1/2 bg-bullish" : "right-1/2 bg-bearish")} style={{ width: `${(Math.abs(usd) / most) * 50}%` }} />
                  </span>
                  <span><Spark values={curve} label={`${name}: running total`} /></span>
                  <span className={cn("text-right font-num font-semibold tabular-nums", toneOf(usd))}>
                    {dollars(usd * lots)}
                    <span className="block font-normal text-muted-foreground">{pipText(pips)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="mt-2 max-w-[90ch] text-body-sm text-muted-foreground">
        Worked out from the rules on past candles, not real trades. Every trade is {num(lots)} lots and ends at the stop, at {d.rules.target_r} times the risk or after {d.rules.hold} candles, spread paid. With this many strategies some look good by luck alone.
      </p>
    </section>
  );
}
