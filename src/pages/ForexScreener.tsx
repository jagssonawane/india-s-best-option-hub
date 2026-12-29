import { useMemo, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { FX_TFS, FxChartDialog, type FxOpen } from "@/components/desk/FxChartDialog";
import { FxMarketPanels } from "@/components/desk/FxMarket";
import { FxSync } from "@/components/desk/FxParts";
import { LotsField } from "@/components/desk/SizeCells";
import { FavStar, FxPick, NO_FILTER, matches, useFavourites } from "@/components/desk/FxPick";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { IctSetups } from "@/components/desk/IctSetups";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, sortRows, toneOf, type Sort } from "@/components/stockScan/format";
import { Disclaimer, SortHead, Stat } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Chip } from "@/components/ui/chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { dollars, pipText, pipsAt, usdOf, useLots } from "@/lib/desk/lots";
import { useDesk, type FxRow, type FxScreen, type FxSetup, type FxTf } from "@/lib/desk/api";
import { cn } from "@/lib/utils";

type Row = FxSetup & { pair: FxRow };
type Key = "sym" | "strat" | "ago" | "n" | "win" | "avgR" | "pf" | "dd" | "cost_r";
const read = (r: Row, k: Key) => (k === "sym" ? r.pair.sym : k === "strat" ? r.strat : k === "ago" ? r.ago : k === "cost_r" ? r.cost_r : r.past[k]);
const signedR = (v: number | null) => (v === null ? num(null) : `${v > 0 ? "+" : ""}${num(v)}R`);

