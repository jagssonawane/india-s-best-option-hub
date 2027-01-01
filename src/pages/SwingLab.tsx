import { useLocation, useNavigate } from "react-router-dom";
import { CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num, pct } from "@/components/stockScan/format";
import { Breakouts, Momentum } from "@/components/swing/Breakouts";
import { ChartPopup } from "@/components/swing/ChartPopup";
import { Figures } from "@/components/swing/Figures";
import { Kinds, MarketFilter, Radar } from "@/components/swing/lab";
import { LabBoard } from "@/components/swing/LabBoard";
import { LabNote, LabState, LabTag, Panel, Pct } from "@/components/swing/parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { axisProps, chartColors, gridProps, tooltipLabelStyle, tooltipStyle } from "@/lib/chartTheme";
import { formatDateIST } from "@/lib/options";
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

/** The rules' yearly results against simply owning the market, and what the rules are. */
function Record({ d }: { d: Lab }) {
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
    <div className="flex flex-col gap-3">
      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
        <Panel title={c.label} note={`After ${d.cost_pct}% cost a round trip`}>
          <Figures
            className="my-4 sm:grid sm:grid-cols-4 sm:gap-x-6"
            items={[
              { label: "Growth a year", value: `${num(m["CAGR%"], 1)}%`, tone: "text-bullish", hint: `All stocks ${num(c.ew["CAGR%"], 1)}%, NIFTY ${num(c.nifty["CAGR%"], 1)}%` },
              { label: "Worst fall", value: `${num(m["maxDD%"], 1)}%`, tone: "text-bearish", hint: `All stocks ${num(c.ew["maxDD%"], 1)}%, NIFTY ${num(c.nifty["maxDD%"], 1)}%` },
              { label: "Trades taken", value: num(c.trades, 0), hint: c.win === null ? undefined : `${num(c.win, 1)}% won` },
              { label: "Strategies that work", value: `${Object.keys(d.strategies).length} of ${d.list.length}`, hint: `${num(d.trades, 0)} trades simulated on ${num(d.stocks, 0)} stocks` },
            ]}
          />
          <Growth c={c} />
          <p className="mt-2 max-w-[100ch] text-body-sm text-muted-foreground">
            The flat stretches are cash. When NIFTY closes under its 200-day average the system stops buying and lets open trades finish: {off} of {c.regime.length} days.
            {c.skipped.avg === null ? "" : ` The ${c.skipped.n} breakouts it skipped then averaged ${pct(c.skipped.avg)} each after costs.`}
          </p>
        </Panel>
        <Panel title="The rules">
          <ol className="flex list-decimal flex-col gap-2.5 pl-5 text-body marker:text-muted-foreground">
            {c.rules.map((r) => {
              const [name, rest] = r.split(/: (.*)/);
              return (
                <li key={r}>
                  {rest ? (
                    <>
                      <b className="font-medium">{name}:</b> {rest}
                    </>
                  ) : (
                    r
                  )}
                </li>
              );
            })}
          </ol>
        </Panel>
      </div>
      <Panel title="Year by year" note={`From ${formatDateIST(first)} to ${formatDateIST(last)}`}>
        <ScrollRegion label="Yearly results">
          <Table>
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
                  <TableCell className="whitespace-nowrap font-medium">{name}</TableCell>
                  <TableCell className="text-right font-num tabular-nums">{num(x["CAGR%"], 1)}%</TableCell>
                  <TableCell className="text-right font-num tabular-nums text-bearish">{num(x["maxDD%"], 1)}%</TableCell>
                  <TableCell className="text-right font-num tabular-nums">{num(x.Sharpe)}</TableCell>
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
        <p className="mt-2 max-w-[100ch] text-body-sm text-muted-foreground">
          * part of the year. A backtest is not a promise: today&apos;s Nifty 500 list is used for the past, which flatters every long test, and live results will differ.
        </p>
      </Panel>
      {d.robust.length ? (
        <Panel title="How it was checked">
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
            {d.robust.map(([t, p]) => (
              <div key={t}>
                <dt className="text-headline">{t}</dt>
                <dd className="text-body">{p}</dd>
              </div>
            ))}
          </dl>
        </Panel>
      ) : null}
      <LabNote>
        Backtest of {formatDateIST(d.built)} on 5 years of Yahoo daily candles: bought at the next day&apos;s open, the stop checked before the target, a gap through the stop filled at the open, ₹10 lakh in 10 slots of 10%.
      </LabNote>
    </div>
  );
}

const TABS = [
  ["record", "The system's record"],
  ["radar", "Stocks in radar"],
  ["breakouts", "Breakouts"],
  ["momentum", "Monthly momentum"],
  ["kinds", "What it works in"],
  ["leaderboard", "Leaderboard"],
] as const;

export default function SwingLab() {
  useDocumentTitle("Swing lab");
  const q = useLab<Lab>("lab/swing", undefined, { every: 30_000, ready: (d) => !!d.live });
  const d = q.data;
  const signs = useLab<Signs>("lab/signs", undefined, { every: 60_000 });
  // The engine's first minute: a wait, not a fault.
  const scanning = !!signs.error?.message.includes("being scanned");
  // The tab lives in the address, where the sidebar's links to each part point.
  const { hash, search } = useLocation();
  const navigate = useNavigate();
  const tab = TABS.find(([id]) => `#${id}` === hash)?.[0] ?? "record";
  const waitForSigns = <LabState label="Breakouts" error={scanning ? null : signs.error} loading={scanning || signs.isPending} onRetry={() => void signs.refetch()} />;
  return (
    <div className="flex flex-col gap-3 pb-4">
      <PageHeader
        variant="compact"
        title="Swing lab"
        description="Shares held 2 to 40 days, tested on 5 years of NSE stocks after every cost. Click any stock on this page: its chart opens on the daily candles with every past trade, the setup right now and its risk against reward."
        source={<LabTag meta={d?.meta} loading={q.isPending} />}
      />
      <LabState label="Swing lab" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d ? (
        <>
          <MarketFilter live={d.live} />
          <Tabs value={tab} onValueChange={(v) => navigate({ search, hash: v }, { replace: true })}>
            <div className="max-w-full overflow-x-auto">
              <TabsList aria-label="Parts of the swing lab">
                {TABS.map(([id, label]) => (
                  <TabsTrigger key={id} value={id}>
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            <TabsContent value="record">
              <Record d={d} />
            </TabsContent>
            <TabsContent value="radar">
              <Radar d={d} />
            </TabsContent>
            <TabsContent value="breakouts">{signs.data ? <Breakouts d={signs.data} /> : waitForSigns}</TabsContent>
            <TabsContent value="momentum">
              {signs.data?.momentum ? <Momentum m={signs.data.momentum} /> : signs.data ? <p className="text-body text-muted-foreground">The list for this month is not worked out yet.</p> : waitForSigns}
            </TabsContent>
            <TabsContent value="kinds">
              <Kinds profile={d.profile} />
            </TabsContent>
            <TabsContent value="leaderboard">
              <LabBoard d={d} />
            </TabsContent>
          </Tabs>
          {tab === "record" ? null : <LabNote />}
        </>
      ) : null}
      <ChartPopup />
    </div>
  );
}
