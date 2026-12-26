import { useId, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Segmented } from "@/components/strategy/Segmented";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { axisProps, gridProps, tokenColor, tooltipCursor, tooltipItemStyle, tooltipLabelStyle, tooltipStyle } from "@/lib/chartTheme";
import { downloadText } from "@/lib/download";
import { formatDateIST } from "@/lib/options";
import { splitByDay, type SeriesMap } from "@/lib/stockScan/candles";
import { CIRCUMSTANCES, SINCE_2022, backtestSignals, studyCircumstances, type SignalPlan } from "@/lib/stockScan/signalBacktest";
import { useSeries } from "@/lib/stockScan/useSeries";
import { cn } from "@/lib/utils";
import { clock, type IntradayRow, type IntradayScanner } from "../../../server/engine/shared/intradayScan.mjs";
import { PANEL, num, rupees, toCsv, toneOf } from "./format";
import { LoadError, LoadProgress, Stat } from "./parts";

const WHY = { stop: "Stop", target: "Target", time: "Time", rules: "Screener's rules" };
const SHOWN = 100;
/** A number inside the limits; null when the box is empty; undefined when it cannot be used. */
const read = (text: string, min: number, max: number) => (text.trim() === "" ? null : Number(text) >= min && Number(text) <= max ? Number(text) : undefined);

const VERDICT = { worse: { label: "Worse in both halves", variant: "bearish" }, unclear: { label: "No clear effect", variant: "neutral" }, few: { label: "Too few trades", variant: "neutral" } } as const;

