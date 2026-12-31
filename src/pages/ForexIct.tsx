/** ICT and SMC levels of a larger timeframe, fixed on the chart whatever candles it shows, and the signals they give, followed live. */
import { Fragment, useMemo, useRef, useState } from "react";
import { FullWindowButton } from "@/components/chart/FullWindowButton";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { FavStar, FxPick, NO_FILTER, matches, useFavourites } from "@/components/desk/FxPick";
import { PROBLEMS, liveNote, reading, stateOf, verdict } from "@/components/desk/record";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { LotsText, StrengthNote, StrengthText, TradeMoney, directions, riskText } from "@/components/desk/SizeCells";
import { KeyLevelsTable, named } from "@/components/desk/KeyLevelsTable";
import { PairPerformance } from "@/components/desk/PairPerformance";
import { PublishButton } from "@/components/desk/PublishButton";
import { CHART_TFS, OLD, useFxChart, when } from "@/components/desk/useFxChart";
import { num, toneOf } from "@/components/stockScan/format";
import { Disclaimer } from "@/components/stockScan/parts";
import { AverageKey } from "@/components/chart/AverageKey";
import { useAverages } from "@/components/chart/useAverages";
import { Segmented } from "@/components/strategy/Segmented";
import { SmartChart, type Layer, type Layers } from "@/components/swing/SmartChart";
import { LabState, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Chip } from "@/components/ui/chip";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useDesk, type FxChartTf, type FxTrades, type HtfBoard, type HtfPlot, type HtfRow, type HtfSignal, type HtfTf } from "@/lib/desk/api";
import { tradeWords, useLots } from "@/lib/desk/lots";
import { hasSessions, sessionHours, sessionSpans, useSessions } from "@/lib/desk/sessions";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import type { LabChart, Trade } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import "@/components/swing/smart-money.css";

