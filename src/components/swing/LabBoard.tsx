/** The Swing lab's leaderboard: the strategies that kept an edge, and those dropped. */
import { useState } from "react";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num, sortRows, type Sort } from "@/components/stockScan/format";
import { SortHead } from "@/components/stockScan/parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SwingLab } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import { ChartLink, ROW_LINK } from "./ChartPopup";
import { LabSearch, Meter, Panel, Pct } from "./parts";

type Key = "name" | "n" | "win" | "days" | "net" | "excess" | "OOS_exc";

export function LabBoard({ d }: { d: SwingLab }) {
  const [sort, setSort] = useState<Sort<Key>>({ key: "excess", desc: true });
  const [stock, setStock] = useState("RELIANCE");
  const rows = sortRows(
    Object.entries(d.strategies).map(([name, s]) => ({ name, ...s })),
    sort,
    (r, k) => r[k],
  );
  const years = [...new Set(rows.flatMap((r) => Object.keys(r.years)))].sort();
  const head = { sort, onSort: setSort };
  const most = Math.max(0.3, ...rows.flatMap((r) => [Math.abs(r.excess), Math.abs(r.OOS_exc)]));
  return (
    <Panel
      title="Swing leaderboard"
      actions={
        <div className="flex flex-wrap items-center gap-2 text-body-sm">
          <span>
            Trades open on <b>{stock}</b>
          </span>
          <LabSearch onStock={setStock} />
        </div>
      }
    >
      <p className="mb-3 max-w-[100ch] text-body-sm text-muted-foreground">
        {rows.length} of {d.list.length} strategies beat simply owning every stock, in the years they were chosen on and afterwards. Click a row to see its trades on a chart.
      </p>
      <ScrollRegion label="Swing strategies">
        <Table className="[&_:is(td,th)]:px-1.5 [&_th]:whitespace-normal">
          <TableHeader>
            <TableRow>
              <SortHead id="name" align="left" {...head}>
                Strategy
              </SortHead>
              <TableHead className="px-3">Exit</TableHead>
              <SortHead id="n" {...head}>
                Trades
              </SortHead>
              <SortHead id="win" {...head}>
                Won
              </SortHead>
              <SortHead id="days" {...head}>
                Held
              </SortHead>
              <SortHead id="net" title="Average result of a trade after costs" {...head}>
                Net a trade
              </SortHead>
              <SortHead id="excess" title="The trade's return minus all stocks' over the same days" {...head}>
                Edge
              </SortHead>
              <SortHead id="OOS_exc" title="The edge in trades from July 2024 on, which the rules were not chosen on" {...head}>
                Edge, unseen years
              </SortHead>
              {years.map((y) => (
                <TableHead key={y} className="px-1 text-center">
                  {y}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.name} className="relative cursor-pointer">
                <TableCell className="px-3">
                  {r.name === d.candidate.strat ? <span aria-hidden="true">★ </span> : null}
                  <ChartLink symbol={stock} trades strat={r.name} className={ROW_LINK}>
                    {r.name}
                  </ChartLink>
                  {r.name === d.candidate.strat ? <span className="block text-body-sm text-muted-foreground">the swing system</span> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap px-3 text-body-sm">{r.exit_name}</TableCell>
                <TableCell className="px-3 text-right font-num tabular-nums">{num(r.n, 0)}</TableCell>
                <TableCell className="px-3 text-right font-num tabular-nums">{num(r.win, 1)}%</TableCell>
                <TableCell className="whitespace-nowrap px-3 text-right font-num tabular-nums">{num(r.days, 1)}d</TableCell>
                <TableCell className="px-3 text-right">
                  <Pct v={r.net} />
                </TableCell>
                {(["excess", "OOS_exc"] as const).map((k) => (
                  <TableCell key={k} className="px-3 text-right">
                    <Pct v={r[k]} />
                    {/* One width in both columns, so that their bars compare. */}
                    <div className="ml-auto w-14">
                      <Meter value={(Math.abs(r[k]) / most) * 100} label={`${r[k]}% edge`} tone={r[k] >= 0 ? "bg-bullish" : "bg-bearish"} />
                    </div>
                  </TableCell>
                ))}
                {years.map((y) => (
                  <TableCell key={y} className="px-1 text-center">
                    <span className={cn("block rounded-md px-1 py-0.5 text-label", r.years[y] === undefined ? "" : r.years[y] >= 0 ? "bg-wash-profit" : "bg-wash-loss")}>
                      <Pct v={r.years[y]} />
                    </span>
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollRegion>
      <p className="mt-2 max-w-[80ch] text-body-sm text-muted-foreground">
        ★ is the swing system. Edge is a trade's return minus that of all stocks, equally weighted, over the same days: it takes out the bull market. The year columns are the average net result of a trade.
      </p>
      <h3 className="mt-5 text-headline">Dropped</h3>
      <p className="mb-2 text-body-sm text-muted-foreground">They had no edge over the average stock, or lost it in the unseen years.</p>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm">
        {d.removed.map((s) => (
          <li key={s}>
            <ChartLink symbol={stock} trades strat={s} className="font-normal">
              {s}
            </ChartLink>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