/** What the failed signals had in common, and a switch to leave such signals out of the backtest above. */
function Study({ trades, scanner, skip, onSkip, measured, capital }: { trades: Parameters<typeof studyCircumstances>[0]; scanner: IntradayScanner; skip: string[]; onSkip: (ids: string[]) => void; measured: boolean; capital: number }) {
  const uid = useId();
  const rows = useMemo(() => studyCircumstances(trades, scanner), [trades, scanner]);
  const long = SINCE_2022[scanner];
  if (!measured) return <p className="text-body-sm text-muted-foreground">These days were saved before the screener noted the circumstances of a signal. Use Backtest for the same days to see why signals failed.</p>;
  return (
    <section aria-labelledby={`${uid}-h`} className="space-y-2">
      <h3 id={`${uid}-h`} className="text-body font-semibold">
        Why signals failed
      </h3>
      <p className="text-body-sm text-muted-foreground">
        All were known when the signal came. Tick one to leave such signals out of the figures below. "Worse in both halves" means they earned less than the others in the first and in the second half of your days; with few trades that can still be chance.
      </p>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="px-3">Leave out</TableHead>
            <TableHead className="px-3">At the signal</TableHead>
            <TableHead className="px-3 text-right">Trades</TableHead>
            <TableHead className="px-3 text-right">Won</TableHead>
            <TableHead className="px-3 text-right">Average</TableHead>
            <TableHead className="px-3 text-right" title="The trades without this circumstance">Others</TableHead>
            <TableHead className="px-3">Your days</TableHead>
            <TableHead className="px-3 text-right" title={`${num(long.n, 0)} signals from 2022 to 2026, screener's rules`}>Since 2022</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map(({ circumstance: c, with: a, without: b, verdict }) => (
            <TableRow key={c.id}>
              <TableCell className="px-3 py-2">
                <Checkbox id={`${uid}-${c.id}`} aria-label={`Leave out: ${c.label}`} checked={skip.includes(c.id)} onCheckedChange={(on) => onSkip(on === true ? [...skip, c.id] : skip.filter((x) => x !== c.id))} />
              </TableCell>
              <TableCell className="min-w-[220px] px-3 py-2 font-sans">
                <label htmlFor={`${uid}-${c.id}`}>{c.label}</label>
              </TableCell>
              <TableCell className="px-3 py-2 text-right">{num(a.n, 0)}</TableCell>
              <TableCell className="px-3 py-2 text-right">{a.n ? `${num((a.won / a.n) * 100, 0)}%` : num(null)}</TableCell>
              <TableCell className={cn("px-3 py-2 text-right", toneOf(a.n ? a.avg : null))}>{a.n ? rupees(a.avg) : num(null)}</TableCell>
              <TableCell className="px-3 py-2 text-right">{b.n ? rupees(b.avg) : num(null)}</TableCell>
              <TableCell className="px-3 py-2">
                <Badge variant={VERDICT[verdict].variant}>{VERDICT[verdict].label}</Badge>
              </TableCell>
              <TableCell className="px-3 py-2 text-right">
                {c.since2022.won}% won, {rupees((c.since2022.avg * capital) / 10_000)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <p className="text-body-sm text-muted-foreground">
        All {num(long.n, 0)} signals since 2022: {long.won}% won, {rupees((long.avg * capital) / 10_000)} each after charges. Leaving some out made the loss smaller, not a profit, and most of these differences are small enough to be chance.
      </p>
    </section>
  );
}

/** Tests the listed signals with the user's own amount and exits. Without `candles` it loads those of the signalled stocks. */
export function SignalBacktest({ rows, candles, name }: { rows: readonly IntradayRow[]; candles?: ReadonlyMap<string, SeriesMap>; name: string }) {
  const uid = useId();
  const [exits, setExits] = useState<SignalPlan["exits"]>("rules");
  const [text, setText] = useState({ capital: "10000", stop: "1", target: "2", perDay: "" });
  const [exitAt, setExitAt] = useState("15:15");
  const [skip, setSkip] = useState<string[]>([]);
  const [failedOnly, setFailedOnly] = useState(false);
  const days = useMemo(() => rows.map((r) => r.day).sort(), [rows]);
  const symbols = useMemo(() => [...new Set(rows.map((r) => r.symbol))].sort(), [rows]);
  const own = exits === "own";
  const loaded = useSeries({ symbols, interval: "5", from: days[0] ?? "", to: days[days.length - 1], history: true, enabled: own && !candles && days.length > 0 });
  const byDay = useMemo(() => candles ?? (loaded.data && loaded.data.source !== "sample" ? splitByDay(loaded.data.series) : null), [candles, loaded.data]);

  const capital = read(text.capital, 1000, 1e7) ?? undefined;
  const stop = read(text.stop, 0.1, 20);
  const target = read(text.target, 0.1, 50);
  const perDay = read(text.perDay, 1, 100);
  const [hh, mm] = exitAt.split(":").map(Number);
  const at = hh * 60 + mm;
  const valid = capital !== undefined && perDay !== undefined && (!own || (stop !== undefined && target !== undefined && at >= 570 && at <= 915));
  const [result, everything] = useMemo(() => {
    if (!valid || (own && !byDay)) return [null, null];
    const run = (without: string[], most: number | null) =>
      backtestSignals(rows, (day, symbol) => byDay?.get(day)?.get(symbol), { capital: capital as number, exits, stop: stop ?? null, target: target ?? null, exitAt: at, perDay: most, skip: without });
    return [run(skip, perDay === null ? null : Math.floor(perDay as number)), run([], null)];
  }, [rows, byDay, valid, own, capital, exits, stop, target, at, perDay, skip]);
  const scanner = rows[0]?.scanner ?? "r1r3";
  const box = (k: keyof typeof text, label: string, placeholder?: string) => (
    <div className="space-y-1">
      <Label htmlFor={`${uid}-${k}`} className="text-label text-muted-foreground">
        {label}
      </Label>
      <Input id={`${uid}-${k}`} type="number" inputMode="decimal" step="any" value={text[k]} placeholder={placeholder} onChange={(e) => setText({ ...text, [k]: e.target.value })} className="w-32" />
    </div>
  );
  const r = result;
  const n = r?.trades.length ?? 0;
  const listed = r ? (failedOnly ? r.trades.filter((t) => t.net <= 0) : r.trades) : [];
  const ends = (status: IntradayRow["status"][]) => rows.filter((x) => status.includes(x.status)).length;
  const nameOf = (id: string) => CIRCUMSTANCES[scanner].find((c) => c.id === id)?.label ?? id;
  return (
    <section className={cn(PANEL, "space-y-3 p-4")} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="text-headline">
        Backtest these signals
      </h2>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1">
          <p className="text-label text-muted-foreground">Exit</p>
          <Segmented
            ariaLabel="Exit"
            value={exits}
            onChange={setExits}
            options={[
              { value: "rules", label: "Screener's rules" },
              { value: "own", label: "My stop and target" },
            ]}
            size="md"
          />
        </div>
        {box("capital", "₹ per signal")}
        {own ? (
          <>
            {box("stop", "Stop, %", "None")}
            {box("target", "Target, %", "None")}
            <div className="space-y-1">
              <Label htmlFor={`${uid}-at`} className="text-label text-muted-foreground">
                Close at
              </Label>
              <Input id={`${uid}-at`} type="time" min="09:30" max="15:15" step={300} value={exitAt} onChange={(e) => setExitAt(e.target.value)} className="w-32" />
            </div>
          </>
        ) : null}
        {box("perDay", "Most trades a day", "All")}
      </div>
      {!valid ? (
        <p className="text-body-sm text-warning" role="status">
          Use ₹1,000 to ₹1 crore per signal, a stop of 0.1 to 20%, a target of 0.1 to 50%, a time from 09:30 to 15:15 and at least one trade a day.
        </p>
      ) : null}
      {own && !candles && loaded.isPending ? <LoadProgress {...loaded.progress} label="Loading the candles of these signals" /> : null}
      {own && !candles && loaded.isError ? <LoadError error={loaded.error} onRetry={() => void loaded.refetch()} /> : null}
      <p className="text-body-sm text-muted-foreground">
        How the signals ended by the screener's rules: {ends(["target"])} reached {scanner === "fire" ? "S2" : "R3"}, {scanner === "fire" ? "" : `${ends(["stopped"])} were stopped, `}
        {ends(["closed", "invalid"])} did neither by 15:15.
      </p>
      {r && n === 0 ? <p className="text-body-sm text-muted-foreground">{skip.length ? "No signal is left with these circumstances left out." : "None of these signals has a result yet."}</p> : null}
      {everything?.trades.length ? <Study trades={everything.trades} scanner={scanner} skip={skip} onSkip={setSkip} measured={rows.some((x) => x.facts)} capital={capital as number} /> : null}
      {r && n > 0 ? (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
            <Stat label="Net result" value={rupees(r.net)} tone={toneOf(r.net)} hint="After charges" />
            <Stat label="Trades" value={num(n, 0)} hint={r.left ? `${r.left} without a result` : `${r.curve.length} days`} />
            <Stat label="Won" value={`${num((r.won / n) * 100, 0)}%`} hint={`${r.won} of ${n}`} />
            <Stat label="Average trade" value={rupees(r.net / n)} tone={toneOf(r.net)} />
            <Stat label="Profit factor" value={num(r.pf)} hint="Money won ÷ lost" />
            <Stat label="Worst fall" value={rupees(-r.fall)} hint="Of the running total" />
          </dl>
          {r.curve.length > 1 ? (
            <figure>
              <figcaption className="mb-1 text-body-sm text-muted-foreground">
                Running total by day. First half of the days {rupees(r.halves[0])}, second half {rupees(r.halves[1])}.
              </figcaption>
              <div className="h-[200px]" role="img" aria-label={`Running total, ending at ${rupees(r.net)}`}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={r.curve} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="day" {...axisProps} minTickGap={48} tickFormatter={(d: string) => formatDateIST(d).slice(0, 6)} />
                    <YAxis {...axisProps} width={64} />
                    <ReferenceLine y={0} stroke={tokenColor("muted-foreground", 0.6)} strokeDasharray="4 4" />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} itemStyle={tooltipItemStyle} cursor={tooltipCursor} formatter={(v: number) => [rupees(v), "Total"]} labelFormatter={(d: string) => formatDateIST(d)} />
                    <Area dataKey="value" type="linear" isAnimationActive={false} stroke={tokenColor(r.net >= 0 ? "bullish" : "bearish")} fill={tokenColor(r.net >= 0 ? "bullish" : "bearish", 0.12)} strokeWidth={1.75} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </figure>
          ) : null}
          {n < 30 ? <p className="text-body-sm text-warning">Only {n} trades: too few to judge the plan. Choose a longer period.</p> : null}
          <details>
            <summary className="cursor-pointer text-body-sm font-semibold">
              Trades{listed.length > SHOWN ? `, the last ${SHOWN} of ${listed.length}` : ` (${listed.length})`}
            </summary>
            <label className="mr-3 inline-flex items-center gap-2 text-body-sm">
              <Checkbox checked={failedOnly} onCheckedChange={(on) => setFailedOnly(on === true)} /> Only the ones that lost
            </label>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                downloadText(
                  `backtest_${name}.csv`,
                  toCsv(["day", "symbol", "side", "signal", "entry", "exit", "closed_by", "net", "against_it"], listed.map((t) => [t.day, t.symbol, t.side, clock(t.signalAt), t.entry.toFixed(2), t.exit.toFixed(2), t.why, t.net.toFixed(2), t.against.map(nameOf).join("; ")])),
                )
              }
            >
              <Download aria-hidden="true" /> Export CSV
            </Button>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-3">Stock</TableHead>
                  <TableHead className="px-3">Signal</TableHead>
                  <TableHead className="px-3 text-right">Entry</TableHead>
                  <TableHead className="px-3 text-right">Exit</TableHead>
                  <TableHead className="px-3">Closed by</TableHead>
                  <TableHead className="px-3 text-right">Net</TableHead>
                  <TableHead className="px-3">What was against it</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listed
                  .slice(-SHOWN)
                  .reverse()
                  .map((t) => (
                    <TableRow key={`${t.day}${t.symbol}`}>
                      <TableCell className="px-3 py-2 font-semibold">{t.symbol}</TableCell>
                      <TableCell className="px-3 py-2">
                        {t.side === "BUY" ? "Buy" : "Sell"}, {formatDateIST(t.day)} {clock(t.signalAt)}
                      </TableCell>
                      <TableCell className="px-3 py-2 text-right">{num(t.entry)}</TableCell>
                      <TableCell className="px-3 py-2 text-right">{num(t.exit)}</TableCell>
                      <TableCell className="px-3 py-2">{WHY[t.why]}</TableCell>
                      <TableCell className={cn("px-3 py-2 text-right", toneOf(t.net))}>{rupees(t.net)}</TableCell>
                      <TableCell className="min-w-[220px] px-3 py-2 font-sans text-body-sm text-muted-foreground">{t.against.map(nameOf).join(". ")}</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </details>
          <p className="text-body-sm text-muted-foreground">
            In at the signal's price, no slippage. A stop and a target inside one 5-minute candle count as the stop. Past results do not predict future returns.
          </p>
        </>
      ) : null}
    </section>
  );
}
