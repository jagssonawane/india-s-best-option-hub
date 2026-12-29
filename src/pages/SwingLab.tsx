import { useEffect, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { Stat } from "@/components/stockScan/parts";
import { Breakouts, Momentum } from "@/components/swing/Breakouts";
import { ChartPopup } from "@/components/swing/ChartPopup";
import { Kinds, MarketFilter, Radar } from "@/components/swing/lab";
import { LabBoard } from "@/components/swing/LabBoard";
import { LabNote, LabState, LabTag, Panel, Pct } from "@/components/swing/parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { axisProps, chartColors, gridProps, tooltipLabelStyle, tooltipStyle } from "@/lib/chartTheme";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { useLab, type Metrics, type Signs, type SwingLab as Lab } from "@/lib/swing/api";
import { cashPeriods, yearStarts } from "@/lib/swing/calc";

const LINES = [
  ["system", "Swing system", chartColors.info, 2.2],
  ["universe", "All stocks, equal weight", chartColors.muted, 1.3],
  ["nifty", "NIFTY 50", chartColors.warning, 1.3],
] as const;

/** Cash periods of about a month and a half or more have room for their label. */
const wide = (from: string, to: string) => Date.parse(to) - Date.parse(from) > 45 * 86_400_000;

function Growth({ c }: { c: Lab["candidate"] }) {
  const rows = c.curve.map(([day, system], i) => ({ day, system, universe: c.curve_ew[i]?.[1], nifty: c.curve_nifty[i]?.[1], filter: c.regime[i]?.[1] }));
  return (
    <>
      <p className="mb-1 flex flex-wrap gap-x-4 text-body-sm">
        {LINES.map(([k, name, color]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="h-0.5 w-4" style={{ background: color }} aria-hidden="true" />
            {name}
          </span>
        ))}
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-4 bg-foreground/10" aria-hidden="true" />
          In cash: NIFTY under its 200-day average
        </span>
      </p>
      <div className="h-72" role="img" aria-label={`Growth of 100: system ${rows.at(-1)?.system}, universe ${rows.at(-1)?.universe}, NIFTY ${rows.at(-1)?.nifty}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="day" {...axisProps} ticks={yearStarts(rows.map((r) => r.day))} tickFormatter={(d: string) => d.slice(0, 4)} />
            <YAxis {...axisProps} width={44} domain={["auto", "auto"]} />
            {cashPeriods(c.regime).map(([a, b]) => (
              <ReferenceArea key={a} x1={a} x2={b} fill="hsl(var(--foreground))" fillOpacity={0.07} label={wide(a, b) ? { value: "Cash", position: "insideTopLeft", fontSize: 11, fill: chartColors.muted } : undefined} />
            ))}
            <Tooltip
              contentStyle={tooltipStyle}
              labelStyle={tooltipLabelStyle}
              labelFormatter={(d: string) => `${formatDateIST(d)}${rows.find((r) => r.day === d)?.filter === false ? " · market filter off" : ""}`}
              formatter={(v: number) => num(v, 0)}
            />
            {[...LINES].reverse().map(([k, name, color, width]) => (
              <Line key={k} dataKey={k} name={name} stroke={color} strokeWidth={width} dot={false} isAnimationActive={false} />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}

/** The rules' yearly results against simply owning the market, what they are, and what the filter says today. */
function System({ d }: { d: Lab }) {
  const c = d.candidate;
  const m = c.metrics;
  const years = Object.keys(m["years%"]);
  const off = c.regime.filter(([, on]) => !on).length;
  const first = c.regime[0]?.[0] ?? "";
  const last = c.regime.at(-1)?.[0] ?? "";
  const rows: [string, Metrics][] = [
    ["Swing system", m],
    ["All stocks, equal weight", c.ew],
    ["NIFTY 50", c.nifty],
  ];
  return (
    <>
      <p className="rounded-card bg-wash-profit px-4 py-3 text-body-sm">
        <b>Backtest on 5 years of daily NSE prices:</b> {c.label} made {m["CAGR%"]}% a year with a worst fall of {m["maxDD%"]}%, against {c.ew["CAGR%"]}% a year for owning all stocks equally and{" "}
        {c.nifty["CAGR%"]}% for NIFTY, after delivery costs. A backtest is not a promise: today&apos;s Nifty 500 list is used for the past, which flatters every long test, and live results will differ.
      </p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Growth a year" value={`${m["CAGR%"]}%`} hint={`NIFTY ${c.nifty["CAGR%"]}%`} tone="text-bullish" />
        <Stat label="Worst fall" value={`${m["maxDD%"]}%`} hint={`NIFTY ${c.nifty["maxDD%"]}%`} tone="text-bearish" />
        <Stat label="Trades taken" value={num(c.trades, 0)} hint={c.win === null ? undefined : `${c.win}% won`} />
        <Stat label="Stocks tested" value={num(d.stocks, 0)} />
        <Stat label="Trades simulated" value={num(d.trades, 0)} />
        <Stat label="Strategies that work" value={`${Object.keys(d.strategies).length} of ${d.list.length}`} />
      </dl>
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Panel title={c.label} note={`after ${d.cost_pct}% cost a round trip`}>
          <ScrollRegion label="Yearly results">
            <Table className="[&_:is(td,th)]:px-1.5 [&_td]:py-2 [&_tbody_tr:first-child]:bg-wash-profit">
              <TableHeader>
                <TableRow>
                  <TableHead>Growth of the money</TableHead>
                  {["A year", "Worst fall", "Sharpe"].map((h) => (
                    <TableHead key={h} className="text-right">
                      {h}
                    </TableHead>
                  ))}
                  {years.map((y) => (
                    <TableHead key={y} className="text-right">
                      {y}
                      {first.startsWith(y) && !first.endsWith("-01-01") ? "*" : ""}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(([name, x]) => (
                  <TableRow key={name}>
                    <TableCell className="font-semibold">{name}</TableCell>
                    <TableCell className="text-right font-num tabular-nums">{x["CAGR%"]}%</TableCell>
                    <TableCell className="text-right font-num tabular-nums text-bearish">{x["maxDD%"]}%</TableCell>
                    <TableCell className="text-right font-num tabular-nums">{x.Sharpe}</TableCell>
                    {years.map((y) => (
                      <TableCell key={y} className="text-right">
                        <Pct v={x["years%"][y]} d={1} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollRegion>
          <p className="mb-3 mt-1 text-body-sm text-muted-foreground">
            * from {formatDateIST(first)}. The test ends on {formatDateIST(last)}.
          </p>
          <Growth c={c} />
          <p className="mt-2 max-w-[80ch] text-body-sm text-muted-foreground">
            The flat stretches are cash. When NIFTY closes under its 200-day average the system stops buying and lets open trades finish: {off} of {c.regime.length} days.
            {c.skipped.avg === null ? "" : ` The ${c.skipped.n} breakouts it skipped then averaged ${c.skipped.avg > 0 ? "+" : ""}${c.skipped.avg}% each after costs.`}
          </p>
        </Panel>
        <div className="space-y-3">
          <Panel title="Today">
            <MarketFilter live={d.live} />
          </Panel>
          <Panel title="The rules">
            <ol className="list-decimal space-y-1.5 pl-5 text-body-sm">
              {c.rules.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ol>
          </Panel>
        </div>
      </div>
    </>
  );
}

const Section = ({ id, title, note, children }: { id: string; title: string; note: string; children: ReactNode }) => (
  <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 space-y-3 pt-2">
    <h2 id={`${id}-title`} className="text-title">
      {title} <span className="text-body-sm font-normal text-muted-foreground">{note}</span>
    </h2>
    {children}
  </section>
);

export default function SwingLab() {
  useDocumentTitle("Swing lab");
  const q = useLab<Lab>("lab/swing", undefined, { every: 30_000, ready: (d) => !!d.live });
  const d = q.data;
  const signs = useLab<Signs>("lab/signs", undefined, { every: 60_000 });
  // The engine's first minute: a wait, not a fault.
  const scanning = !!signs.error?.message.includes("being scanned");
  // The sub-menu links to a part of this page; it exists only once the answer is here.
  const { hash } = useLocation();
  const ready = !!d;
  useEffect(() => {
    if (ready && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [ready, hash]);
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Swing lab"
        description="Shares held 2 to 40 days, tested on 5 years of NSE stocks after every cost. Click any stock on this page: its chart opens on the daily candles with every past trade, the setup right now and its risk against reward."
        source={<LabTag meta={d?.meta} loading={q.isPending} />}
      />
      <LabState label="Swing lab" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d ? (
        <>
          <System d={d} />
          <Section id="radar" title="Stocks in radar" note={`${d.live ? `scanned ${formatDateIST(d.live.time * 1000)}, ${formatTimeIST(d.live.time * 1000)}, ` : ""}${d.live?.day ? "after every close, compared with live prices every minute of market hours" : "after the close"}. Click a stock for its chart`}>
            <Radar d={d} />
          </Section>
          <Section id="breakouts" title="Breakouts" note="stocks about to break a high on daily, weekly or monthly candles, checked after every close. Click a stock for its chart">
            {signs.data ? <Breakouts d={signs.data} /> : <LabState label="Breakouts" error={scanning ? null : signs.error} loading={scanning || signs.isPending} onRetry={() => void signs.refetch()} />}
          </Section>
          {signs.data?.momentum ? (
            <Section id="momentum" title="Monthly momentum" note="the simplest rule that beat the market in both halves of the test">
              <Momentum m={signs.data.momentum} />
            </Section>
          ) : null}
          <Section id="kinds" title="What kind of stocks it works in" note="average net a trade of the system's own trades">
            <Kinds profile={d.profile} />
          </Section>
          <Section id="leaderboard" title="Swing leaderboard" note="only the strategies that beat the average stock, in the years they were chosen on and afterwards">
            <LabBoard d={d} />
          </Section>
          {d.robust.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              {d.robust.map(([t, p]) => (
                <Panel key={t} title={t}>
                  <p className="text-body-sm">{p}</p>
                </Panel>
              ))}
            </div>
          ) : null}
          <LabNote>
            Backtest of {d.built.replace("T", " ")} on 5 years of Yahoo daily candles, after {d.cost_pct}% cost a round trip: bought at the next day's open, the stop checked before the target, a gap through the stop filled at the open, ₹10 lakh in 10 slots of 10%.
          </LabNote>
        </>
      ) : null}
      <ChartPopup />
    </div>
  );
}
