import { useCallback, useMemo, useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { FxChartDialog, type FxOpen } from "@/components/desk/FxChartDialog";
import { FxSync } from "@/components/desk/FxParts";
import { PANEL, num, pct, sortRows, toneOf, type Sort } from "@/components/stockScan/format";
import { Disclaimer, SortHead } from "@/components/stockScan/parts";
import { SmartStage } from "@/components/swing/SmartStage";
import { LabState, LabTag } from "@/components/swing/parts";
import type { StageView } from "@/components/swing/stage";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useDesk, type FxStage, type StrategyBook } from "@/lib/desk/api";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { cn } from "@/lib/utils";
import { forexSession } from "../../server/engine/shared/forexHours.mjs";

type Row = FxStage["stocks"][number];
type Key = "sym" | "pct" | "from_open" | "disp" | "rel" | "net" | "spread_pips" | "rsi" | "vol" | "pos20";
const value = (r: Row, k: Key) => (k === "rel" || k === "net" ? (r.flow?.[k] ?? null) : k === "spread_pips" || k === "rsi" || k === "vol" || k === "pos20" ? r.more[k] : r[k]);
const ticks = (v: number) => `${v >= 1000 ? `${num(v / 1000, v < 10_000 ? 1 : 0)}k` : num(v, 0)} ticks`;

