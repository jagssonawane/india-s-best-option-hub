import { whileTrading } from "@/lib/marketData/policy";
import { useMemo, useState } from "react";
import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { AiReviewDialog } from "@/components/desk/AiReviewDialog";
import { useSearchParams } from "react-router-dom";
import { AiScan } from "@/components/desk/AiScan";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { SWING_ALERTS } from "@/components/alerts/alertLinks";
import { Cross15 } from "@/components/desk/Cross15";
import { IctSetups } from "@/components/desk/IctSetups";
import { StrategyPicker } from "@/components/desk/StrategyPicker";
import { PublishButton } from "@/components/desk/PublishButton";
import { SetupMap, type MapPoint } from "@/components/desk/SetupMap";
import { num, pct, sortRows, toneOf, type Sort } from "@/components/stockScan/format";
import { PriceLine } from "@/components/stockScan/PriceLine";
import { Disclaimer, MissingNote, SortHead } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink, ChartPopup } from "@/components/swing/ChartPopup";
import { Figures } from "@/components/swing/Figures";
import { LabState, LabTag, Panel, Pct, TextLink } from "@/components/swing/parts";
import { Spark } from "@/components/swing/Spark";
import { useOpenChart } from "@/components/swing/useOpenChart";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useDesk, type AiScanAnswer, type Company, type Screen, type Setup, type StockRow } from "@/lib/desk/api";
import { formatDateIST } from "@/lib/options";
import { stockHref } from "@/lib/swing/calc";

const PAGE = 25;
type Row = StockRow & { setup: Setup | null; more: number };
type Key = "ai" | "sym" | "move" | "ago" | "risk" | "avg" | "rs63" | "vol_ratio" | "pe";

/** Per cent from the signal's entry to the last close. */
const moved = (r: Row) => (r.setup ? (r.close / r.setup.entry - 1) * 100 : null);
const read = (r: Row, k: Key): string | number | null =>
  (k === "move" ? moved(r) : k === "ago" ? r.setup?.ago : k === "risk" ? r.setup?.risk_pct : k === "avg" ? r.setup?.past?.avg : k === "ai" ? null : r[k]) ?? null;

const COMPANY: [keyof Company, keyof Company, string, string, (v: number) => string, (v: number) => string][] = [
  ["roe", "de", "ROE, debt", "Return on equity, and debt as a multiple of equity", (v) => `${num(v, 1)}%`, (v) => `${num(v)}×`],
  ["sales_growth", "profit_growth", "Sales, profit", "Growth of sales and of profit on last year's same quarter", (v) => pct(v, 1), (v) => pct(v, 1)],
];

const TABS = [
  ["setups", "Daily setups"],
  ["15m", "15 minutes: EMA 40/75"],
  ["ict", "ICT and SMC setups"],
  ["sent", "Alerts sent"],
] as const;

function Fired({ ago }: { ago: number }) {
  return <>{ago === 0 ? "last close" : ago === 1 ? "1 session ago" : `${ago} sessions ago`}</>;
}

