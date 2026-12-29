/** Stocks close to a trend breakout on daily, weekly or monthly candles, and the monthly momentum list. */
import { useState } from "react";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatDateIST } from "@/lib/options";
import type { BreakTf, NearBreak, Signs } from "@/lib/swing/api";
import { ChartLink, ROW_LINK } from "./ChartPopup";
import { Panel, Pct } from "./parts";

const TFS: { key: BreakTf; label: string; unit: string; high: string; past: string }[] = [
  { key: "1d", label: "1 day", unit: "day", high: "50-day high", past: "49% broke out within 5 days, against 11% of other stocks. The average gain over the next 20 days was only 0.4% above the market's, about the cost of a trade." },
  { key: "1w", label: "1 week", unit: "week", high: "52-week high", past: "55% broke out within 5 weeks, against 16% of other stocks. Over the next 8 weeks they gained 1.2% more than the market on average." },
  { key: "1M", label: "1 month", unit: "month", high: "24-month high", past: "59% broke out within 5 months, against 29% of other stocks. Over the next 6 months they gained 1.9% more than the market on average, but more than half gained less than it." },
];
const STATE = { above: ["Above, not closed", "warning"], near: ["About to", "info"], broke: ["Broke out", "bullish"] } as const;

const when = (r: NearBreak, unit: string) => (r.state !== "broke" ? "" : r.ago ? `${r.ago} ${unit}${r.ago === 1 ? "" : "s"} ago` : `this ${unit}`);

export function Breakouts({ d }: { d: Signs }) {
  const [tf, setTf] = useState<BreakTf>("1w");
  const t = TFS.find((x) => x.key === tf)!;
  const rows = d.tf[tf];
  return (
    <Panel title={`Near the ${t.high}`} note={`${rows.length} of ${d.checked} stocks, close of ${formatDateIST(d.day)}`}>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <ToggleGroup type="single" size="sm" variant="outline" value={tf} onValueChange={(v) => v && setTf(v as BreakTf)} aria-label="Candle length">
          {TFS.map((x) => (
            <ToggleGroupItem key={x.key} value={x.key}>
              {x.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <p className="max-w-[90ch] text-body-sm text-muted-foreground">
          Rising {t.unit}s, at most one normal {t.unit}&apos;s range under a high that has stood for 5 {t.unit}s or more. <b>2007 to 2026:</b> {t.past}
        </p>
      </div>
      {rows.length ? (
        <ScrollRegion label="Stocks near a breakout" className="max-h-[460px]">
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
  return (
    <Panel title="This month's 20 strongest stocks" note={`ranked at the close of ${formatDateIST(m.ranked)}`}>
      <p className="mb-2 max-w-[100ch] text-body-sm text-muted-foreground">
        Once a month, hold the 20 stocks with the biggest rise over 12 months, not counting the newest month, in equal parts. Hold cash while NIFTY is under its 200-day average. <b>Tested 2008 to 2026</b> on the 500 most traded stocks, after costs: 19.3% a year
        against 9.6% for owning them all, ahead in both halves. The worst fall was 47%, and 8 of 19 years lost money. Companies that have since left the exchange are missing from the test, which flatters it.
      </p>
      {m.cash ? (
        <p className="text-body-sm">
          <b>Cash this month:</b> NIFTY closed the month under its 200-day average.
        </p>
      ) : (
        <ol className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-4">
          {m.stocks.map((s) => (
            <li key={s.sym} className="relative flex items-center justify-between gap-2 border-b border-separator py-1.5 text-body-sm">
              <span>
                <ChartLink symbol={s.sym} className={ROW_LINK} /> {s.new ? <Badge variant="info">New</Badge> : null}
              </span>
              <span className="whitespace-nowrap font-num tabular-nums">
                +{num(s.rise, 0)}% · <Pct v={s.since} d={1} /> since
              </span>
            </li>
          ))}
        </ol>
      )}
      {m.sell.length ? <p className="mt-2 text-body-sm">Left the list this month: {m.sell.join(", ")}.</p> : null}
    </Panel>
  );
}
