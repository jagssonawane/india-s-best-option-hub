/** The account day by day: value, gains, return against NIFTY, falls, and one portfolio against another. */
import { useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from "recharts";
import { signedClass, signedINR } from "@/components/positions/helpers";
import { EmptyState, Panel, Stat, STAT_GROUP, STICKY_CELL } from "@/components/positions/ui";
import { Segmented } from "@/components/strategy/Segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { axisProps, chartColors, compactAxisTick, gridProps, tokenColor, tooltipCursor } from "@/lib/chartTheme";
import { DASH, formatDateIST, formatINR, formatPct } from "@/lib/options";
import { useCloses } from "@/lib/portfolio/api";
import { byStock, dayReturn, falls, growth, lookBack, niftyGrowth, startOf, steps, summary, together, trackOf, type Closes, type Step, type Track } from "@/lib/portfolio/history";
import { addDays, buildLedger } from "@/lib/portfolio/ledger";
import { cn } from "@/lib/utils";
import { BarList, Columns, Legend, margin, monthName, plainTooltip, Plot } from "./charts";
import type { PortfolioView } from "./usePortfolio";

const RANGES = [["1M", 30], ["3M", 91], ["6M", 183], ["1Y", 365], ["3Y", 1096], ["All", Infinity]] as const;
type Range = (typeof RANGES)[number][0];
/** How far back today's shares are followed. */
const LOOK_BACK = 1096;
/** Under this many days of real trades there is nothing to see yet: start with today's shares looked back. */
const YOUNG = 30;
/** In the order that neighbours stay apart for colour-blind readers; a seventh portfolio joins the last colour. */
const COLORS = [chartColors.c1, chartColors.c2, chartColors.c5, chartColors.c4, chartColors.c3, chartColors.c6];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const EACH: Record<Step, string> = { day: "each day", week: "each week", month: "each month" };

const pct = (v: number) => formatPct(v, { decimals: 1, signed: true });
const rupees = (v: number) => formatINR(v, { decimals: 0 });
const tone = (v: number) => (v > 0 ? "bullish" : v < 0 ? "bearish" : "muted");

export function TrendTab({ view }: { view: PortfolioView }) {
  const { chosen, info, today, live, state, stocks } = view;
  const [range, setRange] = useState<Range>("3M");
  const [picked, setMode] = useState<"trades" | "today" | null>(null);
  const symbols = useMemo(() => [...new Set(chosen.flatMap((p) => p.txns.map((t) => t.symbol)))].sort(), [chosen]);
  const back = addDays(today, -LOOK_BACK);
  const first = chosen.flatMap((p) => p.txns).reduce((a, t) => (t.date < a ? t.date : a), back);
  // Ten days more for the closes of the evening before.
  const q = useCloses(symbols, addDays(first, -10), live);
  const c = q.data;

  const both = useMemo(() => {
    if (!c?.days.length || !stocks.data) return null;
    const own = chosen.filter((p) => p.txns.length).map((p) => ({ p, ledger: buildLedger([p], info, today) }));
    return { trades: own.map(({ p, ledger }) => trackOf(p, ledger, c)), today: own.filter(({ ledger }) => ledger.lots.length).map(({ p, ledger }) => lookBack(p, ledger, info, c, back)) };
  }, [c, stocks.data, chosen, info, today, back]);

  if (q.error || stocks.error) return <Panel title="Trend"><EmptyState title="No daily prices">{((q.error ?? stocks.error) as Error).message}</EmptyState></Panel>;
  if (!c || !both) return <Panel title="Trend"><p role="status" className="text-body-sm text-muted-foreground">{q.isLoading || stocks.isLoading ? "Reading the daily prices of your shares…" : "No daily prices for these shares."}</p></Panel>;

  const real = together(both.trades);
  const realFrom = both.trades.length ? startOf(real) : -1;
  const young = realFrom < 0 || c.days[realFrom] > addDays(today, -YOUNG);
  const mode = picked ?? (young && both.today.length ? "today" : "trades");
  const tracks = both[mode];
  const color = (id: string) => COLORS[Math.min(COLORS.length - 1, Math.max(0, state.portfolios.findIndex((p) => p.id === id)))];
  const undated = mode === "trades" ? new Set(chosen.flatMap((p) => p.txns.filter((t) => t.dateUnknown).map((t) => t.symbol))).size : 0;

  const controls = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <Segmented<Range> ariaLabel="Period" value={range} onChange={setRange} options={RANGES.map(([value]) => ({ value, label: value }))} size="md" />
      <Segmented<"trades" | "today"> ariaLabel="Shares that are followed" value={mode} onChange={setMode} options={[{ value: "trades", label: "Your trades" }, { value: "today", label: "Today's shares" }]} size="md" />
    </div>
  );
  return (
    <div className="space-y-3">
      {controls}
      <p className="text-body-sm text-muted-foreground">
        {mode === "today"
          ? "What today's shares would have done if you had held them all along, up to three years back. It is not your real history, and it looks better than most real accounts: you chose these shares knowing how they did."
          : "Worked out from your trades and the daily closing prices, with dividends, before STT and tax. The cash of your broker account is not in it."}
        {undated ? ` ${undated} stock${undated === 1 ? " has" : "s have"} no purchase date and count${undated === 1 ? "s" : ""} from the day you added ${undated === 1 ? "it" : "them"}: add the dates under Transactions.` : ""}
      </p>
      {tracks.some((t) => startOf(t) >= 0) ? <Charts c={c} tracks={tracks} range={range} today={today} color={color} real={mode === "trades"} /> : <EmptyState title="Nothing to draw yet">Add trades with their dates, or choose “Today&apos;s shares”.</EmptyState>}
    </div>
  );
}