export default function StrategyScreener() {
  useDocumentTitle("Strategy screener");
  const q = useDesk<Screen>("screen", undefined, { every: (d) => (d?.refreshing ? 15_000 : whileTrading(300_000)()) });
  const d = q.data;
  const [strats, setStrats] = useState<string[]>([]);
  const [fresh, setFresh] = useState(false);
  const [proven, setProven] = useState(true);
  const [found, setFound] = useState<AiScanAnswer | null>(null);
  const [sort, setSort] = useState<Sort<Key>>({ key: "avg", desc: true });
  const [limit, setLimit] = useState(PAGE);
  const [review, setReview] = useState<string | null>(null);
  const open = useOpenChart();
  const [url, setUrl] = useSearchParams();
  const view = TABS.find(([id]) => id === url.get("view"))?.[0] ?? "setups";
  const [asMap, setAsMap] = useState(false);
  const [ai, setAi] = useState(false);

  const edge = useMemo(() => new Set(d?.strategies.filter((s) => s.edge !== null).map((s) => s.name)), [d]);
  const rows = useMemo<Row[]>(() => {
    if (!d) return [];
    const wanted = found?.plan.strategies ?? strats;
    const order = found ? new Map(found.syms.map((s, i) => [s, i])) : null;
    const out = d.rows.flatMap((r): Row[] => {
      if (order && !order.has(r.sym)) return [];
      const fits = r.signals.filter((s) => (!wanted.length || wanted.includes(s.strat)) && (order || ((!fresh || s.ago === 0) && (!proven || wanted.length || edge.has(s.strat)))));
      return fits.length || order ? [{ ...r, setup: fits[0] ?? null, more: r.signals.length - (fits.length ? 1 : 0) }] : [];
    });
    if (order && sort.key === "ai") return out.sort((a, b) => order.get(a.sym)! - order.get(b.sym)!);
    return sortRows(out, sort, read);
  }, [d, strats, fresh, proven, found, sort, edge]);
  const shown = rows.slice(0, limit);
  const company = useDesk<Record<string, Company | null>>("company", { syms: shown.map((r) => r.sym).sort().join(",") }, { enabled: shown.length > 0 });
  const points = useMemo(
    () => rows.flatMap((r): MapPoint[] => (r.setup?.past ? [{ sym: r.sym, strat: r.setup.strat, kind: r.setup.kind, risk: r.setup.risk_pct, past: r.setup.past.avg, n: r.setup.past.n }] : [])),
    [rows],
  );
  const chosen = d?.strategies.filter((s) => strats.includes(s.name)) ?? [];
  const head = { sort, onSort: setSort };
  const reset = () => setLimit(PAGE);

  return (
    <div className="flex flex-col gap-3 pb-4">
      <PageHeader
        variant="compact"
        title="Strategy screener"
        description="Nifty 500 and F&O stocks where one of 28 swing strategies, or your own, fired in the last 5 sessions and its stop still holds, with entry, stop, how the same setup did on that stock before, and the company's finances."
        source={<LabTag meta={d?.meta} loading={q.isPending} />}
      />
      <Tabs value={view} onValueChange={(v) => setUrl(v === "setups" ? {} : { view: v })}>
        <div className="max-w-full overflow-x-auto">
          <TabsList aria-label="Parts of the strategy screener">
            {TABS.map(([id, label]) => (
              <TabsTrigger key={id} value={id}>
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="15m">
          <Cross15 />
        </TabsContent>
        <TabsContent value="ict">
          <IctSetups market="swing" onOpen={(sym) => open(sym)} />
        </TabsContent>
        <TabsContent value="sent">
          <SentAlerts types={SWING_ALERTS} />
        </TabsContent>
      </Tabs>
      {view === "setups" ? <LabState label="Strategy screener" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} /> : null}
      {d && view === "setups" ? (
        <>
          {d.refreshing ? (
            <p className="text-body-sm text-muted-foreground" role="status">
              Downloading the newest daily candles: {d.refreshing.done} of {d.refreshing.of}. The list below is of {formatDateIST(d.day)}.
            </p>
          ) : null}
          <Figures
            className="px-3 py-1"
            items={[
              { label: "Stocks checked", value: num(d.rows.length, 0), hint: `Close of ${formatDateIST(d.day)}` },
              { label: "With a live setup", value: num(d.rows.filter((r) => r.signals.length).length, 0), hint: `${d.rows.filter((r) => r.signals.some((s) => s.ago === 0)).length} fired at the last close` },
              { label: "Strategies with an edge", value: `${edge.size} of ${d.strategies.filter((s) => s.kind !== "own").length}`, hint: "Over owning every stock" },
              { label: "Market filter", value: d.nifty.up ? "On" : "Off", tone: d.nifty.up ? "text-bullish" : "text-bearish", hint: `NIFTY ${num(d.nifty.close, 0)}, 200-day average ${num(d.nifty.sma200, 0)}` },
            ]}
          />

          {ai ? (
            <AiScan
              scope={`All ${d.rows.length} stocks, daily candles and company figures`}
              onResult={(a) => {
                setFound(a);
                setSort({ key: a ? "ai" : "avg", desc: true });
                reset();
              }}
            />
          ) : null}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-3" data-tour="filters">
            {found ? (
              <p className="text-body">The AI scan chose these stocks. Clear it to filter by strategy again.</p>
            ) : (
              <>
                <StrategyPicker
                  strategies={d.strategies}
                  chosen={strats}
                  all={proven ? `Strategies with an edge (${edge.size})` : "All strategies"}
                  onChange={(names) => {
                    setStrats(names);
                    reset();
                  }}
                />
                <div className="flex items-center gap-2">
                  <Switch id="proven" checked={proven} onCheckedChange={setProven} disabled={strats.length > 0} />
                  <Label htmlFor="proven">Only strategies with an edge</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch id="fresh" checked={fresh} onCheckedChange={setFresh} />
                  <Label htmlFor="fresh">Fired at the last close only</Label>
                </div>
              </>
            )}
            <div className="flex flex-wrap items-center gap-3 sm:ml-auto">
              <Button
                variant="outline"
                aria-expanded={ai}
                data-tour="ai-scan"
                onClick={() => {
                  setAi(!ai);
                  // Closing the scan also ends its choice of stocks, which would have no explanation left.
                  if (ai && found) {
                    setFound(null);
                    setSort({ key: "avg", desc: true });
                  }
                }}
              >
                <Sparkles data-icon="inline-start" aria-hidden="true" /> {ai ? "Close the AI scan" : "Scan using AI"}
              </Button>
              <Segmented size="md" ariaLabel="Show the setups as" value={asMap ? "map" : "list"} options={[{ value: "list", label: "List" }, { value: "map", label: "Risk map" }]} onChange={(v) => setAsMap(v === "map")} />
            </div>
          </div>

          {chosen.length && !found ? (
            <ul className="flex flex-col gap-1 text-body">
              {chosen.map((s) => s.kind === "own" ? (
                <li key={s.name}>
                  <b>{s.name}</b>: your own strategy. <TextLink to={`/backtest?mode=swing&strategy=${encodeURIComponent(s.name)}`}>Backtest it</TextLink> for its record.
                </li>
              ) : (
                <li key={s.name}>
                  <b>{s.name}</b>: {num(s.n, 0)} trades on all stocks, {num(s.win, 1)}% won, <Pct v={s.net} /> a trade after costs, exit {s.exit}.{" "}
                  {s.edge === null ? <span className="text-warning">It did not beat simply owning every stock.</span> : `Edge over owning every stock ${pct(s.edge)}, ${pct(s.unseen)} in the years it was not chosen on.`}
                </li>
              ))}
            </ul>
          ) : null}

          {asMap ? (
            <Panel title="Risk now against the record" note={`${points.length} of ${rows.length} stocks have a past record`}>
              {points.length ? <SetupMap points={points} onOpen={(p) => open(p.sym, { trades: true, strat: p.strat })} /> : <p className="text-body text-muted-foreground">No setup in this choice has enough past trades to place it.</p>}
            </Panel>
          ) : (
          <Panel title={`${rows.length} stock${rows.length === 1 ? "" : "s"}`} note="Click a stock for its smart-money chart with this strategy's past trades">
            {rows.length ? (
              <ScrollRegion label="Stocks with a setup">
                <Table className="[&_:is(td,th)]:px-1 [&_:is(td,th):first-child]:sticky [&_:is(td,th):first-child]:left-0 [&_:is(td,th):first-child]:z-[1] [&_:is(td,th):first-child]:bg-card">
                  <TableHeader>
                    <TableRow>
                      <SortHead id="sym" align="left" {...head}>
                        Stock
                      </SortHead>
                      <TableHead className="px-3">60 days</TableHead>
                      <SortHead id="ago" align="left" title="The setup with the best record on this stock" {...head}>
                        Setup
                      </SortHead>
                      <SortHead id="move" align="left" title="The last close between the stop, the entry and the target, which is twice the risk above the entry. The change is since the signal; sorts by it" {...head}>
                        Price since the signal
                      </SortHead>
                      <SortHead id="risk" title="From entry to stop" {...head}>
                        Risk
                      </SortHead>
                      <SortHead id="avg" title="This setup on this stock in 5 years: average result after costs, share won, and profit factor (money won ÷ money lost)" {...head}>
                        Record here
                      </SortHead>
                      <SortHead id="rs63" title="3-month return minus NIFTY's" {...head}>
                        Vs NIFTY
                      </SortHead>
                      <SortHead id="vol_ratio" title="Last volume against its 50-day average" {...head}>
                        Volume
                      </SortHead>
                      <SortHead id="pe" {...head}>
                        P/E
                      </SortHead>
                      {COMPANY.map(([k, , label, title]) => (
                        <TableHead key={k} className="px-3 text-right" title={title}>
                          {label}
                        </TableHead>
                      ))}
                      <TableHead className="px-3">
                        <span className="sr-only">AI review</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shown.map((r) => {
                      const s = r.setup;
                      const c = company.data?.[r.sym];
                      const figure = (v: number | null | undefined, f: (v: number) => string, signed: boolean) =>
                        v === null || v === undefined ? company.isPending ? "…" : num(null) : <span className={signed ? toneOf(v) : undefined}>{f(v)}</span>;
                      const cell = "whitespace-nowrap px-2 text-right font-num tabular-nums";
                      return (
                        <TableRow key={r.sym}>
                          <TableCell className="px-3">
                            <ChartLink symbol={r.sym} trades={!!s && s.kind !== "own"} strat={s?.strat} />
                            <TextLink to={stockHref(r.sym)} className="block max-w-24 truncate text-body-sm font-normal text-muted-foreground">
                              {r.sector}
                            </TextLink>
                          </TableCell>
                          <TableCell className="[&>svg]:w-14">
                            <Spark values={r.spark} label={`${r.sym}, 3 months ${pct(r.m3)}`} />
                          </TableCell>
                          <TableCell className="min-w-36 text-body-sm">
                            {s ? (
                              <>
                                <span className="font-semibold">{s.strat}</span>
                                <span className="block text-muted-foreground">
                                  <Fired ago={s.ago} />
                                  {r.more ? `, ${r.more} more` : ""}
                                </span>
                              </>
                            ) : (
                              <span className="text-muted-foreground">No setup, matches by numbers</span>
                            )}
                          </TableCell>
                          <TableCell>
                            {s ? (
                              <PriceLine
                                price={r.close}
                                zero={s.entry}
                                move={moved(r)}
                                title={`Last session ${pct(r.chg)}`}
                                marks={[
                                  { name: "Stop", price: s.stop, tone: "text-bearish" },
                                  { name: "Entry", price: s.entry },
                                  { name: "Target 2R", price: s.target, tone: "text-bullish" },
                                ]}
                              />
                            ) : (
                              <span className="font-num tabular-nums">
                                {num(r.close)} <Pct v={r.chg} className="text-body-sm" />
                              </span>
                            )}
                          </TableCell>
                          <TableCell className={cell}>{s ? `${num(s.risk_pct, 1)}%` : num(null)}</TableCell>
                          <TableCell className={cell}>
                            {s?.past ? (
                              <>
                                <Pct v={s.past.avg} />
                                <span className="block text-body-sm text-muted-foreground">
                                  {num(s.past.win, 0)}% of {s.past.n}, PF {num(s.past.pf, 1)}
                                </span>
                              </>
                            ) : (
                              <span className="font-sans text-body-sm text-muted-foreground">{s ? (s.kind === "own" ? "not tested" : "too few") : "–"}</span>
                            )}
                          </TableCell>
                          <TableCell className={cell}>
                            <Pct v={r.rs63} d={1} />
                          </TableCell>
                          <TableCell className={cell}>{r.vol_ratio === null ? num(null) : `${num(r.vol_ratio, 1)}×`}</TableCell>
                          <TableCell className={cell}>{num(r.pe, 1)}</TableCell>
                          {COMPANY.map(([k, k2, , , f, f2]) => (
                            <TableCell key={k} className={cell}>
                              {figure(c?.[k], f, k === "sales_growth")}
                              <span className="block text-body-sm">{figure(c?.[k2], f2, k2 === "profit_growth")}</span>
                            </TableCell>
                          ))}
                          <TableCell className="whitespace-nowrap">
                            <Button size="pill" variant="outline" className="px-2.5" onClick={() => setReview(r.sym)} aria-label={`AI review of ${r.sym}`} title="AI review">
                              <Sparkles aria-hidden="true" />
                            </Button>{" "}
                            {s ? <PublishButton compact title={`${r.sym}: ${s.strat}`} text={`Buy ${num(s.entry)}, stop ${num(s.stop)}, target ${num(s.target)} (2R)${s.past ? `\nBefore on this stock: ${s.past.n} trades, ${num(s.past.win, 0)}% won, average ${pct(s.past.avg)}` : ""}`} /> : null}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </ScrollRegion>
            ) : (
              <p className="text-body-sm text-muted-foreground">{found ? "No stock meets every rule. The scan above shows which rule removed the most; ask again with a softer one." : "No stock has this setup now. Pick another strategy or switch a filter off."}</p>
            )}
            {rows.length > limit ? (
              <div className="mt-3 text-center">
                <Button size="pill" variant="secondary" onClick={() => setLimit(limit + PAGE)}>
                  Show {Math.min(PAGE, rows.length - limit)} more
                </Button>
              </div>
            ) : null}
          </Panel>
          )}
          <MissingNote symbols={d.late} />
          <p className="max-w-[80ch] text-body-sm text-muted-foreground">
            Records are after {num(d.cost_pct)}% cost a round trip, need 5 or more past trades, and use today's stock list for the past, which flatters them. Company figures come from TradingView, saved every evening.
          </p>
          <Disclaimer />
        </>
      ) : null}
      <AiReviewDialog symbol={review} onClose={() => setReview(null)} />
      <ChartPopup />
    </div>
  );
}
