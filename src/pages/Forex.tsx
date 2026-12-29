import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { FxChartDialog, type FxOpen } from "@/components/desk/FxChartDialog";
import { FxSync } from "@/components/desk/FxParts";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { FavStar, FxPick, NO_FILTER, matches, useFavourites } from "@/components/desk/FxPick";
import { num, pct, sortRows, toneOf, type Sort } from "@/components/stockScan/format";
import { Disclaimer, SortHead } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel, Pct } from "@/components/swing/parts";
import { Spark } from "@/components/swing/Spark";
import { Chip } from "@/components/ui/chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useDesk, type FxRow, type FxScreen } from "@/lib/desk/api";
import { cn } from "@/lib/utils";

type Span = "d1" | "w1" | "m1";
type Key = "sym" | Span | "trend" | "adx" | "range_pct" | "spread_pct";
const SPANS = [
  { value: "d1", label: "Day" },
  { value: "w1", label: "Week" },
  { value: "m1", label: "Month" },
] as const;
const GROUPS = ["Major", "Cross", "Exotic", "Metal"];

/** Each currency's average move against the others: bars left and right of one zero line. */
function Strength({ values }: { values: Record<string, number> }) {
  const rows = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const most = Math.max(0.01, ...rows.map(([, v]) => Math.abs(v)));
  return (
    <ul className="space-y-1.5">
      {rows.map(([k, v]) => (
        <li key={k} className="grid grid-cols-[3rem_minmax(0,1fr)_4rem] items-center gap-2 text-body-sm">
          <b>{k}</b>
          <span className="relative h-4 border-l border-separator" style={{ marginLeft: "50%" }} aria-hidden="true">
            <span className={cn("absolute inset-y-0", v >= 0 ? "left-0 bg-bullish" : "right-full bg-bearish")} style={{ width: `${(Math.abs(v) / most) * 100}%` }} />
          </span>
          <span className={cn("text-right font-num tabular-nums", toneOf(v))}>{pct(v)}</span>
        </li>
      ))}
    </ul>
  );
}

export default function Forex() {
  useDocumentTitle("Forex pairs");
  const q = useDesk<FxScreen>("fx/screen", { tf: "60m" }, { every: 300_000 });
  const d = q.data;
  const [span, setSpan] = useState<Span>("d1");
  const [filter, setFilter] = useState(NO_FILTER);
  const favourites = useFavourites();
  const [group, setGroup] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<Key>>({ key: "d1", desc: true });
  const [open, setOpen] = useState<FxOpen | null>(null);
  const rows = sortRows<FxRow, Key>((d?.rows ?? []).filter((r) => (!group || r.group === group) && matches(r, filter, favourites)), sort, (r, k) => r[k]);
  const head = { sort, onSort: setSort };
  const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";
  return (
    <div className="space-y-3 pb-4">
      <PageHeader variant="compact" title="Forex pairs" description="Which currencies are strong and which are weak, and every registered pair with its trend, range and trading cost. Prices are copied from your MetaTrader 5." />
      <FxSync />
      <LabState label="Forex pairs" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d?.rows.length ? (
        <>
          <Panel title="Currency strength" actions={<Segmented<Span> ariaLabel="Period" value={span} onChange={setSpan} options={SPANS} size="md" />}>
            <Strength values={d.strength[span]} />
            <p className="mt-2 max-w-[80ch] text-body-sm text-muted-foreground">Average move against the seven other main currencies. The clearest trends are pairs of one from the top and one from the bottom.</p>
          </Panel>
          <Panel
            title={`${rows.length} pairs`}
            actions={
              <div className="flex flex-wrap gap-1.5">
                {GROUPS.map((g) => (
                  <Chip key={g} selected={group === g} meta={d.rows.filter((r) => r.group === g).length} onClick={() => setGroup(group === g ? null : g)}>
                    {g}
                  </Chip>
                ))}
              </div>
            }
          >
            <div className="mb-2">
              <FxPick value={filter} onChange={setFilter} />
            </div>
            {rows.length ? null : <p className="py-2 text-body-sm text-muted-foreground">{filter.only === "fav" && !favourites.length ? "No favourites yet. The star beside a pair adds it." : "No pair fits this search."}</p>}
            <ScrollRegion label="Forex pairs">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead id="sym" align="left" {...head}>
                      Pair
                    </SortHead>
                    <TableHead className="px-3 text-right">Price</TableHead>
                    <TableHead className="px-3">60 days</TableHead>
                    {SPANS.map((s) => (
                      <SortHead key={s.value} id={s.value} {...head}>
                        {s.label}
                      </SortHead>
                    ))}
                    <SortHead id="trend" align="left" title="Daily: price, 20- and 50-day averages in order" {...head}>
                      Daily trend
                    </SortHead>
                    <SortHead id="adx" title="Trend strength on 1-hour candles; 25 or more is strong" {...head}>
                      ADX
                    </SortHead>
                    <SortHead id="range_pct" title="A normal day's range" {...head}>
                      Day's range
                    </SortHead>
                    <SortHead id="spread_pct" title="Cost of one round trip" {...head}>
                      Spread
                    </SortHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.sym}>
                      <TableCell className="whitespace-nowrap px-3">
                        <FavStar sym={r.sym} />{" "}
                        <button type="button" onClick={() => setOpen({ sym: r.sym, tf: "60m" })} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                          {r.sym}
                        </button>
                      </TableCell>
                      <TableCell className={cell}>{r.price.toFixed(r.digits)}</TableCell>
                      <TableCell className="px-3">
                        <Spark values={r.spark} label={`${r.sym}, month ${pct(r.m1)}`} />
                      </TableCell>
                      {SPANS.map((s) => (
                        <TableCell key={s.value} className={cell}>
                          <Pct v={r[s.value]} />
                        </TableCell>
                      ))}
                      <TableCell className={cn("px-3 text-body-sm", toneOf(r.trend))}>{r.trend > 0 ? "Up" : r.trend < 0 ? "Down" : "None"}</TableCell>
                      <TableCell className={cell}>{num(r.adx, 1)}</TableCell>
                      <TableCell className={cell}>{r.range_pct === null ? num(null) : `${num(r.range_pct)}%`}</TableCell>
                      <TableCell className={cell}>{num(r.spread_pct, 3)}%</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollRegion>
          </Panel>
          {d.absent.length ? <p className="text-body-sm text-muted-foreground">Registered but not offered by this broker: {d.absent.join(", ")}.</p> : null}
        </>
      ) : d ? (
        <Panel title={`${d.pairs.length} registered pairs`} note="They fill in after the first sync">
          {GROUPS.map((g) => (
            <p key={g} className="mt-1 text-body-sm">
              <b>{g}</b>: {d.pairs.filter((p) => p.group === g).map((p) => p.sym).join(", ")}
            </p>
          ))}
        </Panel>
      ) : null}
      <SentAlerts />
      <Disclaimer />
      <FxChartDialog open={open} strategies={d?.strategies ?? []} onClose={() => setOpen(null)} />
    </div>
  );
}