function Charts({ c, tracks, range, today, color, real }: { c: Closes; tracks: Track[]; range: Range; today: string; color: (id: string) => string; real: boolean }) {
  const all = useMemo(() => together(tracks), [tracks]);
  const begin = Math.max(0, startOf(all));
  const span = RANGES.find(([r]) => r === range)![1];
  const from = Number.isFinite(span) ? Math.max(begin, c.days.findIndex((d) => d > addDays(today, -span))) : begin;
  const shownDays = c.days.length - from;
  const step: Step = shownDays <= 130 ? "day" : shownDays <= 400 ? "week" : "month";
  const many = tracks.length > 1;

  const x = useMemo(() => {
    const grown = growth(all, from);
    const each = tracks.map((t) => ({ t, start: Math.max(from, startOf(t)), grown: startOf(t) < 0 ? [] : growth(t, Math.max(from, startOf(t))) }));
    const nifty = niftyGrowth(c, from);
    const fall = falls(grown);
    const rows = c.days.slice(from).map((day, i) => {
      const d = from + i;
      return {
        day, value: all.value[d], cost: all.cost[d], gain: all.gain[d], ret: dayReturn(all, d) * 100, all: grown[i], nifty: nifty[i], fall: fall[i],
        ...Object.fromEntries(each.flatMap(({ t, start, grown: g }) => [[`v_${t.id}`, t.value[d]], [`g_${t.id}`, d >= start && g.length ? g[d - start] : null]])),
      };
    });
    return { rows, sum: summary(all, c, from), nifty: nifty.at(-1) ?? 0, bars: steps(all, c, from, step), stocks: byStock(all, from), months: steps(all, c, begin, "month") };
  }, [all, tracks, c, from, begin, step]);
  const { sum: s } = x;
  // On long periods a tick is the first trading day of a month, so no month is named twice.
  const firsts = shownDays > 130 ? x.rows.filter((r, i) => i && r.day.slice(0, 7) !== x.rows[i - 1].day.slice(0, 7)).map((r) => r.day) : undefined;
  const axis = <XAxis dataKey="day" {...axisProps} ticks={firsts} tickFormatter={(d: string) => (firsts ? monthName(d.slice(0, 7)) : formatDateIST(d).replace(/ \d{4}$/, ""))} interval="preserveStart" minTickGap={24} />;
  const since = formatDateIST(c.days[from]);
  const lines = many ? tracks.map((t) => ({ key: `g_${t.id}`, name: t.name, color: color(t.id) })) : [{ key: "all", name: tracks[0].name, color: color(tracks[0].id) }];
  const top = x.stocks.filter((r) => r.gain > 0).slice(0, 6);
  const low = x.stocks.filter((r) => r.gain < 0).slice(-6);

  return (
    <>
      <div className={cn(STAT_GROUP, "grid-cols-2 lg:grid-cols-6")}>
        <Stat label="Value" value={rupees(s.value)} sub={s.before ? `${rupees(s.before)} before ${since}` : `since ${since}`} />
        <Stat label="Gain in this period" value={signedINR(s.gain)} tone={tone(s.gain)} sub={real ? Math.abs(s.net) < 1 ? "nothing added or taken out" : `${rupees(Math.abs(s.net))} ${s.net > 0 ? "put in" : "taken out"}` : "with dividends"} />
        <Stat label="Return" value={pct(s.pct)} tone={tone(s.pct)} sub={`NIFTY ${pct(x.nifty)}`} help="Time-weighted: money that you add or take out does not change it, so it can be compared with NIFTY. NIFTY is without dividends." />
        <Stat label="Deepest fall" value={formatPct(s.fall, { decimals: 1 })} tone={tone(s.fall)} sub="from a high to the next low" />
        <Stat label="Best day" value={s.best ? signedINR(s.best.gain) : DASH} tone={tone(s.best?.gain ?? 0)} sub={s.best ? formatDateIST(s.best.day) : ""} />
        <Stat label="Worst day" value={s.worst ? signedINR(s.worst.gain) : DASH} tone={tone(s.worst?.gain ?? 0)} sub={s.worst ? formatDateIST(s.worst.day) : ""} />
      </div>
      {all.unpriced.length ? <p className="text-body-sm text-warning">Without daily prices, so not in these charts: {all.unpriced.slice(0, 8).join(", ")}.</p> : null}

      <Panel title="Account value" subtitle={many ? "At each day's close, one colour for each portfolio." : "At each day's close."} bodyClassName="space-y-2">
        <Plot label={`Account value from ${since}: now ${rupees(s.value)}`} height="h-[280px]">
          <ComposedChart data={x.rows} margin={margin}>
            <CartesianGrid {...gridProps} />
            {axis}
            <YAxis {...axisProps} width={56} tickFormatter={compactAxisTick} domain={many ? [0, "auto"] : ["auto", "auto"]} />
            <Tooltip {...plainTooltip} cursor={tooltipCursor} labelFormatter={(d: string) => formatDateIST(d)} formatter={(v: number, name: string) => [rupees(v), name]} />
            {many
              ? tracks.map((t) => <Area key={t.id} type="linear" dataKey={`v_${t.id}`} name={t.name} stackId="v" stroke={color(t.id)} strokeWidth={1.5} fill={color(t.id)} fillOpacity={0.35} isAnimationActive={false} />)
              : <Line type="linear" dataKey="value" name="Value" stroke={lines[0].color} strokeWidth={2} dot={false} isAnimationActive={false} />}
            {real ? <Line type="stepAfter" dataKey="cost" name="Invested" stroke={chartColors.muted} strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} /> : null}
          </ComposedChart>
        </Plot>
        <Legend items={[...(many ? lines : [{ name: "Value", color: lines[0].color }]), ...(real ? [{ name: "Invested in the shares held", color: chartColors.muted, dashed: true }] : [])]} />
      </Panel>

      <Panel title={`Gain or loss of ${EACH[step]}`} subtitle={`${s.up} of ${s.days} days ended higher. Purchases and sales are not counted as gains.${step === "day" ? "" : " Choose 6M or less to see single days."}${step === "week" ? " A week is named by its Monday." : ""}`}>
        <Columns label={`Gain or loss of ${EACH[step]} from ${since}`} data={x.bars.map((b) => ({ label: step === "month" ? monthName(b.key) : formatDateIST(b.key), gain: b.gain }))} series={[{ key: "gain", name: "Gain" }]} format={signedINR} height="h-[200px]" />
      </Panel>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Return against NIFTY" subtitle="Growth since the start of the period, without the effect of money added or taken out." bodyClassName="space-y-2">
          <Plot label={`Return ${pct(s.pct)}, NIFTY ${pct(x.nifty)}`}>
            <LineChart data={x.rows} margin={margin}>
              <CartesianGrid {...gridProps} />
              {axis}
              <YAxis {...axisProps} width={48} tickFormatter={(v: number) => `${v}%`} />
              <ReferenceLine y={0} stroke={chartColors.axis} />
              <Tooltip {...plainTooltip} cursor={tooltipCursor} labelFormatter={(d: string) => formatDateIST(d)} formatter={(v: number, name: string) => [pct(v), name]} />
              <Line type="linear" dataKey="nifty" name="NIFTY" stroke={chartColors.muted} strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive={false} />
              {lines.map((l) => <Line key={l.key} type="linear" dataKey={l.key} name={l.name} stroke={l.color} strokeWidth={2} dot={false} isAnimationActive={false} />)}
            </LineChart>
          </Plot>
          <Legend items={[...lines, { name: "NIFTY", color: chartColors.muted, dashed: true }]} />
        </Panel>
        <Panel title="Falls from the highest point" subtitle={`How far below its best the account was${many ? ", all portfolios together" : ""}.`}>
          <Plot label={`Deepest fall ${formatPct(s.fall, { decimals: 1 })}`}>
            <AreaChart data={x.rows} margin={margin}>
              <CartesianGrid {...gridProps} />
              {axis}
              <YAxis {...axisProps} width={48} tickFormatter={(v: number) => `${v}%`} domain={["auto", 0]} />
              <Tooltip {...plainTooltip} cursor={tooltipCursor} labelFormatter={(d: string) => formatDateIST(d)} formatter={(v: number) => [formatPct(v, { decimals: 1 }), "Below the highest point"]} />
              <Area type="linear" dataKey="fall" stroke={chartColors.bearish} strokeWidth={1.5} fill={chartColors.bearish} fillOpacity={0.15} isAnimationActive={false} />
            </AreaChart>
          </Plot>
        </Panel>
      </div>

      {many ? <Compare tracks={tracks} all={all} c={c} from={from} color={color} nifty={x.nifty} /> : null}

      <div className="grid gap-3 xl:grid-cols-[2fr_3fr]">
        <Panel title="Stocks behind the gain" subtitle={`Since ${since}, with dividends${x.stocks.length > top.length + low.length ? ". The largest on each side" : ""}.`}>
          {x.stocks.length ? <BarList rows={[...top, ...low].map((r) => ({ name: r.symbol, value: r.gain }))} format={signedINR} /> : <EmptyState title="No gain or loss yet" />}
        </Panel>
        <Panel title="Return of each month" subtitle="Everything since the start, whatever period is chosen." bodyClassName="p-0">
          <MonthTable months={x.months} />
        </Panel>
      </div>
    </>
  );
}

