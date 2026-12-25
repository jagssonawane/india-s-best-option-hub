import { useId, useState, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Download, Play, RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { SourceBadge } from "@/components/option-chain/SourceBadge";
import { PANEL, num, pct, rupees, toCsv, toneOf } from "@/components/stockScan/format";
import { Disclaimer, LoadError, Stat } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDefaultChargesBroker } from "@/hooks/useDefaultChargesBroker";
import {
  DEFAULT_EMA,
  EMA_MODES,
  ENTRY_CUTOFFS,
  ENTRY_STARTS,
  emaProblem,
  isOptionMode,
  pairBars,
  runEma,
  type EmaConfig,
  type EmaMode,
  type EmaTimeframe,
} from "@/lib/backtest/emaCross";
import { reportBacktest } from "@/lib/alerts/serverEngine";
import { downloadText } from "@/lib/download";
import { BROKER_PRESETS, addCalendarDays, formatDateIST, isIndexSymbol, istDateString } from "@/lib/options";
import { STATIC_FNO_STOCKS } from "@/lib/screener/universe";
import {
  DAILY_LOOKBACK_DAYS,
  INTRADAY_LOOKBACK_DAYS,
  adjustGaps,
  finishedBars,
  loadSeries,
} from "@/lib/stockScan/candles";
import { cn } from "@/lib/utils";
import { clock } from "../../../server/engine/shared/intradayScan.mjs";
import { FieldLabel, NumberField } from "./BacktestForm";
import { EquityChart } from "./EquityChart";

const INDICES = ["NIFTY", "BANKNIFTY", "FINNIFTY", "MIDCPNIFTY", "SENSEX"];

async function run(c: EmaConfig) {
  const daily = c.timeframe === "D";
  const from = addCalendarDays(istDateString(), daily ? -DAILY_LOOKBACK_DAYS : -INTRADAY_LOOKBACK_DAYS);
  const [main, vix] = await Promise.all([
    loadSeries({ symbols: [c.symbol], interval: daily ? "D" : c.timeframe === "5" ? "5" : "15", from, history: true }),
    isOptionMode(c.mode)
      ? loadSeries({ symbols: ["INDIAVIX"], interval: "D", from: addCalendarDays(from, -10), history: true })
      : null,
  ]);
  const bars = finishedBars(adjustGaps(main.series).series.get(c.symbol) ?? []);
  if (bars.length < 30) throw new Error(`Too few candles for ${c.symbol} on this timeframe.`);
  // Sample candles know nothing of volatility: a plain 14% stands in, under the same Sample badge.
  const vixBars =
    vix?.source === "sample"
      ? [{ ...bars[0], time: bars[0].time - 5 * 86_400, close: 14 }]
      : (vix?.series.get("INDIAVIX") ?? []);
  return {
    result: runEma(c, c.timeframe === "30" ? pairBars(bars) : bars, vixBars),
    source: main.source,
    asOf: main.asOf,
  };
}

