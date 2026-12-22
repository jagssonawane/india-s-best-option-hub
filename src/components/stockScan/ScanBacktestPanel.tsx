import { useEffect, useRef, useState } from "react";
import { Download, Play, Square } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Segmented } from "@/components/strategy/Segmented";
import {
  axisProps,
  chartColors,
  gridProps,
  tokenColor,
  tooltipCursor,
  tooltipItemStyle,
  tooltipLabelStyle,
  tooltipStyle,
} from "@/lib/chartTheme";
import { reportBacktest } from "@/lib/alerts/serverEngine";
import { downloadText } from "@/lib/download";
import { addCalendarDays, formatDateIST } from "@/lib/options";
import { finishedBars, lastFinishedDay, type SeriesMap } from "@/lib/stockScan/candles";
import { HOLDS, runScanBacktest, type ScanBacktestParams, type ScanBacktestResult } from "@/lib/stockScan/scanBacktest";
import type { StockScanner } from "@/lib/stockScan/scanners";
import { cn } from "@/lib/utils";
import { PANEL, num, pct, toCsv, toneOf } from "./format";
import { LoadProgress, Stat } from "./parts";

const SHOWN = 100;

/** Tests the chosen scanner on the candles already loaded. Mount with a `key` per scanner. */
export function ScanBacktestPanel({
  scanner,
  series,
  sample,
}: {
  scanner: StockScanner;
  series: SeriesMap;
  sample: boolean;
}) {
  const end = lastFinishedDay();
  const [p, setP] = useState<ScanBacktestParams>({
    from: addCalendarDays(end, -365),
    to: end,
    hold: 5,
    side: "long",
    entry: "next_open",
  });
  const [progress, setProgress] = useState<[number, number] | null>(null);
  const [out, setOut] = useState<{ result: ScanBacktestResult; params: ScanBacktestParams } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);
  useEffect(() => () => void (run.current += 1), []);

  const start = async () => {
    if (!p.from || !p.to || p.from > p.to) return setError("The start day must be on or before the end day.");
    setError(null);
    const id = ++run.current;
    let paused = performance.now();
    const finished = new Map([...series].map(([s, bars]) => [s, finishedBars(bars)]));
    try {
      const result = await runScanBacktest(scanner, finished, p, async (done, total) => {
        if (run.current !== id) throw new Error("cancelled");
        if (performance.now() - paused < 40) return;
        setProgress([done, total]);
        await new Promise((r) => setTimeout(r));
        paused = performance.now();
      });
      setOut({ result, params: p });
      if (!sample)
        reportBacktest(`${scanner.name} scan`, {
          trades: result.trades.length,
          winRate: result.winRate,
          result: `average ${result.avg === null ? "none" : pct(result.avg)}`,
        });
    } catch (e) {
      if (run.current === id) setError(e instanceof Error ? e.message : "The backtest stopped.");
    } finally {
      if (run.current === id) setProgress(null);
    }
  };
  const cancel = () => {
    run.current += 1;
    setProgress(null);
  };

  const r = out?.result;
  const last = r?.curve[r.curve.length - 1]?.value ?? 0;
  const color = last >= 0 ? chartColors.bullish : chartColors.bearish;
  return (
    <section className="space-y-3" aria-label={`Backtest of ${scanner.name}`}>
      <form
        className={cn(PANEL, "flex flex-wrap items-end gap-3 p-3")}
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        {(["from", "to"] as const).map((k) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`sb-${k}`} className="text-label text-muted-foreground">
              {k === "from" ? "From" : "To"}
            </Label>
            <Input
              id={`sb-${k}`}
              type="date"
              max={end}
              value={p[k]}
              onChange={(e) => setP({ ...p, [k]: e.target.value })}
              className="w-40"
            />
          </div>
        ))}
        <div className="space-y-1">
          <p className="text-label text-muted-foreground">Hold (sessions)</p>
          <Segmented
            ariaLabel="Holding period"
            value={String(p.hold)}
            onChange={(v) => setP({ ...p, hold: Number(v) })}
            options={HOLDS.map((h) => ({ value: String(h), label: String(h) }))}
            size="md"
          />
        </div>
        <div className="space-y-1">
          <p className="text-label text-muted-foreground">Side</p>
          <Segmented
            ariaLabel="Side"
            value={p.side}
            onChange={(side) => setP({ ...p, side })}
            options={[
              { value: "long", label: "Long" },
              { value: "short", label: "Short" },
            ]}
            size="md"
          />
        </div>
        <div className="space-y-1">
          <p className="text-label text-muted-foreground">Enter at</p>
          <Segmented
            ariaLabel="Entry"
            value={p.entry}
            onChange={(entry) => setP({ ...p, entry })}
            options={[
              { value: "next_open", label: "Next open" },
              { value: "close", label: "Same close" },
            ]}
            size="md"
          />
        </div>
        {progress ? (
          <Button type="button" variant="secondary" onClick={cancel}>
            <Square aria-hidden="true" /> Cancel
          </Button>
        ) : (
          <Button type="submit">
            <Play aria-hidden="true" /> Run backtest
          </Button>
        )}
      </form>
      {error ? (
        <p role="alert" className="rounded-md bg-wash-loss px-3 py-2 text-body-sm text-bearish">
          {error}
        </p>
      ) : null}
      {progress ? <LoadProgress done={progress[0]} total={progress[1]} label="Replaying past days" /> : null}

      {out && r ? (
        r.trades.length === 0 ? (
          <p className={cn(PANEL, "p-4 text-body-sm text-muted-foreground")}>
            No finished signals in this period
            {r.stillOpen
              ? `; ${r.stillOpen} signal${r.stillOpen === 1 ? " is" : "s are"} too recent to have closed`
              : ""}
            . Try a longer period or a shorter hold.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-8">
              <Stat
                label="Signals"
                value={num(r.trades.length, 0)}
                hint={r.stillOpen ? `${r.stillOpen} still open` : undefined}
              />
              <Stat label="Win rate" value={pct(r.winRate, 1).replace("+", "")} />
              <Stat label="Average" value={pct(r.avg)} tone={toneOf(r.avg)} />
              <Stat label="Median" value={pct(r.median)} tone={toneOf(r.median)} />
              <Stat label="Profit factor" value={num(r.profitFactor)} />
              <Stat
                label="All stocks"
                value={pct(r.marketAvg)}
                tone={toneOf(r.marketAvg)}
                hint="Same hold, every day"
              />
              <Stat label="Edge" value={pct(r.edge)} tone={toneOf(r.edge)} hint="Average − all stocks" />
              <Stat
                label="Best / worst"
                value={`${pct(Math.max(...r.trades.map((t) => t.ret)), 0)} / ${pct(Math.min(...r.trades.map((t) => t.ret)), 0)}`}
              />
            </dl>
            <figure className={cn(PANEL, "p-4")}>
              <figcaption className="mb-2 text-body-sm text-muted-foreground">
                Sum of every signal's return, in percentage points, by exit day{sample ? " · sample data" : ""}
              </figcaption>
              <div className="h-[220px]" aria-hidden="true">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={r.curve} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis
                      dataKey="day"
                      {...axisProps}
                      minTickGap={48}
                      tickFormatter={(d: string) => formatDateIST(d).slice(0, 6)}
                    />
                    <YAxis {...axisProps} width={48} />
                    <ReferenceLine y={0} stroke={tokenColor("muted-foreground", 0.6)} strokeDasharray="4 4" />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelStyle={tooltipLabelStyle}
                      itemStyle={tooltipItemStyle}
                      cursor={tooltipCursor}
                      labelFormatter={(d: string) => formatDateIST(d)}
                      formatter={(v: number) => [`${num(v, 1)} pts`, "Running total"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={color}
                      strokeWidth={2}
                      fill={color}
                      fillOpacity={0.12}
                      isAnimationActive={false}
                      dot={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </figure>
            <div className={PANEL}>
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                <p className="text-body-sm text-muted-foreground">
                  {r.trades.length > SHOWN ? `Latest ${SHOWN} of ${num(r.trades.length, 0)} signals` : "Every signal"},
                  before charges
                </p>
                <Button
                  size="pill"
                  variant="secondary"
                  onClick={() =>
                    downloadText(
                      `scan_backtest_${scanner.id}${sample ? "_SAMPLE" : ""}.csv`,
                      toCsv(
                        ["symbol", "signal_day", "exit_day", "entry", "exit", "return_pct"],
                        r.trades.map((t) => [
                          t.symbol,
                          t.signalDay,
                          t.exitDay,
                          t.entry.toFixed(2),
                          t.exit.toFixed(2),
                          t.ret.toFixed(3),
                        ]),
                      ),
                    )
                  }
                >
                  <Download aria-hidden="true" /> Export CSV
                </Button>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Symbol</TableHead>
                    <TableHead>Signal</TableHead>
                    <TableHead>Exit</TableHead>
                    <TableHead className="text-right">Entry</TableHead>
                    <TableHead className="text-right">Exit price</TableHead>
                    <TableHead className="text-right">Return</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {r.trades
                    .slice(-SHOWN)
                    .reverse()
                    .map((t) => (
                      <TableRow key={`${t.symbol}${t.signalDay}`}>
                        <TableCell className="py-2 font-semibold">{t.symbol}</TableCell>
                        <TableCell className="whitespace-nowrap py-2">{formatDateIST(t.signalDay)}</TableCell>
                        <TableCell className="whitespace-nowrap py-2">{formatDateIST(t.exitDay)}</TableCell>
                        <TableCell className="py-2 text-right">{num(t.entry)}</TableCell>
                        <TableCell className="py-2 text-right">{num(t.exit)}</TableCell>
                        <TableCell className={cn("py-2 text-right", toneOf(t.ret))}>{pct(t.ret)}</TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </div>
            <p className="text-body-sm text-muted-foreground">
              Each past day uses only the candles known by then. Today's F&amp;O list is applied to the past, so stocks
              that have since left it are missing and results look better than they were.
            </p>
          </>
        )
      ) : null}
    </section>
  );
}