function Compare({ tracks, all, c, from, color, nifty }: { tracks: Track[]; all: Track; c: Closes; from: number; color: (id: string) => string; nifty: number }) {
  const rows = [...tracks, all].filter((t) => startOf(t) >= 0).map((t) => ({ t, start: startOf(t), s: summary(t, c, Math.max(from, startOf(t))) }));
  const total = all.value.at(-1) ?? 0;
  return (
    <Panel title="Portfolios compared" subtitle={`NIFTY did ${pct(nifty)} in this period.`} bodyClassName="p-0">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              {["Portfolio", "Value", "Share", "Gain", "Return", "Deepest fall", "Swing in a year", "Days up"].map((h, i) => <TableHead key={h} className={cn("whitespace-nowrap", i ? "text-right" : "sticky left-0 z-10 bg-card")}>{h}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(({ t, start, s }) => (
              <TableRow key={t.id} className={cn(t === all && "font-semibold")}>
                <TableCell className={cn("whitespace-nowrap font-semibold", STICKY_CELL)}>
                  {t === all ? null : <span aria-hidden="true" className="mr-2 inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: color(t.id) }} />}
                  {t.name}
                  {start > from ? <span className="ml-1 font-normal text-muted-foreground">since {formatDateIST(c.days[start])}</span> : null}
                </TableCell>
                {[rupees(s.value), total ? formatPct((s.value / total) * 100, { decimals: 0 }) : DASH].map((v, i) => <TableCell key={i} className="text-right tabular-nums">{v}</TableCell>)}
                <TableCell className={cn("text-right tabular-nums", signedClass(s.gain))}>{signedINR(s.gain)}</TableCell>
                <TableCell className={cn("text-right tabular-nums", signedClass(s.pct))}>{pct(s.pct)}</TableCell>
                {[formatPct(s.fall, { decimals: 1 }), s.swing === null ? DASH : `±${formatPct(s.swing, { decimals: 0 })}`, s.days ? `${s.up} of ${s.days}` : DASH].map((v, i) => <TableCell key={i} className="text-right tabular-nums">{v}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </Panel>
  );
}

/** One row a year. The stronger the colour, the larger the month's gain or loss; 10% is full. */
function MonthTable({ months }: { months: Array<{ key: string; pct: number }> }) {
  const of = new Map(months.map((m) => [m.key, m.pct]));
  const years = [...new Set(months.map((m) => m.key.slice(0, 4)))].reverse();
  const cell = (v: number | undefined, key: string, bold = false) => (
    <TableCell key={key} className={cn("px-1 text-center text-body-sm tabular-nums", bold && "font-semibold")} style={v === undefined ? undefined : { background: tokenColor(v < 0 ? "bearish" : "bullish", Math.min(1, Math.abs(v) / 10) * 0.35) }}>
      {v === undefined ? "" : formatPct(v, { decimals: 1, signed: true }).replace("%", "")}
    </TableCell>
  );
  return (
    <div className="max-h-[24rem] overflow-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 z-10 bg-card px-2">%</TableHead>
            {[...MONTHS, "Year"].map((m) => <TableHead key={m} className="px-1 text-center">{m}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {years.map((y) => {
            const own = MONTHS.map((_, i) => of.get(`${y}-${String(i + 1).padStart(2, "0")}`));
            return (
              <TableRow key={y}>
                <TableCell className={cn("px-2 font-semibold", STICKY_CELL)}>{y}</TableCell>
                {own.map((v, i) => cell(v, MONTHS[i]))}
                {cell((own.reduce<number>((a, v) => a * (1 + (v ?? 0) / 100), 1) - 1) * 100, "Year", true)}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
