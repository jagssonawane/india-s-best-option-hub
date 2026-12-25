/** The forex market at a glance: strength meter, top movers with their statistics, and the currency heatmap. */
import { useState } from "react";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { ScrollRegion } from "@/components/ScrollRegion";
import { heat, scaleOf } from "@/components/desk/heat";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, pct, toneOf } from "@/components/stockScan/format";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel, Pct } from "@/components/swing/parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDesk, type FxMarket as Market, type FxMarketRow, type FxPeriod } from "@/lib/desk/api";
import { cn } from "@/lib/utils";

const cell = "whitespace-nowrap px-2 text-right font-num tabular-nums";
const signed = (v: number | null | undefined, d: number) => (v === null || v === undefined ? num(null) : `${v > 0 ? "+" : ""}${num(v, d)}`);
const TOP = 5;
/** Moves within a day are often under 0.01%. */
const places = (p: FxPeriod) => (p === "m15" || p === "h1" || p === "h4" ? 3 : 2);

/** Bars from 0 (weak) to 10 (strong), like currencystrengthmeter.org. */
function StrengthMeter({ meter }: { meter: Market["meter"] }) {
  const [best, worst] = [...meter].sort((a, b) => b.score - a.score).reduce<[string, string]>((p, m, i) => (i ? [p[0], m.ccy] : [m.ccy, m.ccy]), ["", ""]);
  return (
    <Panel title="Currency strength meter" note="Last 24 hours, 0 weak to 10 strong">
      <ul className="mx-auto grid max-w-2xl grid-cols-8 gap-2 sm:gap-4">
        {meter.map((m) => {
          const Turn = m.turn > 0 ? ArrowUp : m.turn < 0 ? ArrowDown : Minus;
          const tone = m.score >= 6 ? "bg-bullish" : m.score <= 4 ? "bg-bearish" : "bg-warning";
          return (
            <li key={m.ccy} className="flex flex-col items-center gap-1 text-center">
              <span className="font-num text-body-sm font-semibold tabular-nums">{num(m.score, 1)}</span>
              <span className="flex h-36 w-full max-w-12 flex-col-reverse gap-0.5" role="img" aria-label={`${m.ccy} strength ${num(m.score, 1)} of 10, ${m.turn > 0 ? "rising" : m.turn < 0 ? "falling" : "steady"}`}>
                {Array.from({ length: 10 }, (_, i) => (
                  <span key={i} className="relative flex-1 overflow-hidden rounded-[2px] bg-muted">
                    <span className={cn("absolute inset-y-0 left-0", tone)} style={{ width: `${Math.min(1, Math.max(0, m.score - i)) * 100}%` }} />
                  </span>
                ))}
              </span>
              <span className="flex items-center gap-0.5 text-body-sm font-semibold">
                {m.ccy}
                <Turn className={cn("h-3.5 w-3.5", toneOf(m.turn))} aria-hidden="true" />
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 max-w-[80ch] text-body-sm text-muted-foreground">
        {best && best !== worst ? `${best} is the strongest and ${worst} the weakest now. ` : ""}Each currency is compared with the other seven over the 28 crosses, every move measured against what is usual for that pair; 5 is neutral. The arrow shows the last hour.
      </p>
    </Panel>
  );
}

function Movers({ title, rows, period, label, onOpen }: { title: string; rows: FxMarketRow[]; period: FxPeriod; label: string; onOpen: (sym: string) => void }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-body font-semibold">{title}</h3>
        {rows.length ? <PublishButton title={`Forex ${title.toLowerCase()}, ${label.toLowerCase()}`} text={rows.map((r) => `${r.sym} ${pct(r.moves[period]?.chg)} (${signed(r.moves[period]?.pips, 1)} pips) at ${r.price.toFixed(r.digits)}`).join("\n")} /> : null}
      </div>
      {rows.length ? (
        <ScrollRegion label={title}>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-2">Pair</TableHead>
                <TableHead className="px-2 text-right">Change</TableHead>
                <TableHead className="px-2 text-right">Pips</TableHead>
                <TableHead className="px-2 text-right" title="The move divided by the usual size (standard deviation) of this pair's moves of the same length. Above 2 is rare.">
                  × usual
                </TableHead>
                <TableHead className="px-2 text-right" title="RSI 14 on daily candles; above 70 is stretched up, under 30 down">
                  RSI
                </TableHead>
                <TableHead className="px-2 text-right" title="Yearly volatility from the last 20 days">
                  Volatility
                </TableHead>
                <TableHead className="px-2 text-right" title="Where the price is between the 20-day low (0) and high (100)">
                  20-day range
                </TableHead>
                <TableHead className="px-2 text-right" title="In pips">
                  Spread
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const m = r.moves[period];
                return (
                  <TableRow key={r.sym}>
                    <TableCell className="px-2">
                      <button type="button" onClick={() => onOpen(r.sym)} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                        {r.sym}
                      </button>
                      <span className="block font-num text-body-sm tabular-nums text-muted-foreground">{r.price.toFixed(r.digits)}</span>
                    </TableCell>
                    <TableCell className={cell}>
                      <Pct v={m?.chg} d={places(period)} />
                    </TableCell>
                    <TableCell className={cell}>{signed(m?.pips, 1)}</TableCell>
                    <TableCell className={cn(cell, Math.abs(m?.z ?? 0) >= 2 && "font-semibold")}>{num(m?.z === null || m?.z === undefined ? null : Math.abs(m.z), 1)}</TableCell>
                    <TableCell className={cell}>{num(r.rsi, 0)}</TableCell>
                    <TableCell className={cell}>{num(r.vol, 1)}%</TableCell>
                    <TableCell className={cell}>{num(r.pos20, 0)}</TableCell>
                    <TableCell className={cell}>{num(r.spread_pips, 1)}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ScrollRegion>
      ) : (
        <p className="text-body-sm text-muted-foreground">None in this period.</p>
      )}
    </div>
  );
}

function Heatmap({ d, period, label, onOpen }: { d: Market; period: FxPeriod; label: string; onOpen: (sym: string) => void }) {
  const names = Object.entries(d.strength[period]).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const of = new Map(d.rows.map((r) => [r.sym, r]));
  /** Change of `a` against `b`, from whichever way round the pair is quoted. */
  const cross = (a: string, b: string) => {
    const straight = of.get(a + b);
    const v = (straight ?? of.get(b + a))?.moves[period]?.chg;
    // The same pair the other way round is the reciprocal, not just the other sign.
    return v === undefined ? null : { sym: straight ? a + b : b + a, v: straight ? v : (1 / (1 + v / 100) - 1) * 100 };
  };
  const most = scaleOf(names.flatMap((a) => names.map((b) => (a === b ? null : cross(a, b)?.v))));
  return (
    <div className="grid gap-4 2xl:grid-cols-2">
      <div className="min-w-0">
        <h3 className="mb-1 text-body font-semibold">Every timeframe</h3>
        <ScrollRegion label="Currency strength on every timeframe">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-2">Currency</TableHead>
                {d.periods.map((p) => (
                  <TableHead key={p.key} className={cn("px-2 text-right", p.key === period && "text-foreground")}>
                    {p.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {names.map((c) => (
                <TableRow key={c}>
                  <TableHead scope="row" className="px-2 text-body font-semibold text-foreground">
                    {c}
                  </TableHead>
                  {d.periods.map((p) => (
                    <TableCell key={p.key} className={cell} style={heat(d.strength[p.key][c], scaleOf(Object.values(d.strength[p.key])))}>
                      {pct(d.strength[p.key][c], places(p.key))}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
        <p className="mt-1 text-body-sm text-muted-foreground">Average change against the other seven. Colours compare within one column.</p>
      </div>
      <div className="min-w-0">
        <h3 className="mb-1 text-body font-semibold">Currency against currency, {label.toLowerCase()}</h3>
        <ScrollRegion label="Currency against currency">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-2">Row vs column</TableHead>
                {names.map((c) => (
                  <TableHead key={c} className="px-2 text-right">
                    {c}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {names.map((a) => (
                <TableRow key={a}>
                  <TableHead scope="row" className="px-2 text-body font-semibold text-foreground">
                    {a}
                  </TableHead>
                  {names.map((b) => {
                    const x = a === b ? null : cross(a, b);
                    return (
                      <TableCell key={b} className={cn(cell, a === b && "bg-muted")} style={heat(x?.v, most)}>
                        {x ? (
                          <button type="button" onClick={() => onOpen(x.sym)} aria-label={`${a} against ${b} ${pct(x.v)}, open ${x.sym}`} className="rounded-chip hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                            {pct(x.v, places(period))}
                          </button>
                        ) : null}
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
        <p className="mt-1 text-body-sm text-muted-foreground">Green: the row's currency gained on the column's. Click a cell for the pair's chart.</p>
      </div>
    </div>
  );
}

export function FxMarketPanels({ onOpen }: { onOpen: (sym: string) => void }) {
  const q = useDesk<Market>("fx/market", undefined, { every: 300_000 });
  const [period, setPeriod] = useState<FxPeriod>("d1");
  const d = q.data;
  if (!d) return <LabState label="Forex market" error={q.error} loading={q.isPending} onRetry={() => void q.refetch()} />;
  if (!d.rows.length) return null;
  const label = d.periods.find((p) => p.key === period)?.label ?? "";
  const moved = d.rows.filter((r) => r.moves[period]).sort((a, b) => b.moves[period]!.chg - a.moves[period]!.chg);
  const choose = <div className="max-w-full overflow-x-auto"><Segmented<FxPeriod> ariaLabel="Period of the movers and the heatmap" size="md" value={period} onChange={setPeriod} options={d.periods.map((p) => ({ value: p.key, label: p.label }))} /></div>;
  return (
    <>
      <StrengthMeter meter={d.meter} />
      <Panel title="Top gainers and losers" actions={choose}>
        <div className="grid gap-4 2xl:grid-cols-2">
          <Movers title="Top gainers" rows={moved.filter((r) => r.moves[period]!.chg > 0).slice(0, TOP)} period={period} label={label} onOpen={onOpen} />
          <Movers title="Top losers" rows={moved.filter((r) => r.moves[period]!.chg < 0).slice(-TOP).reverse()} period={period} label={label} onOpen={onOpen} />
        </div>
      </Panel>
      <Panel title="Currency heatmap" note={`Sorted by strength over: ${label.toLowerCase()}`}>
        <Heatmap d={d} period={period} label={label} onOpen={onOpen} />
      </Panel>
    </>
  );
}