export default function ForexSmartMoney() {
  useDocumentTitle("Forex smart money");
  const q = useDesk<FxStage>("fx/stage", undefined, { every: () => (forexSession(Date.now()) === "open" ? 60_000 : false) });
  const book = useDesk<StrategyBook>("strategies");
  const d = q.data;
  const [open, setOpen] = useState<FxOpen | null>(null);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort<Key>>({ key: "disp", desc: true });
  const openPair = useCallback((sym: string) => setOpen({ sym, tf: "15m" }), []);
  const [begin, minute] = [d?.begin ?? 0, d?.minute ?? 1];
  const view = useMemo<StageView>(
    () => ({
      cards: ["EURUSD", "USDJPY", "XAUUSD"],
      lines: [],
      noun: "currency pairs",
      minute: () => minute,
      clock: (m) => formatTimeIST(new Date((begin + m * 60) * 1000)).slice(0, 5),
      every: 180,
      first: 150,
      beads: 1,
      least: 0.1,
      amount: ticks,
      trading: (now) => forexSession(now.getTime()) === "open",
    }),
    [begin, minute],
  );
  const names = book.data?.strategies.filter((x) => x.market === "fx").map((x) => x.name) ?? [];
  const word = filter.trim().toUpperCase().replace("/", "");
  const rows = sortRows((d?.stocks ?? []).filter((r) => r.sym.includes(word)), sort, value);
  const head = { sort, onSort: setSort };
  const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Forex smart money"
        description="Every pair since the forex day began at 17:00 New York: how far each has moved, how busy it is, which broke structure, and where its order blocks and liquidity are. Displacement is the move since the start divided by a normal day's range."
        source={<LabTag meta={d?.meta} loading={q.isPending} />}
      />
      <FxSync />
      <LabState label="Forex smart money" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d && !d.stocks.length ? <p className="text-body-sm text-muted-foreground">No candles yet. Copy them from MetaTrader 5 first.</p> : null}
      {d?.stocks.length ? (
        <>
          <div className="ml screen">
            <SmartStage d={d} open={openPair} paused={!!open} view={view} />
            <div className="note">
              The day that began {formatDateIST(new Date(d.begin * 1000))} at {view.clock(0)} IST, up to {view.clock(d.minute)}, on 15-minute candles
              {forexSession(Date.now()) === "open" ? "" : ". Forex is closed now, so this is the last session"}. Volume is the number of price changes at your broker: forex has no central exchange, so real traded amounts are not known. A thicker
              thread means more of them, more lights mean busier than usual at this hour; green is a rising candle, red a falling one.
              {d.late.length ? ` Without candles for this day: ${d.late.join(", ")}.` : ""}
            </div>
          </div>
          <section className={cn(PANEL, "min-w-0")}>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              <h2 className="text-headline">
                All pairs <span className="text-muted-foreground">{rows.length}</span>
              </h2>
              <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by pair or currency" aria-label="Filter by pair or currency" className="w-full sm:w-60" />
            </div>
            <ScrollRegion label="All pairs" className="max-h-[560px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead id="sym" align="left" {...head}>
                      Pair
                    </SortHead>
                    <TableHead className="px-3 text-right">Price</TableHead>
                    <SortHead id="pct" title="Against the previous day's close" {...head}>
                      Day
                    </SortHead>
                    <SortHead id="from_open" {...head}>
                      From start
                    </SortHead>
                    <SortHead id="disp" title="Move since the start ÷ a normal day's range" {...head}>
                      Displacement
                    </SortHead>
                    <SortHead id="rel" title="Price changes so far ÷ those at the same hour on the last 20 days" {...head}>
                      Volume × normal
                    </SortHead>
                    <SortHead id="net" title="Price changes in rising candles minus those in falling ones" {...head}>
                      Net flow
                    </SortHead>
                    <SortHead id="spread_pips" title="In pips" {...head}>
                      Spread
                    </SortHead>
                    <SortHead id="rsi" title="RSI 14 on daily candles; above 70 is stretched up, under 30 down" {...head}>
                      RSI
                    </SortHead>
                    <SortHead id="vol" title="Yearly volatility from the last 20 days" {...head}>
                      Volatility
                    </SortHead>
                    <SortHead id="pos20" title="Where the price is between the 20-day low (0) and high (100)" {...head}>
                      20-day range
                    </SortHead>
                    <TableHead className="px-3">Structure</TableHead>
                    <TableHead className="px-3">Order block</TableHead>
                    <TableHead className="px-3">Liquidity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.sym}>
                      <TableCell className="px-3">
                        <button type="button" onClick={() => openPair(r.sym)} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                          {r.sym}
                        </button>
                      </TableCell>
                      <TableCell className={cell}>{r.ltp.toFixed(r.digits)}</TableCell>
                      <TableCell className={cn(cell, toneOf(r.pct))}>{pct(r.pct)}</TableCell>
                      <TableCell className={cn(cell, toneOf(r.from_open))}>{pct(r.from_open)}</TableCell>
                      <TableCell className={cn(cell, toneOf(r.disp))}>{num(r.disp)}</TableCell>
                      <TableCell className={cell}>{r.flow && r.flow.rel !== null ? `${num(r.flow.rel, 1)}×` : num(null)}</TableCell>
                      <TableCell className={cn(cell, toneOf(r.flow?.net))}>{r.flow ? `${r.flow.net < 0 ? "-" : "+"}${ticks(Math.abs(r.flow.net))}` : num(null)}</TableCell>
                      <TableCell className={cell}>{num(r.more.spread_pips, 1)}</TableCell>
                      <TableCell className={cell}>{num(r.more.rsi, 0)}</TableCell>
                      <TableCell className={cell}>{r.more.vol === null ? num(null) : `${num(r.more.vol, 1)}%`}</TableCell>
                      <TableCell className={cell}>{num(r.more.pos20, 0)}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 text-body-sm">
                        {r.read?.struct ? (
                          <>
                            <span className={r.read.struct.dir === "bull" ? "text-bullish" : "text-bearish"}>
                              {r.read.struct.type} {r.read.struct.dir === "bull" ? "↑" : "↓"}
                            </span>{" "}
                            {r.read.struct.time}
                          </>
                        ) : (
                          "–"
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3 text-body-sm">{r.read?.ob ? `${Math.abs(r.read.ob.dist_pct)}% ${r.read.ob.dist_pct < 0 ? "below" : "above"}` : "–"}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 text-body-sm">{r.liq?.length ? `${r.liq.join(" + ")} swept` : "–"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollRegion>
          </section>
        </>
      ) : null}
      <FxChartDialog open={open} strategies={names} onClose={() => setOpen(null)} />
      <Disclaimer />
    </div>
  );
}