export default function ForexScreener() {
  useDocumentTitle("Forex screener");
  const [tf, setTf] = useState<FxTf>("60m");
  const [side, setSide] = useState<"all" | "buy" | "sell">("all");
  const [filter, setFilter] = useState(NO_FILTER);
  const favourites = useFavourites();
  const [strat, setStrat] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<Key>>({ key: "avgR", desc: true });
  const [open, setOpen] = useState<FxOpen | null>(null);
  const q = useDesk<FxScreen>("fx/screen", { tf }, { every: 300_000 });
  const d = q.data;
  const all = useMemo<Row[]>(() => (d?.rows ?? []).flatMap((pair) => pair.signals.map((s) => ({ ...s, pair }))), [d]);
  const rows = sortRows(all.filter((r) => (side === "all" || r.side === (side === "buy" ? 1 : -1)) && (!strat || r.strat === strat) && matches(r.pair, filter, favourites)), sort, read);
  const fired = [...new Set(all.map((r) => r.strat))].sort();
  const good = all.filter((r) => (r.past.avgR ?? 0) > 0).length;
  const head = { sort, onSort: setSort };
  const lots = useLots();
  /** What the signal loses at its stop or gains at its target. */
  const worth = (r: Row, price: number) => {
    const pips = pipsAt(r, price, r.pair.pip);
    const usd = usdOf(pips, r.pair.pip_usd, lots);
    return (
      <span className="block text-body-sm text-muted-foreground">
        {pipText(pips)}
        {usd === null ? "" : `, ${dollars(usd)}`}
      </span>
    );
  };
  const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Forex strategy screener"
        description="Market Lab's strategies on every registered pair, buying and selling only with the daily trend. Each signal shows its entry, stop and target, and what the same rules earned on that pair before."
        actions={<Segmented<FxTf> ariaLabel="Candle length" value={tf} onChange={setTf} options={FX_TFS} size="md" />}
      />
      <FxSync />
      <FxMarketPanels onOpen={(sym) => setOpen({ sym, tf })} />
      <LabState label="Forex screener" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d?.rows.length ? (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Pairs checked" value={num(d.rows.length, 0)} hint={`${d.strategies.length} strategies each`} />
            <Stat label="Signals" value={num(all.length, 0)} hint={`In the last ${d.rules.recent} candles`} />
            <Stat label="With a profitable record" value={num(good, 0)} hint={`On the same pair, ${d.rules.min_trades} trades or more`} />
            <Stat label="Buy, sell" value={`${all.filter((r) => r.side > 0).length}, ${all.filter((r) => r.side < 0).length}`} />
          </dl>
          <Panel
            title={`${rows.length} signal${rows.length === 1 ? "" : "s"}`}
            actions={
              <Segmented
                ariaLabel="Direction"
                value={side}
                onChange={setSide}
                options={[
                  { value: "all", label: "All" },
                  { value: "buy", label: "Buy" },
                  { value: "sell", label: "Sell" },
                ]}
                size="md"
              />
            }
          >
            <div className="mb-2 flex flex-wrap items-center gap-3">
              <FxPick value={filter} onChange={setFilter} />
              <LotsField />
            </div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {fired.map((s) => (
                <Chip key={s} selected={strat === s} meta={all.filter((r) => r.strat === s).length} onClick={() => setStrat(strat === s ? null : s)}>
                  {s}
                </Chip>
              ))}
            </div>
            {rows.length ? (
              <ScrollRegion label="Forex signals">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <SortHead id="sym" align="left" {...head}>
                        Pair
                      </SortHead>
                      <TableHead className="px-3">Side</TableHead>
                      <SortHead id="strat" align="left" {...head}>
                        Strategy
                      </SortHead>
                      <SortHead id="ago" align="left" {...head}>
                        Fired
                      </SortHead>
                      <TableHead className="px-3 text-right">Entry</TableHead>
                      <TableHead className="px-3 text-right">Stop</TableHead>
                      <TableHead className="px-3 text-right">Target {d.rules.target_r}R</TableHead>
                      <SortHead id="cost_r" title="Spread as a share of the risk" {...head}>
                        Spread
                      </SortHead>
                      <SortHead id="n" {...head}>
                        Past trades
                      </SortHead>
                      <SortHead id="win" {...head}>
                        Won
                      </SortHead>
                      <SortHead id="avgR" title="Average result in multiples of the risk, after the spread" {...head}>
                        Average
                      </SortHead>
                      <SortHead id="pf" title="Money won divided by money lost" {...head}>
                        Profit factor
                      </SortHead>
                      <SortHead id="dd" title="Deepest fall of the running total" {...head}>
                        Worst fall
                      </SortHead>
                      <TableHead className="px-3">
                        <span className="sr-only">Publish</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={`${r.pair.sym}-${r.strat}`}>
                        <TableCell className="whitespace-nowrap px-3">
                          <FavStar sym={r.pair.sym} />{" "}
                          <button type="button" onClick={() => setOpen({ sym: r.pair.sym, tf, strat: r.strat })} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                            {r.pair.sym}
                          </button>
                        </TableCell>
                        <TableCell className="px-3">
                          <Badge variant={r.side > 0 ? "bullish" : "bearish"}>{r.side > 0 ? "Buy" : "Sell"}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-3 text-body-sm">{r.strat}</TableCell>
                        <TableCell className="whitespace-nowrap px-3 text-body-sm">{r.ago === 0 ? "last candle" : `${r.ago} candle${r.ago > 1 ? "s" : ""} ago`}</TableCell>
                        <TableCell className={cell}>{r.p_in.toFixed(r.pair.digits)}</TableCell>
                        <TableCell className={cn(cell, "text-bearish")}>
                          {r.stop.toFixed(r.pair.digits)}
                          {worth(r, r.stop)}
                        </TableCell>
                        <TableCell className={cn(cell, "text-bullish")}>
                          {r.target.toFixed(r.pair.digits)}
                          {worth(r, r.target)}
                        </TableCell>
                        <TableCell className={cell}>{num(r.cost_r)}R</TableCell>
                        <TableCell className={cell}>{r.past.n}</TableCell>
                        <TableCell className={cell}>{r.past.win === null ? <span className="font-sans text-body-sm text-muted-foreground">too few</span> : `${num(r.past.win, 0)}%`}</TableCell>
                        <TableCell className={cn(cell, toneOf(r.past.avgR))}>{signedR(r.past.avgR)}</TableCell>
                        <TableCell className={cell}>{num(r.past.pf)}</TableCell>
                        <TableCell className={cell}>{r.past.dd === null ? num(null) : `${num(r.past.dd, 1)}R`}</TableCell>
                        <TableCell className="px-3">
                          <PublishButton compact title={`${r.pair.sym} ${r.side > 0 ? "buy" : "sell"}: ${r.strat}`} text={`Entry ${r.p_in.toFixed(r.pair.digits)}, stop ${r.stop.toFixed(r.pair.digits)}, target ${r.target.toFixed(r.pair.digits)}${r.past.win === null ? "" : `\nBefore on this pair: ${r.past.n} trades, ${num(r.past.win, 0)}% won, average ${signedR(r.past.avgR)}`}`} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollRegion>
            ) : (
              <p className="text-body-sm text-muted-foreground">{all.length ? (filter.only === "fav" && !favourites.length ? "No favourites yet. The star beside a pair adds it." : "No signal fits this choice.") : `No signal in the last ${d.rules.recent} candles. Try another candle length.`}</p>
            )}
          </Panel>
          <IctSetups market="fx" onOpen={(sym) => setOpen({ sym, tf: "60m" })} />
          <p className="max-w-[80ch] text-body-sm text-muted-foreground">
            1R is the distance from entry to stop. A trade ends at the stop, at {d.rules.target_r}R or after {d.rules.hold} candles, and pays the spread; swap and slippage are not counted. With {d.strategies.length} strategies on {d.rows.length} pairs some records look good by luck alone.
          </p>
        </>
      ) : d ? (
        <Panel title="No candles yet">
          <p className="text-body-sm">
            {d.strategies.length} strategies are ready for {d.pairs.length} pairs. Signals appear after the first sync with MetaTrader.
          </p>
        </Panel>
      ) : null}
      <SentAlerts />
      <Disclaimer />
      <FxChartDialog open={open} strategies={d?.strategies ?? []} onClose={() => setOpen(null)} />
    </div>
  );
}
