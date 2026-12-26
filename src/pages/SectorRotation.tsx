import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { heat, scaleOf } from "@/components/desk/heat";
import { SourceBadge } from "@/components/option-chain/SourceBadge";
import { RotationGraph } from "@/components/rotation/RotationGraph";
import { RowActions } from "@/components/screener/RowActions";
import { PANEL, num, pct, sortRows, toCsv, toneOf, type Sort } from "@/components/stockScan/format";
import { Disclaimer, LoadError, LoadProgress, MissingNote, SortHead } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/section-toggle";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { downloadText } from "@/lib/download";
import { formatDateIST } from "@/lib/options";
import {
  QUADRANT_TOKEN,
  RETURN_LABELS,
  rotation,
  type LeaderRow,
  type Period,
  type SectorRow,
} from "@/lib/rotation/calc";
import { STATIC_FNO_STOCKS, sectorOf } from "@/lib/screener/universe";
import { adjustGaps, finishedBars } from "@/lib/stockScan/candles";
import { useDailySeries } from "@/lib/stockScan/useSeries";
import { cn } from "@/lib/utils";

const SYMBOLS = ["NIFTY", ...STATIC_FNO_STOCKS];
type SectorKey = "rank" | "sector" | "ratio" | "momentum" | "breadth" | "r0" | "r1" | "r2" | "r3" | "r4";
type LeaderKey = "score" | "symbol" | "r0" | "r1" | "r2" | "vsSector" | "vsNifty" | "relVolume";

type View = "own" | "nifty";
const PERIODS = [0, 1, 2, 3, 4] as const;

const sectorValue = (view: View) => (r: SectorRow, k: SectorKey) =>
  k === "breadth"
    ? r.breadth[1]
    : k[0] === "r" && k.length === 2
      ? (view === "own" ? r.returns : r.relative)[Number(k[1])]
      : (r[k as "rank" | "sector" | "ratio" | "momentum"] ?? null);
const leaderValue = (r: LeaderRow, k: LeaderKey) =>
  k[0] === "r" && k.length === 2 ? r.returns[Number(k[1])] : (r[k as "score" | "symbol"] ?? null);

