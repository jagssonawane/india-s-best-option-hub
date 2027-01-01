/** Stocks close to a trend breakout on daily, weekly or monthly candles, and the monthly momentum list. */
import { useState } from "react";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { Segmented } from "@/components/strategy/Segmented";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateIST } from "@/lib/options";
import type { BreakTf, NearBreak, Signs } from "@/lib/swing/api";
import { ChartLink, ROW_LINK } from "./ChartPopup";
import { Figures } from "./Figures";
import { Meter, Panel, Pct } from "./parts";

/** Test of 2007 to 2026: share that broke out in time, the same for other stocks, and the gain over the market afterwards. */
const TFS: { value: BreakTf; label: string; unit: string; high: string; broke: number; others: number; within: string; gain: number; after: string; caution: string }[] = [
  { value: "1d", label: "1 day", unit: "day", high: "50-day high", broke: 49, others: 11, within: "5 days", gain: 0.4, after: "20 days", caution: "about the cost of a trade" },
  { value: "1w", label: "1 week", unit: "week", high: "52-week high", broke: 55, others: 16, within: "5 weeks", gain: 1.2, after: "8 weeks", caution: "on average" },
  { value: "1M", label: "1 month", unit: "month", high: "24-month high", broke: 59, others: 29, within: "5 months", gain: 1.9, after: "6 months", caution: "on average, but more than half gained less than the market" },
];
const STATE = { above: ["Above, not closed", "warning"], near: ["About to", "info"], broke: ["Broke out", "bullish"] } as const;

const when = (r: NearBreak, unit: string) => (r.state !== "broke" ? "" : r.ago ? `${r.ago} ${unit}${r.ago === 1 ? "" : "s"} ago` : `this ${unit}`);

export function Breakouts({ d }: { d: Signs }) {
  const [tf, setTf] = useState<BreakTf>("1w");
  const t = TFS.find((x) => x.value === tf)!;
  const rows = d.tf[tf];
  return (
    <Panel title={`Near the ${t.high}`} note={`${rows.length} of ${d.checked} stocks, close of ${formatDateIST(d.day)}`}>
      <Segmented size="md" ariaLabel="Candle length" value={tf} options={TFS} onChange={setTf} />
      <p className="my-3 max-w-[100ch] text-body-sm text-muted-foreground">
        Rising {t.unit}s, at most one normal {t.unit}&apos;s range under a high that has stood for 5 {t.unit}s or more. Checked after every close. Click a stock for its chart.
      </p>
      <Figures
        className="mb-4"
        items={[
          { label: `Broke out within ${t.within}`, value: `${t.broke}%`, hint: `of such stocks, 2007 to 2026. Others: ${t.others}%` },
          { label: `Next ${t.after}, against the market`, value: <Pct v={t.gain} d={1} />, hint: t.caution },
        ]}
      />
      {rows.length ? (
        <ScrollRegion label="Stocks near a breakout" className="max-h-[70vh]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stock</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Close</TableHead>
                <TableHead className="text-right">Resistance</TableHead>
                <TableHead className="text-right">Distance</TableHead>
                <TableHead className="text-right">High stood for</TableHead>
                <TableHead className="text-right">Volume</TableHead>
                <TableHead>Last pattern</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.sym} className="relative">
                  <TableCell>
                    <ChartLink symbol={r.sym} className={ROW_LINK} />
                    <span className="block text-body-sm text-muted-foreground">{r.sector}</span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={STATE[r.state][1]}>{STATE[r.state][0]}</Badge> <span className="text-body-sm text-muted-foreground">{when(r, t.unit)}</span>
                  </TableCell>
                  <TableCell className="text-right font-num tabular-nums">{num(r.close)}</TableCell>
                  <TableCell className="text-right font-num tabular-nums">{num(r.top)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-num tabular-nums">{r.dist_pct >= 0 ? `${num(r.dist_pct, 1)}% to go` : `${num(-r.dist_pct, 1)}% above`}</TableCell>
                  <TableCell className="whitespace-nowrap text-right font-num tabular-nums">
                    {r.age} {t.unit}s
                  </TableCell>
                  <TableCell className="text-right font-num tabular-nums">{r.vol === null ? num(null) : `${num(r.vol, 1)}×`}</TableCell>
                  <TableCell className="text-body-sm">{r.pattern ? <span className={r.pattern.side > 0 ? "text-bullish" : "text-bearish"}>{r.pattern.name}</span> : num(null)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
      ) : (
        <p className="text-body-sm text-muted-foreground">No stock is near this high now.</p>
      )}
      {d.mkt_up ? null : <p className="mt-2 text-body-sm text-warning">NIFTY is under its 200-day average. The swing system on this page does not buy then.</p>}
    </Panel>
  );
}

export function Momentum({ m }: { m: NonNullable<Signs["momentum"]> }) {
  const most = Math.max(1, ...m.stocks.map((s) => s.rise));
  return (
    <Panel title="This month's 20 strongest stocks" note={`Ranked at the close of ${formatDateIST(m.ranked)}`}>
      <p className="mb-3 max-w-[100ch] text-body-sm text-muted-foreground">
        The simplest rule that beat the market in both halves of the test. Once a month, hold the 20 stocks with the biggest rise over 12 months, not counting the newest month, in equal parts. Hold cash while NIFTY is under its 200-day average.
      </p>
      <Figures
        className="mb-4"
        items={[
          { label: "Growth a year, after costs", value: "19.3%", hint: "2008 to 2026, the 500 most traded stocks" },
          { label: "Owning all of them", value: "9.6%", hint: "a year" },
          { label: "Worst fall", value: "47%", tone: "text-bearish" },
          { label: "Years that lost money", value: "8 of 19" },
        ]}
      />
      {m.cash ? (
        <p className="text-body">
          <b>Cash this month:</b> NIFTY closed the month under its 200-day average.
        </p>
      ) : (
        <ol className="gap-x-10 md:columns-2">
          {m.stocks.map((s, i) => (
            <li key={s.sym} className="relative grid break-inside-avoid grid-cols-[1.5rem_minmax(0,1fr)_auto_7rem] items-center gap-x-3 rounded-md py-2 text-body hover:bg-muted">
              <span className="text-right text-muted-foreground">{i + 1}</span>
              <span>
                <ChartLink symbol={s.sym} className={ROW_LINK} /> {s.new ? <Badge variant="info">New</Badge> : null}
              </span>
              <span className="flex items-center gap-3">
                <span className="w-16 max-sm:hidden">
                  <Meter value={(s.rise / most) * 100} label={`Up ${num(s.rise, 0)}% in 12 months`} tone="bg-bullish" />
                </span>
                <span className="w-14 text-right font-num tabular-nums">+{num(s.rise, 0)}%</span>
              </span>
              <span className="whitespace-nowrap text-right font-num tabular-nums text-muted-foreground">
                <Pct v={s.since} d={1} /> since
              </span>
            </li>
          ))}
        </ol>
      )}
      {m.sell.length ? <p className="mt-3 text-body">Left the list this month: {m.sell.join(", ")}.</p> : null}
      <p className="mt-3 max-w-[100ch] text-body-sm text-muted-foreground">Companies that have since left the exchange are missing from the test, which flatters it.</p>
    </Panel>
  );
}
