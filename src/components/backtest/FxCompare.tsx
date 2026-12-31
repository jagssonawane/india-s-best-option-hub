/** Every forex strategy on one pair over two years, side by side for each candle length, with the reader's own stop and trailing stop. */
import { useId, useState, type ReactNode } from "react";
import { useQueries } from "@tanstack/react-query";
import { History, Play } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { useFavourites } from "@/components/desk/FxPick";
import { heat, scaleOf } from "@/components/desk/heat";
import { num } from "@/components/stockScan/format";
import { Disclaimer } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { deskGet, useDesk, type Bench, type FxLength } from "@/lib/desk/api";
import { DEFAULT_LOTS, dollars } from "@/lib/desk/lots";
import { formatDateIST } from "@/lib/options";
import { cn } from "@/lib/utils";
import { FxTradesDialog } from "./FxTradesDialog";
import { LENGTHS } from "./fxLengths";

const KEY = "mc_fx_bench_v1";
const START = { sym: "EURUSD", tf: "15m" as FxLength, sl: "0", unit: "pips", trail: "none", by: "3", side: "both", lots: String(DEFAULT_LOTS), spread: "" };
type Settings = typeof START;
const TRAILS = [
  { value: "none", label: "None" },
  { value: "entry", label: "To the entry once 1R ahead" },
  { value: "pips", label: "Fixed distance in pips" },
  { value: "atr", label: "ATR distance" },
];
const GROUPS = ["Major", "Metal", "Cross", "Exotic"];

function saved(): Settings {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    const s = Object.fromEntries(Object.entries({ ...START, ...(v as object) }).filter(([k, x]) => k in START && typeof x === "string")) as Settings;
    return { ...START, ...s, tf: LENGTHS.some((l) => l.value === s.tf) ? s.tf : START.tf };
  } catch {
    return START;
  }
}
/** A number in range with at most two decimals, which is what the service takes. */
const fits = (v: string, min: number, max: number) => /^\d+(\.\d{1,2})?$/.test(v) && Number(v) >= min && Number(v) <= max;
const day = (t: number) => formatDateIST(new Date(t * 1000));
/** Cents matter for small lots only. */
const short = (v: number) => (Math.abs(v) < 100 ? dollars(v) : dollars(Math.round(v)).replace(/\.00$/, ""));
const cell = "whitespace-nowrap px-1.5 text-right font-num tabular-nums";
const link = "rounded-chip hover:underline focus-visible:shadow-focus focus-visible:outline-none";

