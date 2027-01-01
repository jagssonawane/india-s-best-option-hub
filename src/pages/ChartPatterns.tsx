import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num, pct, toneOf } from "@/components/stockScan/format";
import { PriceLine } from "@/components/stockScan/PriceLine";
import { Disclaimer } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink, ChartPopup, ROW_LINK } from "@/components/swing/ChartPopup";
import { ShapeSketch } from "@/components/swing/ShapeSketch";
import { daysAgo, signed } from "@/components/swing/shapeSignal";
import { LabState, LabTag, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { formatDateIST } from "@/lib/options";
import { useLab, type BreakTf, type Shape, type Shapes } from "@/lib/swing/api";
import { CANDLE_PATTERNS, type Past, type PatternInfo } from "@/lib/swing/candlePatterns";
import { cn } from "@/lib/utils";

const PAGE = 50;
const TFS = [
  { value: "1d", label: "1 day", unit: "day", candles: "daily", ahead: "20 days", soon: "10 days" },
  { value: "1w", label: "1 week", unit: "week", candles: "weekly", ahead: "8 weeks", soon: "4 weeks" },
  { value: "1M", label: "1 month", unit: "month", candles: "monthly", ahead: "6 months", soon: "3 months" },
] as const;
const CANDLE_STATE = { broke: "Confirmed", above: "Through", near: "Waiting", forming: "Waiting" } as const;
const STATE = { broke: ["Broke", "info"], above: ["Through", "warning"], near: ["About to", "neutral"], forming: ["Forming", "outline"] } as const;

/** Test on 237 stocks, 2015 to 2026: gain against the average stock after the break, its standard error, and the number of breaks. */
const SHAPES: PatternInfo[] = [
  { name: "Trend line breakout", rule: "A falling or flat line over at least 3 swing highs, then a close above it.", past: { "1d": [-0.46, 0.13, 10721], "1w": [-0.75, 0.36, 3435], "1M": [1.2, 2.21, 694] } },
  { name: "Trend line breakdown", rule: "A rising or flat line under at least 3 swing lows, then a close below it.", past: { "1d": [-0.24, 0.11, 12901], "1w": [-0.59, 0.44, 4375], "1M": [-4.86, 1.39, 813] } },
  { name: "Cup and handle", rule: "After a rise, a round bottom 12 to 50% deep between two equal highs, then a handle that gives back less than half. Break: a close above the right high.", past: { "1d": [-0.69, 0.66, 275], "1w": [1.31, 1.3, 108], "1M": [-1.84, 8.48, 7] } },
  { name: "Head and shoulders", rule: "After a rise, three highs with the middle one highest and the outer two alike. Break: a close below the line through the two lows between them.", past: { "1d": [-0.09, 0.42, 921], "1w": [-0.5, 0.93, 219], "1M": [-8.93, 8, 11] } },
  { name: "Inverse head and shoulders", rule: "The same upside down, after a fall. Break: a close above the line through the two highs.", past: { "1d": [-0.15, 0.46, 893], "1w": [0.3, 1.15, 242], "1M": [13.12, 7.11, 30] } },
  { name: "Double top", rule: "After a rise, two highs at about the same price. Break: a close below the low between them.", past: { "1d": [-0.94, 0.58, 379], "1w": [-2.48, 2.84, 41], "1M": [46.43, 29.01, 2] } },
  { name: "Double bottom", rule: "After a fall, two lows at about the same price. Break: a close above the high between them.", past: { "1d": [-1.25, 0.64, 501], "1w": [-3.68, 1.54, 80], "1M": [-6.19, 24.25, 4] } },
];
const ENOUGH = 50;

function PastResult({ past: [gain, error, n], ahead }: { past: Past; ahead: string }) {
  if (n < ENOUGH) return <>Seen only {n} times since 2015, too few to judge.</>;
  return (
    <>
      Since 2015, seen {num(n, 0)} times: {pct(gain, 1)} against the average stock over the next {ahead} (± {num(error, 1)}).
    </>
  );
}

/** The rule of each pattern and what stocks did after it. */
const Rules = ({ patterns, tf, ahead }: { patterns: readonly PatternInfo[]; tf: BreakTf; ahead: string }) => (
  <dl className="grid gap-x-8 gap-y-3 md:grid-cols-2">
    {patterns.map((p) => (
      <div key={p.name}>
        <dt className="text-headline">{p.name}</dt>
        <dd className="text-body">{p.rule}</dd>
        <dd className="text-body-sm text-muted-foreground">
          <PastResult past={p.past[tf]} ahead={ahead} />
        </dd>
      </div>
    ))}
  </dl>
);

/** The last close among the pattern's stop, its signal (or the line it still has to break) and its target. */
function ShapeLine({ row: r }: { row: Shape }) {
  const candle = r.kind === "candle";
  const signal = r.signal ?? null;
  const away = (v: number) => pct((v / r.close - 1) * 100, 1);
  return (
    <PriceLine
      length={168}
      price={r.close}
      zero={signal ?? r.line}
      move={signal === null ? (r.close / r.line - 1) * 100 : null}
      note={candle ? "from confirming" : "from the line"}
      down={r.side < 0}
      waiting={signal === null}
      title={`From the close: stop ${away(r.stop)}${r.target === null ? "" : `, target ${away(r.target)}`}. ${candle ? "Confirms at" : "Line"} ${num(r.line)}`}
      marks={[
        { name: candle ? "Fails" : "Stop", price: r.stop, tone: "text-bearish" },
        signal === null ? { name: candle ? "Confirms" : "Line", price: r.line } : { name: "Signal", price: signal },
        ...(r.target === null ? [] : [{ name: "Target", price: r.target, tone: "text-bullish" }]),
      ]}
    />
  );
}

export default function ChartPatterns() {
  useDocumentTitle("Chart patterns");
  const q = useLab<Shapes>("lab/shapes", undefined, { every: 300_000 });
  const d = q.data;
  const [tf, setTf] = useState<BreakTf>("1d");
  const [candles, setCandles] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [state, setState] = useState<"all" | Shape["state"]>("all");
  const [side, setSide] = useState<"all" | "up" | "down">("all");
  const [limit, setLimit] = useState(PAGE);
  const t = TFS.find((x) => x.value === tf)!;
  const all = (candles ? d?.candles : d?.tf)?.[tf] ?? [];
  const patterns = candles ? CANDLE_PATTERNS : SHAPES;
  const inState = all.filter((r) => (side === "all" || r.side > 0 === (side === "up")) && (state === "all" || r.state === state || (state === "broke" && r.state === "above")));
  const rows = inState.filter((r) => !names.length || names.includes(r.name));
  const shown = patterns.filter((p) => names.includes(p.name));
  const reset = () => setLimit(PAGE);
  return (
    <div className="flex flex-col gap-3 pb-4">
      <PageHeader
        variant="compact"
        title="Chart patterns"
        description="Nifty 500 and F&O stocks with a trend line break, cup and handle, head and shoulders, double top, double bottom or one of 30 candlestick patterns on daily, weekly or monthly candles. Worked out once every trading evening from 18:00. Click a stock to see the pattern drawn on its chart."
        source={<LabTag meta={d?.day ? d.meta : null} loading={q.isPending} />}
      />
      <LabState label="Chart patterns" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d && !d.day ? (
        <Panel title="No scan yet">
          <p className="text-body-sm text-muted-foreground">The first scan runs this evening after 18:00 IST, once the day&apos;s final candles are here. It takes a minute or two, and the swing engine has to be running.</p>
        </Panel>
      ) : null}
      {d?.day ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              size="md"
              ariaLabel="Kind of pattern"
              value={candles ? "candles" : "shapes"}
              options={[{ value: "shapes", label: "Chart shapes" }, { value: "candles", label: "Candlesticks" }]}
              onChange={(v) => {
                setCandles(v === "candles");
                setNames([]);
                setState("all");
                reset();
              }}
            />
            <Segmented
              size="md"
              ariaLabel="Direction"
              value={side}
              options={[{ value: "all", label: "Both" }, { value: "up", label: "Bullish" }, { value: "down", label: "Bearish" }]}
              onChange={(v) => {
                setSide(v);
                setNames([]);
                reset();
              }}
            />
            <Segmented size="md" ariaLabel="Candle length" value={tf} options={TFS} onChange={(v) => (setTf(v), reset())} />
            <Segmented
              size="md"
              ariaLabel="State"
              value={state}
              options={
                candles
                  ? [{ value: "all", label: "All" }, { value: "broke", label: "Confirmed" }, { value: "forming", label: "Waiting" }]
                  : [{ value: "all", label: "All" }, { value: "broke", label: "Broke" }, { value: "near", label: "About to" }, { value: "forming", label: "Forming" }]
              }
              onChange={(v) => (setState(v), reset())}
            />
            <p className="text-body-sm text-muted-foreground sm:ml-auto">
              {d.checked} stocks, close of {formatDateIST(d.day)}
            </p>
          </div>
          <div className="grid items-start gap-3 xl:grid-cols-[208px_minmax(0,1fr)]">
            <Panel title="Patterns" actions={names.length ? <Button variant="link" size="sm" className="h-auto p-0" onClick={() => (setNames([]), reset())}>Show all</Button> : null}>
              <ul className="flex flex-wrap gap-1.5 xl:-mx-1.5 xl:flex-col xl:gap-0.5">
                {patterns.filter((p) => (!candles && side === "all") || names.includes(p.name) || inState.some((r) => r.name === p.name)).map((p) => {
                  const on = names.includes(p.name);
                  const [gain, , seen] = p.past[tf];
                  return (
                    <li key={p.name}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => {
                          setNames((c) => (on ? c.filter((x) => x !== p.name) : [...c, p.name]));
                          reset();
                        }}
                        className={cn(
                          "grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2 rounded-md px-2.5 py-1.5 text-left text-body transition-colors duration-fast hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none max-xl:min-h-11 max-xl:items-center max-xl:border max-xl:border-border",
                          on && "bg-muted font-medium",
                        )}
                      >
                        <span>{p.name}</span>
                        <span className="text-right font-num tabular-nums text-muted-foreground">{inState.filter((r) => r.name === p.name).length}</span>
                        <span className="col-span-2 text-body-sm text-muted-foreground max-xl:hidden">{seen < ENOUGH ? "too few past cases to judge" : `${pct(gain, 1)} against the average`}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Panel>
            <Panel title={`${rows.length} found`} note={`On ${t.candles} candles. Click a stock to see the pattern on its chart`}>
              {names.length ? (
                <div className="mb-4 mt-1">
                  <Rules patterns={shown} tf={tf} ahead={candles ? t.soon : t.ahead} />
                </div>
              ) : null}
              {rows.length ? (
                <ScrollRegion label="Stocks with a chart pattern" className="max-h-[75vh]">
                  <Table className="[&_:is(td,th)]:px-2">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Stock</TableHead>
                        <TableHead>Pattern</TableHead>
                        <TableHead>State</TableHead>
                        {["Signal price", "Since signal"].map((h) => (
                          <TableHead key={h} className="whitespace-nowrap text-right">
                            {h}
                          </TableHead>
                        ))}
                        <TableHead className="whitespace-nowrap">{candles ? "Price, fails and confirms at" : "Price, stop and target"}</TableHead>
                        <TableHead className="text-right">Volume</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.slice(0, limit).map((r) => (
                        <TableRow key={`${r.sym} ${r.name}`} className="relative">
                          <TableCell>
                            <ChartLink symbol={r.sym} tf="1d" shape={`${tf}:${r.kind}:${r.side}`} className={ROW_LINK} />
                            <span className="block max-w-28 truncate text-body-sm text-muted-foreground" title={r.sector}>
                              {r.sector}
                            </span>
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              {candles ? null : <ShapeSketch shape={r} />}
                              <div>
                                <span className={r.side > 0 ? "text-bullish" : "text-bearish"}>{r.name}</span>
                                {candles ? null : (
                                  <span className="block text-body-sm text-muted-foreground">
                                    {r.kind === "line" ? `${r.touches} touches, ` : ""}
                                    {r.candles} {t.unit}s long
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <Badge variant={STATE[r.state][1]}>{candles ? CANDLE_STATE[r.state] : STATE[r.state][0]}</Badge>
                            {r.state === "above" ? <span className="block pt-0.5 text-body-sm text-muted-foreground">not closed yet</span> : null}
                            {candles && r.ago !== null ? <span className="block pt-0.5 text-body-sm text-muted-foreground">seen {r.ago ? `${r.ago} ${t.unit}${r.ago === 1 ? "" : "s"} ago` : `last ${t.unit}`}</span> : null}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-num tabular-nums">
                            {r.signal ? (
                              <>
                                <span className="font-medium">{num(r.signal)}</span>
                                <span className="block text-body-sm text-muted-foreground" title={formatDateIST(r.signal_day!)}>
                                  {daysAgo(r.signal_days!)}
                                </span>
                              </>
                            ) : (
                              "-"
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right font-num tabular-nums">
                            {r.signal ? (
                              <span className={toneOf((r.close - r.signal) * r.side)}>
                                <span className="font-medium">{pct((r.close / r.signal - 1) * 100)}</span>
                                <span className="block text-body-sm">{signed(r.close - r.signal)}</span>
                              </span>
                            ) : (
                              "-"
                            )}
                          </TableCell>
                          <TableCell>
                            <ShapeLine row={r} />
                          </TableCell>
                          <TableCell className="text-right font-num tabular-nums">{r.vol === null ? "-" : `${num(r.vol, 1)}×`}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollRegion>
              ) : (
                <p className="text-body text-muted-foreground">No stock shows this now.</p>
              )}
              {rows.length > limit ? (
                <Button className="mt-2" size="pill" variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                  Show {Math.min(PAGE, rows.length - limit)} more
                </Button>
              ) : null}
              <p className="mt-3 max-w-[100ch] text-body-sm text-muted-foreground">
                {candles
                  ? "Patterns of the last 3 finished candles, the newest of each direction. Signal price: the close that confirmed it. Since signal is green when the price went the pattern's way. Confirmed: a later candle closed beyond the pattern's high, or its low when it points down. After a close beyond the other end it leaves the list. Volume: the pattern's last candle against the 20 before it."
                  : "In the sketch the dashed line is the one that has to break and the dot is the last close. Signal price: the close of the candle that broke the line, with the trading days since. Since signal: the price move from there to the last close, green when it went the pattern's way. Stop: beyond the last swing of the pattern. Target: the pattern's height measured from its line, a textbook figure and not a forecast. Volume: the breaking candle against the 20 before it."}
              </p>
            </Panel>
          </div>
          <Panel title="How they are found, and what they earned">
            <p className="max-w-[100ch] text-body">
              <b>No pattern is a reason to buy by itself.</b> {candles
                ? `In our test stocks did no better than the average stock after any of these 30 on daily candles. ${names.length ? "" : "Choose a pattern above for its rule and its own result."}`
                : "In our test none that points up beat the average stock reliably. The one clear result is a warning: stocks that closed below a monthly trend line did worse than the average stock over the next 6 months."}
            </p>
            {candles || names.length ? null : (
              <div className="mt-4">
                <Rules patterns={SHAPES} tf={tf} ahead={t.ahead} />
              </div>
            )}
          </Panel>
          <Disclaimer />
        </>
      ) : null}
      <ChartPopup />
    </div>
  );
}