const HTFS = [
  { value: "60m", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1d", label: "1D" },
] as const;
const LABEL: Record<HtfTf, string> = { "60m": "1H", "4h": "4H", "1d": "1D" };
const LAYERS: [Layer, string][] = [
  ["ob", "Order blocks"],
  ["fvg", "Fair value gaps"],
  ["structure", "BOS and CHoCH"],
  ["liquidity", "Liquidity"],
  ["range", "50% and OTE"],
  ["trades", "Signals"],
];
const KEY = [
  ["BOS", "Break of structure: a candle closed past the last swing in the direction of the trend. Dashed line, from the swing to the candle that broke it."],
  ["CHoCH", "Change of character: a candle closed past the swing that held the trend, so the trend turned. Solid line."],
  ["OB ↑ ↓", "Order block: the last opposite candle before the move that broke the structure. ↑ is for buying, ↓ for selling."],
  ["FVG ↑ ↓", "Fair value gap: prices that a strong move skipped. A pale zone has been touched before and is weaker. It goes once a candle closes inside it or price has filled it."],
  ["PDH, PDL", "High and low of the previous day. PWH and PWL are those of the previous week."],
  ["high, low", "Swings nobody has traded through yet. Stops rest behind them, so price is often drawn there (liquidity)."],
  ["50%, OTE", "Middle of the current swing, and the 62 to 79% pullback into it where entries in the trend's direction are best."],
] as const;
const NO_STUDIES = { ema50: false, ema200: false, bb: false, vwap: false, pivots: false };
const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";
const signedR = (v: number | null | undefined) => (v === null || v === undefined ? num(null) : `${v > 0 ? "+" : ""}${num(v)}R`);
const time = (sec: number) => formatTimeIST(sec * 1000);
const minutes = (m: number) => (m < 60 ? `${m}-minute` : `${m / 60}-hour`);
const touched = (kind: string) => (kind === "Liquidity sweep" ? "Liquidity swept" : `${kind} touched`);
const sideWord = (v: 1 | -1) => <b className={v > 0 ? "text-bullish" : "text-bearish"}>{v > 0 ? "Buy" : "Sell"}</b>;

/** Favourites first; among them and among the rest: new first, then running, then touched levels, then the pairs nearest to one. */
const rank = (r: HtfRow) => (r.signal?.status === "SIGNAL" ? 0 : r.signal ? 1 : r.wait ? 2 : 3);
const byInterest = (favourites: readonly string[]) => (a: HtfRow, b: HtfRow) => Number(favourites.includes(b.sym)) - Number(favourites.includes(a.sym)) || rank(a) - rank(b) || (a.zone?.pips ?? Infinity) - (b.zone?.pips ?? Infinity) || a.sym.localeCompare(b.sym);

const message = (s: HtfSignal, lots: number) =>
  [
    `${s.side > 0 ? "Buy" : "Sell"} ${s.p_in.toFixed(s.digits)}, stop ${s.stop.toFixed(s.digits)} (${num(s.pips, 1)} pips)`,
    `Half out at ${s.tp1.toFixed(s.digits)}, the rest at ${s.target.toFixed(s.digits)} (${num(s.rr, 1)}R)`,
    ...(s.strength ? [`${s.strength.word} signal (${directions(s.strength)}): ${riskText(lots, s.pips, s.pip_usd)}`] : []),
    `Why: ${s.concepts.join(", ")}`,
  ].join("\n");

export default function ForexIct() {
  useDocumentTitle("Forex ICT tracker");
  const [htf, setHtf] = useState<HtfTf>("4h");
  const [tf, setTf] = useState<FxChartTf | "1d">("15m");
  const [picked, setPicked] = useState<string | null>(null);
  const [off, setOff] = useState<Layer[]>([]);
  const [sessionsOn, toggleSessions] = useSessions();
  const [fit, setFit] = useState(true);
  const [keyOn, setKeyOn] = useState(true);
  const [full, setFull] = useState(false);
  const [hot, setHot] = useState<Trade | null>(null);
  const [goTo, setGoTo] = useState<Trade | null>(null);
  const [filter, setFilter] = useState(NO_FILTER);
  /** A strategy picked under the chart: its trades are drawn in place of the ICT signals. */
  const [strat, setStrat] = useState("");
  const lots = useLots();
  const favourites = useFavourites();
  const chartBox = useRef<HTMLDivElement>(null);

  const q = useDesk<HtfBoard>("fx/htf", { tf: htf }, { every: (d) => (d?.busy ? 5000 : 60_000) });
  const b = q.data;
  const rows = useMemo(() => [...(b?.rows ?? [])].sort(byInterest(favourites)), [b, favourites]);
  // The pair on screen when nobody has chosen one: the most interesting at the start. It must not change under the reader's eyes.
  const first = useRef<string>();
  first.current ??= rows[0]?.sym;
  const sym = picked ?? first.current;
  const p = useDesk<HtfPlot>("fx/htf/plot", { sym, tf: htf }, { enabled: !!sym, every: b?.busy ? 5000 : 60_000 });
  const { q: chart, d, tick, bar, price, moving } = useFxChart(sym, tf);
  const plotted = p.data;
  const read = plotted?.read;

  // The candles are those of the chosen length; the levels are the larger timeframe's own and never change with them.
  const key = keyOn ? plotted?.key : undefined;
  const liquidityOn = !off.includes("liquidity");
  const lines = useMemo(() => {
    if (!read || !key) return read;
    // The nearest two each way: more would hide the candles.
    const near = named(key).filter((z) => /[12]$/.test(z.name)).map((z) => ({ label: z.name, price: z.side > 0 ? z.hi : z.lo }));
    return { ...read, liquidity: { ...read.liquidity, levels: [...(liquidityOn ? (read.liquidity?.levels ?? []) : []), ...near] } };
  }, [read, key, liquidityOn]);
  const data = useMemo(() => (d ? ({ ...d, read: lines ?? null } as unknown as LabChart) : null), [d, lines]);
  const digits = d?.digits ?? 5;
  const plot = useMemo(() => (read ? { label: LABEL[htf], bias: read.bias, range: read.range, fit, digits } : undefined), [read, htf, fit, digits]);
  const layers = useMemo(() => ({ vwap: false, ...Object.fromEntries(LAYERS.map(([k]) => [k, !off.includes(k)])), ...(key ? { liquidity: true } : {}) }) as Layers, [off, key]);
  const drawn = strat && tf !== "1d" ? strat : "";
  const averages = useAverages("intraday", drawn || undefined);
  const other = useDesk<FxTrades>("fx/trades", { sym, tf, strat: drawn }, { enabled: !!sym && !!drawn, every: 30_000 }).data;
  const trades = useMemo(() => (drawn ? (other ? { sym: other.sym, trades: other.trades } : null) : plotted ? { sym: plotted.sym, trades: plotted.trades } : null), [drawn, other, plotted]);
  const pip = d?.pip;
  const pipUsd = d?.pip_usd ?? null;
  const words = useMemo(() => (pip ? tradeWords({ pip, pip_usd: pipUsd }, lots) : undefined), [pip, pipUsd, lots]);
  const sessions = useMemo(() => (sessionsOn && d && hasSessions(d.tf) ? sessionSpans(d.candles) : undefined), [sessionsOn, d]);
  const running = plotted?.trades.filter((t) => t.status !== "CLOSED").pop() ?? null;
  const row = b?.rows.find((r) => r.sym === sym);
  const now = running && tick ? liveNote(running, tick) : null;

  const show = (s: string, trade: Trade | null = null) => {
    setPicked(s);
    setGoTo(trade);
    if (trade) setStrat("");
    chartBox.current?.scrollIntoView?.({ block: "nearest" });
  };
  const pairButton = (s: string, trade: Trade | null = null) => (
    <button type="button" onClick={() => show(s, trade)} aria-pressed={s === sym} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
      {s}
    </button>
  );
  const larger = <Segmented<HtfTf> ariaLabel="Larger timeframe" value={htf} onChange={setHtf} options={HTFS} size="md" />;
  const seen = rows.filter((r) => matches(r, filter, favourites));

  const chartPanel = (b: HtfBoard) => (
    <Panel>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Label htmlFor="ict-pair" className="sr-only">
          Pair
        </Label>
        <Select value={sym} onValueChange={(s) => show(s)}>
          <SelectTrigger id="ict-pair" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {b.rows.map((r) => (
              <SelectItem key={r.sym} value={r.sym}>
                {r.sym}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {full ? larger : null}
        <Segmented<FxChartTf | "1d"> ariaLabel="Candles on the chart" value={tf} onChange={setTf} options={CHART_TFS} size="md" />
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Levels on the chart">
          {LAYERS.map(([k, label]) => (
            <Chip key={k} selected={!off.includes(k)} onClick={() => setOff((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]))}>
              {label}
            </Chip>
          ))}
          <Chip selected={sessionsOn && hasSessions(tf)} disabled={!hasSessions(tf)} title={hasSessions(tf) ? sessionHours(Date.now() / 1000) : "Shown on candles up to 1 hour"} onClick={toggleSessions}>
            Sessions
          </Chip>
          <Chip selected={keyOn} title="The two nearest supports and resistances, listed under the chart" onClick={() => setKeyOn(!keyOn)}>
            Support and resistance
          </Chip>
          <Chip selected={fit} title="Keep the nearest level above and below the price on the screen" onClick={() => setFit(!fit)}>
            Fit levels
          </Chip>
          {drawn ? (
            <Chip selected title="Show the ICT signals again" onClick={() => setStrat("")}>
              {drawn} trades ×
            </Chip>
          ) : null}
          <AverageKey averages={averages} />
        </div>
        <div className="ml-auto">
          <FullWindowButton full={full} onChange={setFull} />
        </div>
      </div>
      <p className="mb-2 text-body-sm text-muted-foreground">
        {d && price !== undefined && price !== null ? (
          <>
            <b className="font-num text-foreground">{price.toFixed(d.digits)}</b> · {moving ? <b className="text-bullish">Live</b> : tick ? "no new prices: the market is quiet or closed" : (OLD[d.meta.reason ?? ""] ?? "waiting for the live price")}
            {tick?.at ? ` · last price ${when(tick.at)}` : ""}
            {plotted ? ` · ${LABEL[htf]} levels from closed candles up to ${when(plotted.last + 300)} IST` : ""}
          </>
        ) : (
          "Loading"
        )}
      </p>
      {read && d ? <p className="mb-2 max-w-[110ch] text-body-sm">{reading(read, LABEL[htf], price ?? read.price, d.digits, when)}</p> : null}
      <div className={cn("ml relative", full ? "h-[max(320px,calc(100dvh-230px))]" : "h-[380px] md:h-[540px]")}>
        {data ? (
          <SmartChart data={data} digits={d?.digits} layers={layers} all={false} trades={trades} hot={hot} live={bar} goTo={goTo} studies={NO_STUDIES} averages={averages} plot={plot} sessions={sessions} words={words} />
        ) : (
          <LabState label="Chart" error={chart.error} loading={chart.isPending} onRetry={() => void chart.refetch()} />
        )}
      </div>
      {plotted ? (
        <p className="mt-2 text-body-sm">
          {sym} direction now: <b>{directions(plotted)}</b>
        </p>
      ) : null}
      <details className="mt-2 text-body-sm text-muted-foreground">
        <summary className="w-fit cursor-pointer rounded-chip focus-visible:shadow-focus focus-visible:outline-none">What the labels mean</summary>
        <dl className="mt-1 grid max-w-[110ch] gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          {KEY.map(([k, text]) => (
            <Fragment key={k}>
              <dt className="font-semibold text-foreground">{k}</dt>
              <dd>{text}</dd>
            </Fragment>
          ))}
          <dt className="font-semibold text-foreground">Sessions</dt>
          <dd>Shaded on candles up to 1 hour: {sessionHours(Date.now() / 1000)}. They follow New York&apos;s clock, so they move by an hour in summer.</dd>
        </dl>
      </details>
      {p.error && !plotted ? <LabState label="Levels" error={p.error} onRetry={() => void p.refetch()} /> : null}
      {running ? (
        <p className="mt-2 text-body-sm" role="status">
          {sideWord(running.side)} {running.p_in.toFixed(running.digits)} · {stateOf(running)} · half out {running.tp1.toFixed(running.digits)} · {d ? <TradeMoney t={running} v={d} digits={running.digits} /> : null} · {running.concepts.join(", ")}
          {running.strength ? ` · ${running.strength.word}: ${directions(running.strength)} at the signal` : ""}
          {now ? (
            <>
              {" "}
              · price now <b className={cn("font-num", toneOf(now.r))}>{signedR(now.r)}</b> from the entry
              {now.note ? <b className="text-warning"> · {now.note}; counted when the 5-minute candle closes</b> : null}
            </>
          ) : null}
        </p>
      ) : row?.wait ? (
        <p className="mt-2 text-body-sm" role="status">
          {touched(row.wait.kind)} {when(row.wait.at)}. A signal needs a {minutes(b.confirm)} candle that breaks the structure {row.bias > 0 ? "upwards" : "downwards"} by {when(row.wait.ends)}.
        </p>
      ) : (
        <p className="mt-2 text-body-sm text-muted-foreground">No signal on {sym} now.</p>
      )}
      {sym && d && plotted?.key ? <KeyLevelsTable sym={sym} k={plotted.key} v={d} digits={d.digits} /> : null}
      {sym && tf !== "1d" ? <PairPerformance sym={sym} tf={tf} strat={strat} onPick={(s) => setStrat(s === strat ? "" : s)} /> : <p className="mt-2 text-body-sm text-muted-foreground">Strategy performance is worked out for candles from 1 minute to 4 hours.</p>}
    </Panel>
  );

  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Forex ICT tracker"
        description="ICT and SMC levels of a larger timeframe on 30 pairs. They stay in place on the chart whatever candles you choose, and their signals are followed after every 5-minute candle."
        source={<Badge variant="info">MetaTrader 5 candles</Badge>}
        actions={full ? null : larger}
      />
      <LabState label="Forex ICT tracker" error={b ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {b ? (
        <>
          {b.problem ? <p className="text-body-sm text-warning">{PROBLEMS[b.problem] ?? b.problem}</p> : null}
          {!b.rows.length ? (
            <p role="status" className="text-body-sm text-muted-foreground">
              {b.busy ? `Copying 5-minute candles, ${b.done} of ${b.of} pairs. The first time takes about a minute.` : "No 5-minute candles yet. Open MetaTrader 5 and log in first."}
            </p>
          ) : (
            <>
              <div ref={chartBox} data-ict-chart="">
                {full ? null : chartPanel(b)}
              </div>
              <Dialog open={full} onOpenChange={setFull}>
                <DialogContent className="block h-dvh max-h-none max-w-none overflow-auto rounded-none p-2 pt-12 sm:left-0 sm:top-0 sm:max-h-none sm:w-full sm:translate-x-0 sm:rounded-none">
                  <DialogTitle className="sr-only">Forex ICT tracker, {sym}</DialogTitle>
                  <DialogDescription className="sr-only">The chart over the whole window. Escape closes it.</DialogDescription>
                  {chartPanel(b)}
                </DialogContent>
              </Dialog>

              <Panel title="Pairs" note={b.last ? `Candles up to ${formatDateIST(new Date(b.last * 1000))}, ${time(b.last + 300)}${b.busy ? (b.done < b.of ? `. Copying new ones, ${b.done} of ${b.of}` : ". Scanning the other pairs") : ""}` : undefined}>
                <div className="mb-2">
                  <FxPick value={filter} onChange={setFilter} />
                </div>
                <ScrollRegion label="Pairs" className="max-h-[420px] overflow-y-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-3">Pair</TableHead>
                        <TableHead className="px-3">{LABEL[htf]} trend</TableHead>
                        <TableHead className="px-3">State</TableHead>
                        <TableHead className="px-3">Nearest level with the trend</TableHead>
                        <TableHead className="px-3 text-right">Pips away</TableHead>
                        <TableHead className="px-3 text-right">Price</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {seen.map((r) => (
                        <TableRow key={r.sym} data-state={r.sym === sym ? "selected" : undefined}>
                          <TableCell className="whitespace-nowrap px-3">
                            <FavStar sym={r.sym} /> {pairButton(r.sym)}
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-3 text-body-sm">
                            <b className={r.bias > 0 ? "text-bullish" : r.bias < 0 ? "text-bearish" : undefined}>{r.bias > 0 ? "Up" : r.bias < 0 ? "Down" : "None"}</b>
                            {r.event ? <span className="text-muted-foreground"> · {r.event.type} {when(r.event.time)}</span> : null}
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-3 text-body-sm">
                            {r.signal ? (
                              <>
                                {sideWord(r.signal.side)} {stateOf(r.signal)} <span className={cn("font-num", toneOf(r.signal.R))}>{r.signal.status === "OPEN" ? signedR(r.signal.R) : ""}</span>
                              </>
                            ) : r.wait ? (
                              `${touched(r.wait.kind)}, waiting until ${when(r.wait.ends)}`
                            ) : (
                              <span className="text-muted-foreground">Watching</span>
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap px-3 text-body-sm">
                            {r.zone ? (
                              <>
                                {r.zone.kind} <span className="font-num">{r.zone.lo.toFixed(r.digits)}–{r.zone.hi.toFixed(r.digits)}</span>
                                {r.zone.tested ? <span className="text-muted-foreground"> · touched before</span> : null}
                              </>
                            ) : (
                              <span className="text-muted-foreground">None open</span>
                            )}
                          </TableCell>
                          <TableCell className={cell}>{r.zone ? (r.zone.pips === 0 ? "inside" : num(r.zone.pips, 1)) : num(null)}</TableCell>
                          <TableCell className={cell}>{r.price.toFixed(r.digits)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollRegion>
                {seen.length ? null : <p className="text-body-sm text-muted-foreground">No pair fits the search.</p>}
              </Panel>

              <Panel title="Signals" note="New and running first, favourites on top, then the latest finished ones. Times in IST">
                {b.signals.length ? (
                  <ScrollRegion label="Signals" className="max-h-[480px] overflow-y-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="px-3">Pair</TableHead>
                          <TableHead className="px-3">Found</TableHead>
                          <TableHead className="px-3">Level</TableHead>
                          <TableHead className="px-3">State</TableHead>
                          <TableHead className="px-3 text-right">Result</TableHead>
                          <TableHead className="px-3 text-right">Entry</TableHead>
                          <TableHead className="px-3 text-right">Stop</TableHead>
                          <TableHead className="px-3 text-right">Half out</TableHead>
                          <TableHead className="px-3 text-right">Rest out</TableHead>
                          <TableHead className="px-3">Strength</TableHead>
                          <TableHead className="px-3 text-right">Lots</TableHead>
                          <TableHead className="px-3">
                            <span className="sr-only">Publish</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {b.signals.map((s) => (
                          <TableRow key={`${s.sym}-${s.at}-${s.side}`} onMouseEnter={() => setHot(s.sym === sym ? (plotted?.trades.find((t) => t.at === s.at && t.side === s.side) ?? null) : null)} onMouseLeave={() => setHot(null)}>
                            <TableCell className="whitespace-nowrap px-3">
                              {pairButton(s.sym, s)} {sideWord(s.side)}
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-3 text-body-sm">
                              {when(s.at)}
                              {s.session ? <span className="block text-muted-foreground">{s.session}</span> : null}
                            </TableCell>
                            <TableCell className="px-3 text-body-sm">{s.concepts.join(", ")}</TableCell>
                            <TableCell className="whitespace-nowrap px-3 text-body-sm">{stateOf(s)}</TableCell>
                            <TableCell className={cn(cell, toneOf(s.R))}>{signedR(s.R)}</TableCell>
                            <TableCell className={cell}>{s.p_in.toFixed(s.digits)}</TableCell>
                            <TableCell className={cn(cell, "text-bearish")}>
                              {s.stop.toFixed(s.digits)}
                              <span className="block text-body-sm text-muted-foreground">{num(s.pips, 1)} pips</span>
                            </TableCell>
                            <TableCell className={cn(cell, "text-bullish")}>{s.tp1.toFixed(s.digits)}</TableCell>
                            <TableCell className={cn(cell, "text-bullish")}>
                              {s.target.toFixed(s.digits)}
                              <span className="block text-body-sm text-muted-foreground">{num(s.rr, 1)}R</span>
                            </TableCell>
                            <TableCell className="whitespace-nowrap px-3">{s.strength ? <StrengthText s={s.strength} /> : num(null)}</TableCell>
                            <TableCell className={cell}>{s.strength ? <LotsText pips={s.pips} rr={s.rr} pip_usd={s.pip_usd} /> : num(null)}</TableCell>
                            <TableCell className="px-3 text-right">{s.status === "CLOSED" ? null : <PublishButton compact title={`${s.sym}: ${LABEL[htf]} ICT signal`} text={message(s, lots)} />}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </ScrollRegion>
                ) : (
                  <p className="text-body-sm text-muted-foreground">No signal in the saved candles.</p>
                )}
                <StrengthNote />
              </Panel>

              <Panel title="How these signals did" note={b.from ? `${LABEL[htf]} levels, ${b.rows.length} pairs since ${formatDateIST(new Date(b.from * 1000))}, recorded spread paid` : undefined}>
                <ScrollRegion label="Results by level">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="px-3">Level</TableHead>
                        <TableHead className="px-3 text-right">Trades</TableHead>
                        <TableHead className="px-3 text-right">Won</TableHead>
                        <TableHead className="px-3 text-right">Average</TableHead>
                        <TableHead className="px-3 text-right">Total</TableHead>
                        <TableHead className="px-3 text-right">First, second half</TableHead>
                        <TableHead className="px-3">Verdict</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {b.record.map((r) => {
                        const [word, tone] = verdict(r);
                        return (
                          <TableRow key={r.name}>
                            <TableCell className="whitespace-nowrap px-3 font-semibold">{r.name}</TableCell>
                            <TableCell className={cell}>{r.summary.n}</TableCell>
                            <TableCell className={cell}>{r.summary.win === null ? num(null) : `${num(r.summary.win, 0)}%`}</TableCell>
                            <TableCell className={cn(cell, toneOf(r.summary.avgR))}>{signedR(r.summary.avgR)}</TableCell>
                            <TableCell className={cn(cell, toneOf(r.summary.totR))}>{signedR(r.summary.totR)}</TableCell>
                            <TableCell className={cell}>
                              {signedR(r.first)}, {signedR(r.second)}
                            </TableCell>
                            <TableCell className="px-3">
                              <Badge variant={tone}>{word}</Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </ScrollRegion>
                <p className="mt-2 max-w-[90ch] text-body-sm text-muted-foreground">
                  A signal needs four things, for buying (selling is the same upside down): the larger timeframe&apos;s last break of structure points up; price comes back to an order block or a fair value gap for the first time, or takes out a resting low and closes back above it; within two larger candles a {minutes(b.confirm)} candle closes above the last lower high; and the entry is in the lower half of the larger timeframe&apos;s swing with at least 2R to its high. The stop is under the level. Half goes out at 1R, the rest at the swing&apos;s high. 1R is the distance from entry to stop.
                </p>
              </Panel>
            </>
          )}
        </>
      ) : null}
      <SentAlerts />
      <Disclaimer />
    </div>
  );
}