export function FxCompare({ modeSwitch }: { modeSwitch: ReactNode }) {
  const uid = useId();
  const [s, setS] = useState(saved);
  const set = (more: Partial<Settings>) =>
    setS((was) => {
      const now = { ...was, ...more };
      try {
        localStorage.setItem(KEY, JSON.stringify(now));
      } catch {
        /* blocked storage */
      }
      return now;
    });
  const [run, setRun] = useState<{ sym: string; order: FxLength[]; exits: Record<string, string | undefined> } | null>(null);
  const [open, setOpen] = useState<{ strat: string; tf: FxLength } | null>(null);
  const pairs = useDesk<{ sym: string; group: string }[]>("fx/pairs", undefined, { keep: true });
  const favourites = useFavourites();
  // Each length uses all of the service's processes, so the next one is asked for when the one before has answered. The chosen one goes first.
  const [done, setDone] = useState<{ run: unknown; n: number }>({ run: null, n: 0 });
  const upTo = done.run === run ? done.n : 0;
  const results = useQueries({
    queries: (run?.order ?? []).map((tf, i) => {
      const params = { sym: run!.sym, tf, ...run!.exits };
      return {
        queryKey: ["desk", "backtest/compare", params],
        queryFn: ({ signal }: { signal: AbortSignal }) => deskGet<Bench>("backtest/compare", params, signal),
        enabled: i <= upTo,
        staleTime: Infinity,
        retry: false,
      };
    }),
  });
  const answered = results.findIndex((q) => !q.data && !q.error);
  const next = answered < 0 ? results.length : answered;
  if (run && next > upTo) setDone({ run, n: next });

  const of = (tf: FxLength) => results[run?.order.indexOf(tf) ?? -1];
  const main = of(s.tf);
  const cells = new Map(LENGTHS.map(({ value }) => [value, new Map(of(value)?.data?.rows.map((r) => [r.strat, r]))]));
  const names = [...new Set([...cells.values()].flatMap((m) => [...m.keys()]))];
  const chosen = cells.get(s.tf)!;
  names.sort((a, b) => (chosen.get(b)?.usd ?? -Infinity) - (chosen.get(a)?.usd ?? -Infinity) || a.localeCompare(b));
  const most = scaleOf([...cells.values()].flatMap((m) => [...m.values()].map((r) => r.usd)));
  const busy = !!run && next < results.length;
  const problem = results.find((q) => q.data?.problem)?.data;

  const trailing = s.trail === "pips" || s.trail === "atr";
  const valid = fits(s.sl, 0, 20_000) && (!trailing || (fits(s.by, 0.1, 20_000) && Number(s.by) > 0)) && fits(s.lots, 0.01, 100) && (s.spread === "" || fits(s.spread, 0, 500));
  const number = (key: "lots" | "spread", label: string, min: number, max: number, placeholder?: string) => (
    <div>
      <Label htmlFor={`${uid}-${key}`}>{label}</Label>
      <Input id={`${uid}-${key}`} type="number" inputMode="decimal" min={min} max={max} step="any" value={s[key]} placeholder={placeholder} onChange={(e) => set({ [key]: e.target.value })} />
    </div>
  );
  const label = LENGTHS.find((l) => l.value === s.tf)!.label;
  return (
    <div className="space-y-3 pb-4">
      <PageHeader variant="compact" icon={History} title="Forex backtester" description="Every strategy on one pair over the last two years, with your own maximum loss and trailing stop." source={<Badge variant="info">MetaTrader 5 candles</Badge>} actions={modeSwitch} />
      <LabState label="Pairs" error={pairs.data ? null : pairs.error} loading={pairs.isPending} onRetry={() => void pairs.refetch()} />
      {pairs.data ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[280px_1fr]">
          <aside className="h-fit min-w-0 rounded-tile border border-separator bg-card p-3 shadow-card" aria-label="Backtest settings">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const { sym, sl, unit, trail, by, side, lots, spread } = s;
                setRun({ sym, order: [s.tf, ...LENGTHS.map((l) => l.value).filter((l) => l !== s.tf).reverse()], exits: { sl, unit, trail, by: trailing ? by : undefined, side, lots, spread: spread || undefined } });
              }}
            >
              <div>
                <Label htmlFor={`${uid}-sym`}>Pair</Label>
                <Select value={s.sym} onValueChange={(sym) => set({ sym })}>
                  <SelectTrigger id={`${uid}-sym`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(
                      [["Favourites", favourites.filter((f) => pairs.data.some((p) => p.sym === f))], ...GROUPS.map((g) => [g, pairs.data.filter((p) => p.group === g && !favourites.includes(p.sym)).map((p) => p.sym)])] as [string, string[]][]
                    ).map(([group, list]) =>
                      list.length ? (
                        <SelectGroup key={group}>
                          <SelectLabel>{group}</SelectLabel>
                          {list.map((x) => (
                            <SelectItem key={x} value={x}>
                              {x}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : null,
                    )}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor={`${uid}-tf`}>Timeframe to trade</Label>
                <Select value={s.tf} onValueChange={(tf) => set({ tf: tf as FxLength })}>
                  <SelectTrigger id={`${uid}-tf`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {LENGTHS.map((l) => (
                      <SelectItem key={l.value} value={l.value}>
                        {l.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label htmlFor={`${uid}-sl`}>Maximum loss per trade (stop loss)</Label>
                <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                  <Input id={`${uid}-sl`} type="number" inputMode="decimal" min={0} max={20_000} step="any" value={s.sl} aria-describedby={`${uid}-sl-note`} onChange={(e) => set({ sl: e.target.value })} />
                  <Segmented ariaLabel="Unit of the maximum loss" size="md" itemClassName="min-w-fit" value={s.unit} onChange={(unit) => set({ unit })} options={[{ value: "pips", label: "Pips" }, { value: "usd", label: "$" }]} />
                </div>
                <p id={`${uid}-sl-note`} className="mt-1 text-body-sm text-muted-foreground">
                  {Number(s.sl) > 0 ? "Every strategy gets its stop at this distance from the entry, nearer or further than its own." : "0: each strategy uses its own stop."}
                </p>
              </div>
              <div>
                <Label htmlFor={`${uid}-trail`}>Trailing stop</Label>
                <Select value={s.trail} onValueChange={(trail) => set({ trail, by: trail === "atr" ? "3" : trail === "pips" ? "20" : s.by })}>
                  <SelectTrigger id={`${uid}-trail`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRAILS.map((t) => (
                      <SelectItem key={t.value} value={t.value}>
                        {t.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {trailing ? (
                  <div className="mt-2">
                    <Label htmlFor={`${uid}-by`}>{s.trail === "atr" ? "Distance, × ATR 14" : "Distance, pips"}</Label>
                    <Input id={`${uid}-by`} type="number" inputMode="decimal" min={0.1} max={20_000} step="any" value={s.by} onChange={(e) => set({ by: e.target.value })} />
                  </div>
                ) : null}
              </div>
              <Segmented ariaLabel="Direction" size="md" fill value={s.side} onChange={(side) => set({ side })} options={[{ value: "both", label: "Both" }, { value: "buy", label: "Buy only" }, { value: "sell", label: "Sell only" }]} />
              <div className="grid grid-cols-2 gap-2">
                {number("lots", "Lots", 0.01, 100)}
                {number("spread", "Spread, pips", 0, 500, "As recorded")}
              </div>
              <Button type="submit" className="w-full" disabled={!valid || busy}>
                <Play aria-hidden="true" /> Test every strategy
              </Button>
            </form>
          </aside>
          <div className="min-w-0 space-y-3">
            {!run ? (
              <Panel title="Choose a pair and test it">
                <p className="text-body-sm text-muted-foreground">The timeframe you trade is tested first, the others follow one by one. The first test of a pair copies two years of candles from MetaTrader and takes about two minutes; with other settings it takes about half a minute.</p>
              </Panel>
            ) : (
              <>
                {main?.data ? null : <LabState label={`${run.sym}, ${label}`} error={main?.error ?? null} loading={!main?.error} onRetry={() => void main?.refetch()} />}
                {names.length ? (
                  <Panel title={`${run.sym}: ${names.length} strategies`} note={main?.data ? `${day(main.data.from)} to ${day(main.data.to)}, ${run.exits.lots} lots. Trades, won and lost are for ${label}; the timeframe columns are dollars.` : undefined}>
                    <ScrollRegion label="Strategies by timeframe">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="px-2">Strategy</TableHead>
                            <TableHead className="px-1.5 text-right">Trades</TableHead>
                            <TableHead className="px-1.5 text-right">Won</TableHead>
                            <TableHead className="px-1.5 text-right">Lost</TableHead>
                            {LENGTHS.map((l) => (
                              <TableHead key={l.value} className={cn("px-1.5 text-right", l.value === s.tf && "font-semibold text-foreground")} aria-busy={!!of(l.value) && !of(l.value)?.data && !of(l.value)?.error}>
                                {l.label}
                              </TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {names.map((name) => {
                            const r = chosen.get(name);
                            const own = LENGTHS.find((l) => cells.get(l.value)!.has(name))!.value;
                            return (
                              <TableRow key={name}>
                                <TableCell className="min-w-28 max-w-40 px-2 font-semibold">
                                  <button type="button" className={cn(link, "text-left")} title="Show its trades on the chart" onClick={() => setOpen({ strat: name, tf: r ? s.tf : own })}>
                                    {name}
                                  </button>
                                </TableCell>
                                <TableCell className={cell}>{r ? num(r.n, 0) : "–"}</TableCell>
                                <TableCell className={cell}>
                                  {r ? num(r.won, 0) : "–"}
                                  {r?.n ? <span className="text-muted-foreground"> ({num((r.won / r.n) * 100, 0)}%)</span> : null}
                                </TableCell>
                                <TableCell className={cell}>{r ? num(r.lost, 0) : "–"}</TableCell>
                                {LENGTHS.map((l) => {
                                  const q = of(l.value);
                                  const v = cells.get(l.value)!.get(name);
                                  return (
                                    <TableCell key={l.value} className={cn(cell, l.value === s.tf && "font-semibold")} style={v?.n ? heat(v.usd, most) : undefined}>
                                      {v ? (
                                        v.n ? (
                                          <button type="button" className={link} aria-label={`${name} on ${l.label}: ${short(v.usd)} in ${v.n} trades`} title={`${v.n} trades, ${v.won} won, ${v.lost} lost`} onClick={() => setOpen({ strat: name, tf: l.value })}>
                                            {short(v.usd)}
                                          </button>
                                        ) : (
                                          <span className="font-sans text-muted-foreground">none</span>
                                        )
                                      ) : q?.data ? (
                                        <span title="This strategy does not work on these candles">–</span>
                                      ) : q?.error ? (
                                        <span className="font-sans text-muted-foreground">failed</span>
                                      ) : (
                                        <span className="text-muted-foreground">…</span>
                                      )}
                                    </TableCell>
                                  );
                                })}
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </ScrollRegion>
                    {busy ? (
                      <p role="status" className="mt-2 text-body-sm text-muted-foreground">
                        Testing {LENGTHS.find((l) => l.value === run.order[next])?.label} candles, {next} of {run.order.length} timeframes done.
                      </p>
                    ) : null}
                    {results.map((q, i) =>
                      q.error && run.order[i] !== s.tf ? (
                        <p key={run.order[i]} role="alert" className="mt-2 text-body-sm text-destructive">
                          {LENGTHS.find((l) => l.value === run.order[i])?.label}: {q.error.message}{" "}
                          <button type="button" className="underline" onClick={() => void q.refetch()}>
                            Try again
                          </button>
                        </p>
                      ) : null,
                    )}
                    {problem ? <p className="mt-2 text-body-sm text-warning">MetaTrader could not be reached to renew the candles, so this uses the saved ones up to {day(problem.to)}.</p> : null}
                  </Panel>
                ) : null}
                <p className="max-w-[90ch] text-body-sm text-muted-foreground">
                  Click a strategy or a result to see its trades on the chart. Entries keep the strategy's rules; one trade at a time per strategy. {Number(run.exits.sl) > 0 ? "The spread comes on top of your maximum loss, and a price gap through the stop can cost more. " : ""}
                  {run.exits.trail !== "none" ? "The trailing stop moves when a candle closes and never moves back. " : ""}When a candle touches both stop and target, the stop counts. The ICT and SMC setups enter on 5-minute candles only and keep their own two exits and time limits. The other strategies take profit at twice the stop distance and close after 48 candles at the latest. Rules that read the day's VWAP are left out on 1D. Commission, swap and
                  slippage are not counted. Among this many strategies and timeframes some look good by luck alone.
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}
      {open && run ? <FxTradesDialog key={`${open.strat}-${open.tf}`} sym={run.sym} tf={open.tf} strat={open.strat} exits={run.exits} onClose={() => setOpen(null)} /> : null}
      <Disclaimer />
    </div>
  );
}