export default function SectorRotation() {
  useDocumentTitle("Sector rotation");
  const daily = useDailySeries(SYMBOLS);
  const [period, setPeriod] = useState<Period>("daily");
  const [view, setView] = useState<View>("own");
  const [selected, setSelected] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<SectorKey>>({ key: "rank", desc: false });
  const [leaderSort, setLeaderSort] = useState<Sort<LeaderKey>>({ key: "score", desc: true });

  const prices = useMemo(() => (daily.data ? adjustGaps(daily.data.series) : null), [daily.data]);
  const data = useMemo(() => {
    if (!prices) return null;
    const finished = new Map([...prices.series].map(([s, bars]) => [s, finishedBars(bars)]));
    const nifty = finished.get("NIFTY") ?? [];
    finished.delete("NIFTY");
    return rotation(finished, nifty, sectorOf, period);
  }, [prices, period]);

  const leaders = data
    ? sortRows(
        selected ? data.leaders.filter((l) => l.sector === selected) : data.leaders.filter((l) => l.rank === 1),
        leaderSort,
        leaderValue,
      )
    : [];
  // Colours compare the sectors within one column.
  const scales = PERIODS.map((i) => scaleOf(data?.sectors.map((s) => (view === "own" ? s.returns : s.relative)[i]) ?? []));
  const toggle = (s: string) => setSelected((c) => (c === s ? null : s));
  const sample = daily.data?.source === "sample";

  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Sector rotation"
        description="Which F&O sectors are gaining or losing strength against NIFTY, and the stocks leading each one. Sectors are equal-weight baskets of their F&O stocks, not NSE's sector indices."
        source={<SourceBadge source={daily.data?.source ?? "none"} asOf={daily.data?.asOf} loading={daily.isPending} />}
        actions={
          <Segmented<Period>
            ariaLabel="Candles"
            value={period}
            onChange={setPeriod}
            options={[
              { value: "daily", label: "Daily", title: "RS-Ratio over 30 days, momentum over 10" },
              { value: "weekly", label: "Weekly", title: "RS-Ratio over 10 completed weeks, momentum over 4" },
            ]}
            size="md"
          />
        }
      />
      {daily.isPending ? <LoadProgress {...daily.progress} label="Loading two years of daily candles" /> : null}
      {daily.isError ? <LoadError error={daily.error} onRetry={() => void daily.refetch()} /> : null}
      {daily.data && !data ? (
        <p role="alert" className="rounded-md bg-wash-warning/60 px-3 py-2 text-body-sm text-warning">
          NIFTY has too few daily candles to compare the sectors with. Try again in a few minutes.
        </p>
      ) : null}

      {data ? (
        <>
          <section className={cn(PANEL, "p-4")} aria-labelledby="rot-graph">
            <h2 id="rot-graph" className="mb-2 font-display text-headline">
              Rotation up to {formatDateIST(data.day)}
            </h2>
            <RotationGraph key={period} sectors={data.sectors} selected={selected} onSelect={toggle} unit={period === "daily" ? "days" : "weeks"} />
          </section>

          <section className={PANEL} aria-labelledby="rot-table">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <h2 id="rot-table" className="font-display text-headline">
                Sectors
              </h2>
              <Tabs value={view} onValueChange={(v) => setView(v as View)}>
                <TabsList aria-label="Returns shown">
                  <TabsTrigger value="own">Own performance</TabsTrigger>
                  <TabsTrigger value="nifty">Against NIFTY</TabsTrigger>
                </TabsList>
              </Tabs>
              <Button
                size="pill"
                variant="secondary"
                onClick={() =>
                  downloadText(
                    `sector_rotation_${period}_${data.day}${sample ? "_SAMPLE" : ""}.csv`,
                    toCsv(
                      [
                        "rank",
                        "sector",
                        "quadrant",
                        "score",
                        "rs_ratio",
                        "rs_momentum",
                        ...RETURN_LABELS.map((l) => `return_${l}`),
                        ...RETURN_LABELS.map((l) => `vs_nifty_${l}`),
                        "above_short",
                        "above_medium",
                        "above_long",
                      ],
                      data.sectors.map((s) => [
                        s.rank,
                        s.sector,
                        s.quadrant,
                        s.score?.toFixed(1),
                        s.ratio.toFixed(2),
                        s.momentum.toFixed(2),
                        ...s.returns.map((v) => v?.toFixed(2)),
                        ...s.relative.map((v) => v?.toFixed(2)),
                        ...s.breadth.map((v) => v?.toFixed(0)),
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
                  <SortHead<SectorKey> id="rank" sort={sort} onSort={setSort} align="left">
                    Rank
                  </SortHead>
                  <SortHead<SectorKey> id="sector" sort={sort} onSort={setSort} align="left">
                    Sector
                  </SortHead>
                  <TableHead className="px-3">Quadrant</TableHead>
                  <TableHead
                    className="px-3 text-right"
                    title="0–100 against the other sectors: strength 30%, momentum 25%, breadth 20%, performance 15%, volume 10%"
                  >
                    Sector score
                  </TableHead>
                  <SortHead<SectorKey> id="ratio" sort={sort} onSort={setSort}>
                    RS-Ratio
                  </SortHead>
                  <SortHead<SectorKey> id="momentum" sort={sort} onSort={setSort}>
                    RS-Mom
                  </SortHead>
                  {RETURN_LABELS.map((l, i) => (
                    <SortHead<SectorKey>
                      key={l}
                      id={`r${i}` as SectorKey}
                      sort={sort}
                      onSort={setSort}
                      title={view === "own" ? `The sector's own ${l} return` : `${l} return minus NIFTY's, percentage points`}
                    >
                      {view === "own" ? l : `vs NIFTY ${l}`}
                    </SortHead>
                  ))}
                  <SortHead<SectorKey>
                    id="breadth"
                    sort={sort}
                    onSort={setSort}
                    title={`Stocks above their ${period === "daily" ? "50-day" : "10-week"} average`}
                  >
                    Breadth
                  </SortHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortRows(data.sectors, sort, sectorValue(view)).map((s) => (
                  <TableRow key={s.sector} data-state={selected === s.sector ? "selected" : undefined}>
                    <TableCell className="px-3 py-2">{num(s.rank, 0)}</TableCell>
                    <TableCell className="px-3 py-2">
                      <button
                        type="button"
                        aria-pressed={selected === s.sector}
                        onClick={() => toggle(s.sector)}
                        className="whitespace-nowrap rounded-chip font-sans font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                      >
                        {s.sector}
                      </button>
                      <span className="block font-sans text-body-sm text-muted-foreground">
                        {s.members} stocks{s.partial ? " · partial data" : ""}
                      </span>
                    </TableCell>
                    <TableCell className="px-3 py-2">
                      <Badge variant={QUADRANT_TOKEN[s.quadrant]}>{s.quadrant}</Badge>
                    </TableCell>
                    <TableCell className="px-3 py-2 text-right font-semibold">{num(s.score, 0)}</TableCell>
                    <TableCell className="px-3 py-2 text-right">{num(s.ratio)}</TableCell>
                    <TableCell className="px-3 py-2 text-right">{num(s.momentum)}</TableCell>
                    {(view === "own" ? s.returns : s.relative).map((v, i) => (
                      <TableCell key={RETURN_LABELS[i]} className="px-3 py-2 text-right" style={heat(v, scales[i])}>
                        {pct(v, 1)}
                      </TableCell>
                    ))}
                    <TableCell className="px-3 py-2 text-right">{pct(s.breadth[1], 0).replace("+", "")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>

          <section className={PANEL} aria-labelledby="rot-leaders">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
              <h2 id="rot-leaders" className="font-display text-headline">
                {selected ? `${selected} stocks` : "Top stock in each sector"}
              </h2>
              {selected ? (
                <Button size="pill" variant="secondary" onClick={() => setSelected(null)}>
                  All sectors
                </Button>
              ) : (
                <p className="text-body-sm text-muted-foreground">Select a sector to rank all its stocks</p>
              )}
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <SortHead<LeaderKey> id="symbol" sort={leaderSort} onSort={setLeaderSort} align="left">
                    Symbol
                  </SortHead>
                  <SortHead<LeaderKey>
                    id="score"
                    sort={leaderSort}
                    onSort={setLeaderSort}
                    title="Price strength only, 0–100 against the other stocks of the same sector: against the sector 30%, NIFTY 20%, trend 20%, volume 15%, momentum 15%. Not the company score of the research note."
                  >
                    Strength in sector
                  </SortHead>
                  <TableHead className="px-3 text-right">Price</TableHead>
                  {(["r0", "r1", "r2"] as const).map((k, i) => (
                    <SortHead<LeaderKey> key={k} id={k} sort={leaderSort} onSort={setLeaderSort}>
                      {RETURN_LABELS[i]}
                    </SortHead>
                  ))}
                  <SortHead<LeaderKey>
                    id="vsSector"
                    sort={leaderSort}
                    onSort={setLeaderSort}
                    title="1M (40%) and 3M (60%) return minus the sector's"
                  >
                    vs sector
                  </SortHead>
                  <SortHead<LeaderKey>
                    id="vsNifty"
                    sort={leaderSort}
                    onSort={setLeaderSort}
                    title="1M (40%) and 3M (60%) return minus NIFTY's"
                  >
                    vs NIFTY
                  </SortHead>
                  <SortHead<LeaderKey> id="relVolume" sort={leaderSort} onSort={setLeaderSort}>
                    Rel vol
                  </SortHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leaders.map((l) => (
                  <TableRow key={l.symbol}>
                    <TableCell className="px-3 py-2">
                      <span className="flex items-center gap-1.5">
                        <RowActions symbol={l.symbol} />
                        <span className="font-semibold">{l.symbol}</span>
                      </span>
                      <span className="block pl-7 font-sans text-body-sm text-muted-foreground">{l.sector}</span>
                    </TableCell>
                    <TableCell className="px-3 py-2 text-right font-semibold">{num(l.score, 0)}</TableCell>
                    <TableCell className="px-3 py-2 text-right">{num(l.price)}</TableCell>
                    {[l.returns[0], l.returns[1], l.returns[2], l.vsSector, l.vsNifty].map((v, i) => (
                      <TableCell
                        key={["1w", "1m", "3m", "s", "n"][i]}
                        className={cn("px-3 py-2 text-right", toneOf(v))}
                      >
                        {pct(v, 1)}
                      </TableCell>
                    ))}
                    <TableCell className="px-3 py-2 text-right">
                      {l.relVolume === null ? num(null) : `${num(l.relVolume, 1)}×`}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </section>
          <MissingNote symbols={daily.data?.failed ?? []} adjusted={prices?.adjusted} />
          <Disclosure
            section="rotation-method"
            summary="How this is worked out"
            bodyClassName={cn(PANEL, "space-y-1.5 p-4 text-body-sm text-muted-foreground")}
          >
            <p>
              A sector is the average daily return of its F&amp;O stocks, each with the same weight. RS is the sector
              divided by NIFTY; RS-Ratio compares RS with its own average, and RS-Momentum compares RS-Ratio with its
              average. Above 100 is stronger than usual.
            </p>
            <p>
              The strength of a stock compares its price with the other stocks of its sector. The company score in the
              research note is mostly about sales, profit, debt and valuation. The two answer different questions, so
              the same stock can have a high one and a low other.
            </p>
            <p>
              These are open formulas that approximate the original RRG measures, so values differ from paid tools. A
              score needs all its inputs; without them it stays blank. Only finished{" "}
              {period === "daily" ? "days" : "weeks"} count.
            </p>
          </Disclosure>
        </>
      ) : null}
      <Disclaimer />
    </div>
  );
}
