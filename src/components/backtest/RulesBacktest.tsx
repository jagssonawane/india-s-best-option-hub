/** Backtest of one rule-based strategy on forex pairs or on shares held for days, the user's own strategies included. */
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { History, Play } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { heat, scaleOf } from "@/components/desk/heat";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, rupees, toneOf } from "@/components/stockScan/format";
import { Disclaimer, Stat } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel, TextLink } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { reportBacktest } from "@/lib/alerts/serverEngine";
import { useDesk, type FxTf, type RuleBacktest, type RuleMarket, type StrategyBook } from "@/lib/desk/api";
import { DEFAULT_LOTS, dollars } from "@/lib/desk/lots";
import { formatDateIST } from "@/lib/options";
import { cn } from "@/lib/utils";

const day = (t: number) => formatDateIST(new Date(t * 1000));
const signedR = (v: number | null | undefined) => (v === null || v === undefined ? num(null) : `${v > 0 ? "+" : ""}${num(v)}R`);
const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";
type Side = "both" | "buy" | "sell";
type Checks = "full" | "trend";
type Run = { market: RuleMarket; strat: string; tf?: FxTf; checks?: Checks; sym?: string; rr?: string; hold?: string; side?: Side; lots?: string; spread?: string; sl?: string; tp?: string };
/** Empty, or a number in range with at most two decimals, which is what the service takes. */
const fits = (v: string, min: number, max: number, empty = true) => (v === "" ? empty : Number(v) >= min && Number(v) <= max && /^\d+(\.\d{1,2})?$/.test(v));

const KEY = "mc_fx_risk_v1";
const DEFAULT = 1000;
const startRisk = () => {
  try {
    const v = Number(localStorage.getItem(KEY));
    return v > 0 ? v : DEFAULT;
  } catch {
    return DEFAULT;
  }
};
/** Risk per trade in rupees, remembered. */
function useRisk() {
  const [risk, setRisk] = useState(startRisk);
  return [
    risk,
    (v: number) => {
      setRisk(v);
      try {
        if (v > 0) localStorage.setItem(KEY, String(v));
      } catch {
        /* blocked storage */
      }
    },
  ] as const;
}
function RiskField({ risk, onChange }: { risk: number; onChange: (v: number) => void }) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="whitespace-nowrap text-body-sm">
        Risk per trade ₹
      </Label>
      <Input id={id} type="number" min={1} step={100} inputMode="numeric" className="h-8 w-28" value={risk || ""} onChange={(e) => onChange(Math.max(0, Number(e.target.value)))} />
    </div>
  );
}

