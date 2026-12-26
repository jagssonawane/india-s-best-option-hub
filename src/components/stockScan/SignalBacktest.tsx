import { useId, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Segmented } from "@/components/strategy/Segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { axisProps, gridProps, tokenColor, tooltipCursor, tooltipItemStyle, tooltipLabelStyle, tooltipStyle } from "@/lib/chartTheme";
import { downloadText } from "@/lib/download";
import { formatDateIST } from "@/lib/options";
import { splitByDay, type SeriesMap } from "@/lib/stockScan/candles";
import { backtestSignals, type SignalPlan } from "@/lib/stockScan/signalBacktest";
import { useSeries } from "@/lib/stockScan/useSeries";
import { cn } from "@/lib/utils";
import { clock, type IntradayRow } from "../../../server/engine/shared/intradayScan.mjs";
import { PANEL, num, rupees, toCsv, toneOf } from "./format";
import { LoadError, LoadProgress, Stat } from "./parts";

const WHY = { stop: "Stop", target: "Target", time: "Time", rules: "Screener's rules" };
const SHOWN = 100;
/** A number inside the limits; null when the box is empty; undefined when it cannot be used. */
const read = (text: string, min: number, max: number) => (text.trim() === "" ? null : Number(text) >= min && Number(text) <= max ? Number(text) : undefined);

/** Tests the listed signals with the user's own amount and exits. Without `candles` it loads those of the signalled stocks. */
export function SignalBacktest({ rows, candles, name }: { rows: readonly IntradayRow[]; candles?: ReadonlyMap<string, SeriesMap>; name: string }) {
  const uid = useId();
  const [exits, setExits] = useState<SignalPlan["exits"]>("rules");
  const [text, setText] = useState({ capital: "10000", stop: "1", target: "2", perDay: "" });
  const [exitAt, setExitAt] = useState("15:15");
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
  const result = useMemo(
    () =>
      valid && (!own || byDay)
        ? backtestSignals(rows, (day, symbol) => byDay?.get(day)?.get(symbol), { capital: capital as number, exits, stop: stop ?? null, target: target ?? null, exitAt: at, perDay: perDay === null ? null : Math.floor(perDay as number) })
        : null,
    [rows, byDay, valid, own, capital, exits, stop, target, at, perDay],
  );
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
      {r && n === 0 ? <p className="text-body-sm text-muted-foreground">None of these signals has a result yet.</p> : null}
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
              Trades{n > SHOWN ? `, the last ${SHOWN} of ${n}` : ` (${n})`}
            </summary>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                downloadText(
                  `backtest_${name}.csv`,
                  toCsv(["day", "symbol", "side", "signal", "entry", "exit", "closed_by", "net"], r.trades.map((t) => [t.day, t.symbol, t.side, clock(t.signalAt), t.entry.toFixed(2), t.exit.toFixed(2), t.why, t.net.toFixed(2)])),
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
                </TableRow>
              </TableHeader>
              <TableBody>
                {r.trades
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