/** Third mode of the Backtester: EMA 9/21 crossover on real index and stock candles. */
export function EmaBacktest({ modeSwitch }: { modeSwitch: ReactNode }) {
  const uid = useId();
  const [broker, setBroker] = useDefaultChargesBroker();
  const [c, setC] = useState<EmaConfig>({ ...DEFAULT_EMA, brokerId: broker });
  const job = useMutation({
    mutationFn: run,
    onSuccess: ({ result: x, source }) => {
      if (source === "sample") return;
      reportBacktest(`${x.config.symbol} EMA cross, ${EMA_MODES[x.config.mode].toLowerCase()}`, {
        trades: x.trades.length,
        winRate: x.winRate,
        result: `net ${rupees(x.net)}`,
      });
    },
  });
  const set = (p: Partial<EmaConfig>) => setC((x) => ({ ...x, ...p }));
  const problem = emaProblem(c);
  const r = job.data?.result;
  const sample = job.data?.source === "sample";
  const stale = !!r && JSON.stringify(r.config) !== JSON.stringify(c);
  const index = isIndexSymbol(c.symbol);

  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        tour="/backtest?ema"
        title="Backtester"
        description="EMA 9/21 crossover on past index and stock candles: in at the next bar's open, out on the opposite cross. Net of charges and slippage."
        source={job.data ? <SourceBadge source={job.data.source} asOf={job.data.asOf} /> : undefined}
        actions={modeSwitch}
      />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(300px,360px)_1fr]">
        <aside className={cn(PANEL, "h-fit min-w-0 p-3 lg:sticky lg:top-3")} aria-label="EMA backtest settings">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!problem) job.mutate(c);
            }}
          >
            <div className="space-y-1">
              <FieldLabel htmlFor={`${uid}-s`}>Index or stock</FieldLabel>
              <Input
                id={`${uid}-s`}
                list={`${uid}-l`}
                value={c.symbol}
                autoComplete="off"
                onChange={(e) => set({ symbol: e.target.value.trim().toUpperCase() })}
              />
              <datalist id={`${uid}-l`}>
                {[...INDICES, ...STATIC_FNO_STOCKS].map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
            <div className="space-y-1">
              <FieldLabel>Candles</FieldLabel>
              <Segmented<EmaTimeframe>
                ariaLabel="Candles"
                value={c.timeframe}
                onChange={(timeframe) => set({ timeframe })}
                options={[
                  { value: "5", label: "5 min" },
                  { value: "15", label: "15 min" },
                  { value: "30", label: "30 min" },
                  { value: "D", label: "Daily" },
                ]}
                size="md"
                fill
              />
            </div>
            <div className="space-y-1">
              <FieldLabel htmlFor={`${uid}-m`}>Trade</FieldLabel>
              <Select value={c.mode} onValueChange={(v) => set({ mode: v as EmaMode })}>
                <SelectTrigger id={`${uid}-m`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(EMA_MODES) as EmaMode[]).map((m) => (
                    <SelectItem key={m} value={m}>
                      {EMA_MODES[m]}
                      {isOptionMode(m) ? " (modelled)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {c.timeframe === "D" ? null : (
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ["start", "Enter from", ENTRY_STARTS],
                    ["cutoff", "Enter until", ENTRY_CUTOFFS],
                  ] as const
                ).map(([k, label, list]) => (
                  <div key={k} className="space-y-1">
                    <FieldLabel htmlFor={`${uid}-${k}`}>{label}</FieldLabel>
                    <Select value={String(c[k])} onValueChange={(v) => set({ [k]: Number(v) })}>
                      <SelectTrigger id={`${uid}-${k}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {list.map((m) => (
                          <SelectItem key={m} value={String(m)}>
                            {clock(m)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <FieldLabel htmlFor={`${uid}-c`}>Capital</FieldLabel>
                <NumberField
                  id={`${uid}-c`}
                  value={c.capital}
                  min={10_000}
                  max={1e9}
                  step={10_000}
                  prefix="₹"
                  onCommit={(v) => v !== null && set({ capital: v })}
                />
              </div>
              {index ? (
                <div className="space-y-1">
                  <FieldLabel htmlFor={`${uid}-n`}>Lots</FieldLabel>
                  <NumberField
                    id={`${uid}-n`}
                    value={c.lots}
                    min={1}
                    max={100}
                    step={1}
                    onCommit={(v) => v !== null && set({ lots: Math.round(v) })}
                  />
                </div>
              ) : null}
            </div>
            <div className="space-y-1">
              <FieldLabel htmlFor={`${uid}-b`}>Charges</FieldLabel>
              <Select
                value={c.brokerId}
                onValueChange={(brokerId) => {
                  setBroker(brokerId);
                  set({ brokerId });
                }}
              >
                <SelectTrigger id={`${uid}-b`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BROKER_PRESETS.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {problem ? (
              <p className="text-body-sm text-warning" role="status">
                {problem}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={!!problem || job.isPending}>
              {job.isPending ? (
                <RefreshCw className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              {job.isPending ? "Running" : "Run EMA backtest"}
            </Button>
          </form>
        </aside>

        <section className="min-w-0 space-y-3" aria-label="EMA backtest results">
          {job.isError ? <LoadError error={job.error} onRetry={() => job.mutate(c)} /> : null}
          {stale ? (
            <p role="status" className="rounded-md bg-wash-info px-3 py-2 text-body-sm text-info">
              Settings changed since this run. Press Run EMA backtest to update.
            </p>
          ) : null}
          {!r ? (
            <p className={cn(PANEL, "p-4 text-body-sm text-muted-foreground")}>
              Choose an index or stock and run. Intraday candles go back about 58 days, daily candles about two years.
            </p>
          ) : (
            <>
              <h2 className="flex flex-wrap items-center gap-2 font-display text-lead font-semibold">
                {r.config.symbol}, {EMA_MODES[r.config.mode].toLowerCase()},{" "}
                {r.config.timeframe === "D" ? "daily" : `${r.config.timeframe}-minute`} candles
                {r.modelled ? <Badge variant="warning">Modelled option prices</Badge> : null}
              </h2>
              {r.modelled ? (
                <p className="rounded-md bg-wash-warning/60 px-3 py-2 text-body-sm text-warning">
                  There is no free history of intraday option prices. These trades are priced with Black-Scholes on the
                  real index, using the previous India VIX close as volatility, so treat them as an estimate.
                  {r.config.symbol === "NIFTY"
                    ? ""
                    : ` India VIX measures NIFTY, so ${r.config.symbol} premiums are rougher still.`}
                </p>
              ) : null}
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat
                  label="Net P&L"
                  value={rupees(r.net)}
                  tone={toneOf(r.net)}
                  hint={`after ₹${num(r.charges, 0)} charges`}
                />
                <Stat
                  label="Win rate"
                  value={pct(r.winRate, 1).replace("+", "")}
                  hint={`${r.trades.length} trades, ${r.days} days`}
                />
                <Stat label="Profit factor" value={num(r.profitFactor)} hint={`payoff ${num(r.payoff)}`} />
                <Stat
                  label="Expectancy"
                  value={r.expectancy === null ? num(null) : rupees(r.expectancy)}
                  tone={toneOf(r.expectancy)}
                  hint="per trade"
                />
                <Stat
                  label="Max drawdown"
                  value={pct(r.maxDrawdownPct, 1)}
                  tone={toneOf(r.maxDrawdown)}
                  hint={rupees(r.maxDrawdown)}
                />
                <Stat label="Whipsaws" value={num(r.whipsaws, 0)} hint="reversed within two bars" />
                {r.skipped ? (
                  <Stat label="Skipped" value={num(r.skipped, 0)} hint="no price, or too little capital" />
                ) : null}
              </dl>
              {r.trades.length ? (
                <>
                  <div className={cn(PANEL, "p-4")}>
                    <EquityChart points={r.equity} capital={r.config.capital} sample={sample} />
                  </div>
                  <div className={PANEL}>
                    <div className="flex items-center justify-between gap-2 px-4 py-2">
                      <h3 className="font-display text-headline">Trades</h3>
                      <Button
                        size="pill"
                        variant="secondary"
                        onClick={() =>
                          downloadText(
                            `ema_${r.config.symbol}_${r.config.timeframe}_${r.config.mode}${sample ? "_SAMPLE" : r.modelled ? "_MODELLED" : ""}.csv`,
                            toCsv(
                              [
                                "instrument",
                                "side",
                                "qty",
                                "entry_day",
                                "entry_time",
                                "exit_day",
                                "exit_time",
                                "entry",
                                "exit",
                                "gross",
                                "charges",
                                "net",
                                "reason",
                              ],
                              r.trades.map((t) => [
                                t.label,
                                t.side,
                                t.qty,
                                t.entryDay,
                                t.entryAt && clock(t.entryAt),
                                t.exitDay,
                                t.exitAt && clock(t.exitAt),
                                t.entry.toFixed(2),
                                t.exit.toFixed(2),
                                t.gross.toFixed(2),
                                t.charges.toFixed(2),
                                t.net.toFixed(2),
                                t.reason,
                              ]),
                            ),
                          )
                        }
                      >
                        <Download aria-hidden="true" /> Export CSV
                      </Button>
                    </div>
                    <div className="max-h-[480px] overflow-y-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            {["Instrument", "In", "Out"].map((h) => (
                              <TableHead key={h}>{h}</TableHead>
                            ))}
                            {["Qty", "Entry", "Exit", "Net"].map((h) => (
                              <TableHead key={h} className="text-right">
                                {h}
                              </TableHead>
                            ))}
                            <TableHead>Why it closed</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {[...r.trades].reverse().map((t) => (
                            <TableRow key={t.id}>
                              <TableCell className="whitespace-nowrap py-2">
                                <span
                                  className={cn("font-semibold", t.side === "BUY" ? "text-bullish" : "text-bearish")}
                                >
                                  {t.side === "BUY" ? "Buy" : "Sell"}
                                </span>{" "}
                                {t.label}
                              </TableCell>
                              <TableCell className="whitespace-nowrap py-2">
                                {formatDateIST(t.entryDay)}
                                {t.entryAt === null ? "" : `, ${clock(t.entryAt)}`}
                              </TableCell>
                              <TableCell className="whitespace-nowrap py-2">
                                {t.exitAt !== null && t.exitDay === t.entryDay
                                  ? clock(t.exitAt)
                                  : formatDateIST(t.exitDay)}
                              </TableCell>
                              <TableCell className="py-2 text-right">{num(t.qty, 0)}</TableCell>
                              <TableCell className="py-2 text-right">{num(t.entry)}</TableCell>
                              <TableCell className="py-2 text-right">{num(t.exit)}</TableCell>
                              <TableCell className={cn("py-2 text-right font-semibold", toneOf(t.net))}>
                                {rupees(t.net)}
                              </TableCell>
                              <TableCell className="whitespace-nowrap py-2 font-sans text-body-sm text-muted-foreground">
                                {t.reason}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </div>
                </>
              ) : (
                <p className={cn(PANEL, "p-4 text-body-sm text-muted-foreground")}>
                  No crossover met these rules in this period.
                </p>
              )}
              <p className="text-body-sm text-muted-foreground">
                {index
                  ? "Index trades use the index price in place of the future's, with futures charges. "
                  : "Stock trades are whole shares for the full capital. "}
                Slippage is {r.modelled ? "0.5% plus ₹0.50" : "0.02%"} on every fill. Intraday trades close at 15:00.
              </p>
            </>
          )}
          <Disclaimer />
        </section>
      </div>
    </div>
  );
}