export function RulesBacktest({ market, modeSwitch }: { market: RuleMarket; modeSwitch: ReactNode }) {
  const uid = useId();
  const [params] = useSearchParams();
  const asked = params.get("strategy");
  const book = useDesk<StrategyBook>("strategies");
  const names = useMemo(() => (book.data?.strategies ?? []).filter((s) => s.market === market), [book.data, market]);
  const [strat, setStrat] = useState("");
  const [tf, setTf] = useState<FxTf>("60m");
  const [sym, setSym] = useState(market === "fx" ? "EURUSD" : "");
  const [side, setSide] = useState<Side>("both");
  const [lots, setLots] = useState(String(DEFAULT_LOTS));
  const [spread, setSpread] = useState("");
  const [sl, setSl] = useState("");
  const [tp, setTp] = useState("");
  const [checks, setChecks] = useState<Checks>("full");
  const [rr, setRr] = useState("2");
  const [hold, setHold] = useState(market === "fx" ? "48" : "40");
  const [run, setRun] = useState<Run | null>(null);
  const [risk, setRisk] = useRisk();
  const chosen = names.find((s) => s.name === (strat || asked)) ?? names[0];
  const own = !!chosen?.playbook;
  const q = useDesk<RuleBacktest>("backtest", run ?? undefined, { enabled: !!run });
  const d = run ? q.data : undefined;
  const s = d?.summary;
  useEffect(() => {
    if (d && run) reportBacktest(`${run.strat} on ${run.sym ?? (run.market === "fx" ? "forex" : "swing stocks")}`, { trades: d.summary.n, winRate: d.summary.win, result: signedR(d.summary.totR) });
  }, [d, run]);
  // Forex counts dollars for the chosen lots; shares count rupees at the user's own risk per trade.
  const cash = d?.cash ?? null;
  const k = cash ? 1 : risk;
  const show = cash ? dollars : rupees;
  const money = (v: number | null | undefined) => (v === null || v === undefined ? num(null) : show(v * k));
  const total = cash ? cash.net : (s?.totR ?? 0);
  const average = !s || s.avgR === null ? null : cash ? cash.net / s.n : s.avgR;
  const fall = s?.dd === null || !s ? null : cash ? cash.dd : s.dd;
  const curve = cash?.curve ?? d?.curve ?? [];
  const middle = curve.length ? (curve[0][0] + curve[curve.length - 1][0]) / 2 : 0;
  const half = curve.filter(([t]) => t <= middle).pop()?.[1] ?? 0;
  const month = new Map(cash?.months ?? d?.months);
  const yearly = new Map<string, number>();
  for (const [m, v] of month) yearly.set(m.slice(0, 4), (yearly.get(m.slice(0, 4)) ?? 0) + v);
  const years = [...yearly.keys()];
  const most = scaleOf([...month.values()]);
  const sized = market !== "fx" || (fits(lots, 0.01, 100, false) && fits(spread, 0, 500));
  const valid = sized && (own || (Number(rr) >= (market === "fx" ? 0.5 : 1) && Number(rr) <= 10 && Number.isInteger(Number(hold)) && Number(hold) >= 5 && Number(hold) <= 250 && (market !== "fx" || (fits(sl, 1, 20000) && fits(tp, 1, 20000)))));
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        icon={History}
        title={market === "fx" ? "Forex backtester" : "Backtester"}
        description={market === "fx" ? "One strategy on the saved MetaTrader candles, with your lots, spread, stop and target. Results in dollars and pips." : "One strategy on five years of daily candles of about 500 stocks, bought at the next open, delivery costs paid."}
        source={<Badge variant="info">{market === "fx" ? "MetaTrader 5 candles" : "Yahoo daily candles"}</Badge>}
        actions={modeSwitch}
      />
      <LabState label="Strategies" error={book.data ? null : book.error} loading={book.isPending} onRetry={() => void book.refetch()} />
      {chosen ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(280px,340px)_1fr]">
          <aside className="h-fit min-w-0 space-y-3 rounded-tile border border-separator bg-card p-3 shadow-card" aria-label="Backtest settings">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const what = { market, strat: chosen.name, sym: sym.trim().toUpperCase().replace("/", "") || undefined };
                const money = market === "fx" ? { side, lots, spread: spread || undefined } : {};
                setRun(own ? { ...what, ...money, checks } : { ...what, ...money, tf, rr, hold, ...(market === "fx" ? { sl: sl || undefined, tp: tp || undefined } : {}) });
              }}
            >
              <div>
                <Label htmlFor={`${uid}-s`}>Strategy</Label>
                <Select value={chosen.name} onValueChange={setStrat}>
                  <SelectTrigger id={`${uid}-s`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {([true, false] as const).map((play) => {
                      const some = names.filter((x) => !!x.playbook === play);
                      return some.length ? (
                        <SelectGroup key={String(play)}>
                          {market === "fx" ? <SelectLabel>{play ? "ICT and SMC playbook" : "Other strategies"}</SelectLabel> : null}
                          {some.map((x) => (
                            <SelectItem key={x.name} value={x.name}>
                              {x.name}
                              {x.id ? " (yours)" : ""}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      ) : null;
                    })}
                  </SelectContent>
                </Select>
                <p className="mt-1 text-body-sm text-muted-foreground">
                  {chosen.logic} <TextLink to="/strategies">All strategies</TextLink>
                </p>
              </div>
              {own ? (
                <Segmented<Checks>
                  ariaLabel="Which checks"
                  size="md"
                  fill
                  value={checks}
                  onChange={setChecks}
                  options={[
                    { value: "full", label: "Full checklist" },
                    { value: "trend", label: "1H trend only" },
                  ]}
                />
              ) : market === "fx" ? (
                <Segmented<FxTf>
                  ariaLabel="Candle length"
                  size="md"
                  fill
                  value={tf}
                  onChange={setTf}
                  options={[
                    { value: "15m", label: "15m" },
                    { value: "60m", label: "1H" },
                    { value: "4h", label: "4H" },
                  ]}
                />
              ) : null}
              <div>
                <Label htmlFor={`${uid}-sym`}>{market === "fx" ? "Pair" : "Stock"} (empty for all)</Label>
                <Input id={`${uid}-sym`} value={sym} onChange={(e) => setSym(e.target.value)} placeholder={market === "fx" ? "EURUSD" : "RELIANCE"} autoComplete="off" />
              </div>
              {own ? null : <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label htmlFor={`${uid}-rr`}>Target, × stop</Label>
                  <Input id={`${uid}-rr`} type="number" min={market === "fx" ? 0.5 : 1} max={10} step={0.5} value={rr} disabled={market === "fx" && !!tp} onChange={(e) => setRr(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor={`${uid}-h`}>Longest hold, {market === "fx" ? "candles" : "days"}</Label>
                  <Input id={`${uid}-h`} type="number" min={5} max={250} value={hold} onChange={(e) => setHold(e.target.value)} />
                </div>
              </div>}
              {market === "fx" ? (
                <>
                  <Segmented<Side>
                    ariaLabel="Direction"
                    size="md"
                    fill
                    value={side}
                    onChange={setSide}
                    options={[
                      { value: "both", label: "Both" },
                      { value: "buy", label: "Buy only" },
                      { value: "sell", label: "Sell only" },
                    ]}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        ["lots", "Lots", lots, setLots, 0.01, 100, "0.01"],
                        ["spread", "Spread, pips", spread, setSpread, 0, 500, "As recorded"],
                        ["sl", "Stop, pips", sl, setSl, 1, 20000, "The strategy's"],
                        ["tp", "Target, pips", tp, setTp, 1, 20000, "From the stop"],
                      ] as const
                    ).filter(([key]) => !own || key === "lots" || key === "spread").map(([key, label, value, set, min, max, empty]) => (
                      <div key={key}>
                        <Label htmlFor={`${uid}-${key}`}>{label}</Label>
                        <Input id={`${uid}-${key}`} type="number" inputMode="decimal" min={min} max={max} step="any" value={value} placeholder={empty} onChange={(e) => set(e.target.value)} />
                      </div>
                    ))}
                  </div>
                  <p className="text-body-sm text-muted-foreground">1 lot is 100,000 units (gold 100 oz, silver 5,000 oz). A pip is 0.0001; for yen and forint pairs and silver it is 0.01, for gold 0.1.</p>
                </>
              ) : null}
              <Button type="submit" className="w-full" disabled={!valid || q.isFetching}>
                <Play aria-hidden="true" /> Run backtest
              </Button>
            </form>
            {market === "swing" ? <RiskField risk={risk} onChange={setRisk} /> : null}
          </aside>
          <div className="min-w-0 space-y-3">
            {!run ? (
              <Panel title="Choose a strategy and run it">
                <p className="text-body-sm text-muted-foreground">{market === "fx" ? own ? "Eight setups from the playbook, two of our own and four entries after a sweep at a 4-hour or daily level, each with its own entry, stop and two exits, on 16 months of 5-minute candles. Selling is the same upside down. All 30 pairs take about 10 seconds." : "One pair takes a second or two, all 57 about 10 seconds." : "All 500 stocks take about 15 seconds the first time."}</p>
              </Panel>
            ) : null}
            {run ? <LabState label="Backtest" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} /> : null}
            {d && s && run ? (
              s.n === 0 ? (
                <Panel title="No trades">
                  <p className="text-body-sm text-muted-foreground">{run.strat} found no trade{run.sym ? ` on ${run.sym}` : ""} in the candles stored for it. The candles themselves are there: this strategy's conditions never came together. Try another candle length, both directions{own ? ", the 1H trend only" : ""} or another strategy.</p>
                </Panel>
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
                    <Stat label="Result" value={money(total)} tone={toneOf(total)} hint={cash && run.sym ? `${cash.pips > 0 ? "+" : ""}${num(cash.pips, 1)} pips` : signedR(s.totR)} />
                    <Stat label="Trades" value={num(s.n, 0)} hint={d.from ? `${day(d.from)} to ${day(d.to!)}` : undefined} />
                    <Stat label="Won" value={s.win === null ? "Too few" : `${num(s.win, 1)}%`} hint={s.win === null ? "Under 20 trades" : undefined} />
                    <Stat label="Average trade" value={money(average)} tone={toneOf(average)} hint={signedR(s.avgR)} />
                    <Stat label="Profit factor" value={num(cash && s.pf !== null ? cash.pf : s.pf)} hint="Money won ÷ lost" />
                    <Stat label="Worst fall" value={fall === null ? num(null) : show(-fall * k)} hint={s.dd === null ? undefined : `${num(s.dd, 1)}R`} />
                  </dl>
                  <Panel title="Running total" note={curve.length > 1 ? `First half of the time ${money(half)}, second half ${money(total - half)}` : undefined} actions={<PublishButton title={`Backtest: ${run.strat} on ${run.sym ?? (market === "fx" ? `${d.tested} pairs` : "500 stocks")}`} text={`${s.n} trades, ${s.win === null ? "too few to judge" : `${num(s.win, 1)}% won, average ${signedR(s.avgR)}, profit factor ${num(s.pf)}`}, total ${signedR(s.totR)}\nPast results do not predict future returns.`} />}>
                    <div className="h-64" role="img" aria-label={`Running total, ending at ${money(total)}`}>
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={curve.map(([t, v]) => ({ t, v: v * k }))} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
                          <XAxis dataKey="t" type="number" scale="time" domain={["dataMin", "dataMax"]} tickFormatter={day} minTickGap={60} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} stroke="hsl(var(--border))" />
                          <YAxis tickFormatter={(v: number) => show(v)} width={80} tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }} stroke="hsl(var(--border))" />
                          <Tooltip formatter={(v: number) => [show(v), "Total"]} labelFormatter={(t: number) => day(t)} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, color: "hsl(var(--popover-foreground))" }} />
                          <ReferenceLine y={0} stroke="hsl(var(--muted-foreground))" />
                          <Area dataKey="v" type="linear" isAnimationActive={false} stroke={`hsl(var(--${total >= 0 ? "bullish" : "bearish"}))`} fill={`hsl(var(--${total >= 0 ? "bullish" : "bearish"}) / 0.12)`} strokeWidth={1.75} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </Panel>
                  <Panel title="By month" note="By the month a trade closed">
                    <ScrollRegion label="Result by month">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="px-1">Year</TableHead>
                            {["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Year"].map((m) => (
                              <TableHead key={m} className="px-1 text-right">
                                {m}
                              </TableHead>
                            ))}
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {years.map((y) => (
                            <TableRow key={y}>
                              <TableCell className="px-1 font-semibold">{y}</TableCell>
                              {Array.from({ length: 12 }, (_, i) => month.get(`${y}-${String(i + 1).padStart(2, "0")}`)).map((v, i) => (
                                <TableCell key={i} className={cn(cell, "px-1")} style={heat(v, most)}>
                                  {v === undefined ? "" : money(v)}
                                </TableCell>
                              ))}
                              <TableCell className={cn(cell, "px-1 font-semibold", toneOf(yearly.get(y)))}>{money(yearly.get(y))}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </ScrollRegion>
                  </Panel>
                  <div className="grid gap-3 xl:grid-cols-2">
                    <Panel title={market === "fx" ? "By pair" : "By stock"} note={cash ? `Buy ${money(cash.sides["1"]?.usd ?? 0)} in ${cash.sides["1"]?.n ?? 0} trades, sell ${money(cash.sides["-1"]?.usd ?? 0)} in ${cash.sides["-1"]?.n ?? 0}` : `${d.by.length} of ${d.tested} had a trade`}>
                      <ScrollRegion label="Result by symbol" className="max-h-96 overflow-y-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="px-3">{market === "fx" ? "Pair" : "Stock"}</TableHead>
                              <TableHead className="px-3 text-right">Trades</TableHead>
                              <TableHead className="px-3 text-right">Won</TableHead>
                              <TableHead className="px-3 text-right">Result</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {d.by.map((r) => (
                              <TableRow key={r.sym}>
                                <TableCell className="px-3 font-semibold">{r.sym}</TableCell>
                                <TableCell className={cell}>{r.n}</TableCell>
                                <TableCell className={cell}>{r.win === null ? <span className="font-sans text-body-sm text-muted-foreground">too few</span> : `${num(r.win, 0)}%`}</TableCell>
                                <TableCell className={cn(cell, toneOf(r.totR))}>{money(cash ? cash.by[r.sym]?.usd : r.totR)}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </ScrollRegion>
                    </Panel>
                    <Panel title="Latest trades" note={`Newest ${d.trades.length}`}>
                      <ScrollRegion label="Latest trades" className="max-h-96 overflow-y-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="px-2">Entry</TableHead>
                              <TableHead className="px-2">{market === "fx" ? "Pair" : "Stock"}</TableHead>
                              <TableHead className="px-2 text-right">Price, stop</TableHead>
                              <TableHead className="px-2 text-right">Result</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {d.trades.map((t) => (
                              <TableRow key={`${t.sym}-${t.t_in}-${t.side}`}>
                                <TableCell className="whitespace-nowrap px-2 text-body-sm">{day(t.t_in)}</TableCell>
                                <TableCell className="px-2">
                                  <b>{t.sym}</b> <span className={t.side > 0 ? "text-bullish" : "text-bearish"}>{t.side > 0 ? "Buy" : "Sell"}</span>
                                </TableCell>
                                <TableCell className={cell}>
                                  {t.p_in}
                                  <span className="block text-body-sm text-muted-foreground">{t.stop}</span>
                                </TableCell>
                                <TableCell className={cn(cell, toneOf(t.R))}>
                                  {t.status === "SIGNAL" ? "New signal" : money(cash ? t.usd : t.R)}
                                  {t.pips !== undefined ? <span className="block text-body-sm text-muted-foreground">{t.pips > 0 ? "+" : ""}{num(t.pips, 1)} pips</span> : null}
                                  {t.status === "OPEN" ? <span className="block text-body-sm text-muted-foreground">open</span> : null}
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </ScrollRegion>
                    </Panel>
                  </div>
                  <p className="max-w-[90ch] text-body-sm text-muted-foreground">
                    {cash && run.checks ? `Every trade is ${run.lots} lots, one at a time per pair and one per session. Half is closed at the first exit, the rest at the second, at the stop or after 5 days. Lots are the same for every trade, so one with a wide stop weighs more in dollars; R does not have that problem.` : cash ? `Every trade is ${run.lots} lots, one at a time per pair, entered at the next candle's open and only in the daily trend's direction.` : `Every trade risks ₹${num(risk, 0)} between entry and stop (1R), one at a time per symbol.`} When a candle touches both stop and target, the stop counts. {market === "fx" ? `The spread is ${run.spread ? `${run.spread} pips` : "the one MetaTrader recorded for each candle, its lowest"}. Commission, swap and slippage are not counted.${run.sl ? "" : run.checks ? " A signal whose spread is over half the distance to its stop, or whose last exit is nearer than 2R, is skipped. Past US news is not taken out." : " A signal whose spread is over half the distance to its stop is skipped."}` : `Costs are ${num(d.cost_pct)}% a round trip. Today's list of stocks is used for the past, which flatters the result.`}
                  </p>
                </>
              )
            ) : null}
          </div>
        </div>
      ) : null}
      <Disclaimer />
    </div>
  );
}
