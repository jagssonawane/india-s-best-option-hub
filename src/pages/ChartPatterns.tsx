import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num, pct } from "@/components/stockScan/format";
import { Disclaimer } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink, ChartPopup, ROW_LINK } from "@/components/swing/ChartPopup";
import { LabState, LabTag, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { formatDateIST } from "@/lib/options";
import { useLab, type BreakTf, type Shape, type Shapes } from "@/lib/swing/api";
import { CANDLE_PATTERNS, type Past, type PatternInfo } from "@/lib/swing/candlePatterns";

const PAGE = 50;
const TFS = [
  { value: "1d", label: "1 day", unit: "day", candles: "daily", ahead: "20 days", soon: "10 days" },
  { value: "1w", label: "1 week", unit: "week", candles: "weekly", ahead: "8 weeks", soon: "4 weeks" },
  { value: "1M", label: "1 month", unit: "month", candles: "monthly", ahead: "6 months", soon: "3 months" },
] as const;
const CANDLE_STATE = { broke: "Confirmed", above: "Through, not closed", near: "Waiting", forming: "Waiting" } as const;
const STATE = { broke: ["Broke", "info"], above: ["Through, not closed", "warning"], near: ["About to", "neutral"], forming: ["Forming", "outline"] } as const;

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

const distance = (r: Shape) => (r.dist_pct >= 0 ? `${num(r.dist_pct, 1)}% to go` : `${num(-r.dist_pct, 1)}% past`);

export default function ChartPatterns() {
  useDocumentTitle("Chart patterns");
  const q = useLab<Shapes>("lab/shapes", undefined, { every: 300_000 });
  const d = q.data;
  const [tf, setTf] = useState<BreakTf>("1d");
  const [candles, setCandles] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  const [state, setState] = useState<"all" | Shape["state"]>("all");
  const [limit, setLimit] = useState(PAGE);
  const t = TFS.find((x) => x.value === tf)!;
  const all = (candles ? d?.candles : d?.tf)?.[tf] ?? [];
  const patterns = candles ? CANDLE_PATTERNS : SHAPES;
  const inState = all.filter((r) => state === "all" || r.state === state || (state === "broke" && r.state === "above"));
  const rows = inState.filter((r) => !names.length || names.includes(r.name));
  const shown = patterns.filter((p) => names.includes(p.name) || (!candles && !names.length));
  const reset = () => setLimit(PAGE);
  return (
    <div className="space-y-3 pb-4">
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
          <Panel title="Patterns" note={`${d.checked} stocks, close of ${formatDateIST(d.day)}`}>
            <div className="mb-3 flex flex-wrap gap-3">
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
            </div>
            <div className="flex flex-wrap gap-1.5">
              {patterns.filter((p) => !candles || names.includes(p.name) || inState.some((r) => r.name === p.name)).map((p) => (
                <Chip
                  key={p.name}
                  selected={names.includes(p.name)}
                  meta={inState.filter((r) => r.name === p.name).length}
                  onClick={() => {
                    setNames((c) => (c.includes(p.name) ? c.filter((x) => x !== p.name) : [...c, p.name]));
                    reset();
                  }}
                >
                  {p.name}
                </Chip>
              ))}
            </div>
          </Panel>
          <Panel title={`${rows.length} found`} note={`On ${t.candles} candles`}>
            {rows.length ? (
              <ScrollRegion label="Stocks with a chart pattern" className="max-h-[620px]">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Stock</TableHead>
                      <TableHead>Pattern</TableHead>
                      <TableHead>State</TableHead>
                      {(candles ? ["Close", "Confirms at", "Distance", "Fails at", "Volume"] : ["Close", "Line", "Distance", "Stop", "Height target", "Length", "Volume"]).map((h) => (
                        <TableHead key={h} className="text-right">
                          {h}
                        </TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, limit).map((r) => (
                      <TableRow key={`${r.sym} ${r.name}`} className="relative">
                        <TableCell>
                          <ChartLink symbol={r.sym} tf="1d" shape={`${tf}:${r.kind}:${r.side}`} className={ROW_LINK} />
                          <span className="block text-body-sm text-muted-foreground">{r.sector}</span>
                        </TableCell>
                        <TableCell className={r.side > 0 ? "text-bullish" : "text-bearish"}>
                          {r.name}
                          {r.kind === "line" ? <span className="block text-body-sm text-muted-foreground">{r.touches} touches</span> : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={STATE[r.state][1]}>{candles ? CANDLE_STATE[r.state] : STATE[r.state][0]}</Badge>{" "}
                          {r.ago === null ? null : <span className="text-body-sm text-muted-foreground">{r.ago ? `${r.ago} ${t.unit}${r.ago === 1 ? "" : "s"} ago` : `last ${t.unit}`}</span>}
                        </TableCell>
                        <TableCell className="text-right font-num tabular-nums">{num(r.close)}</TableCell>
                        <TableCell className="text-right font-num tabular-nums">{num(r.line)}</TableCell>
                        <TableCell className="whitespace-nowrap text-right font-num tabular-nums">{distance(r)}</TableCell>
                        <TableCell className="text-right font-num tabular-nums">{num(r.stop)}</TableCell>
                        {candles ? null : (
                          <>
                            <TableCell className="text-right font-num tabular-nums">{num(r.target)}</TableCell>
                            <TableCell className="whitespace-nowrap text-right font-num tabular-nums">
                              {r.candles} {t.unit}s
                            </TableCell>
                          </>
                        )}
                        <TableCell className="text-right font-num tabular-nums">{r.vol === null ? num(null) : `${num(r.vol, 1)}×`}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollRegion>
            ) : (
              <p className="text-body-sm text-muted-foreground">No stock shows this now.</p>
            )}
            {rows.length > limit ? (
              <Button className="mt-2" size="pill" variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                Show {Math.min(PAGE, rows.length - limit)} more
              </Button>
            ) : null}
            <p className="mt-2 max-w-[100ch] text-body-sm text-muted-foreground">
              {candles
                ? "Patterns of the last 3 finished candles, the newest of each direction. Confirmed: a later candle closed beyond the pattern's high, or its low when it points down. After a close beyond the other end it leaves the list. Volume: the pattern's last candle against the 20 before it."
                : "Stop: beyond the last swing of the pattern. Height target: the pattern's height measured from its line, a textbook figure and not a forecast. Volume: the breaking candle against the 20 before it."}
            </p>
          </Panel>
          <Panel title="How they are found, and what they earned">
            <p className="mb-2 max-w-[100ch] text-body-sm">
              <b>No pattern is a reason to buy by itself.</b> {candles
                ? `In our test stocks did no better than the average stock after any of these 30 on daily candles. ${names.length ? "" : "Choose a pattern above for its rule and its own result."}`
                : "In our test none that points up beat the average stock reliably. The one clear result is a warning: stocks that closed below a monthly trend line did worse than the average stock over the next 6 months."}
            </p>
            <dl className="grid gap-x-6 gap-y-3 md:grid-cols-2">
              {shown.map((p) => (
                <div key={p.name} className="text-body-sm">
                  <dt className="font-semibold">{p.name}</dt>
                  <dd>{p.rule}</dd>
                  <dd className="text-muted-foreground">
                    <PastResult past={p.past[tf]} ahead={candles ? t.soon : t.ahead} />
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
          <Disclaimer />
        </>
      ) : null}
      <ChartPopup />
    </div>
  );
}
