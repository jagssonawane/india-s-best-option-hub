/** Stocks whose 40 EMA crossed the 75 EMA on 15-minute candles in the last session, both ways. */
import { useState } from "react";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { Segmented } from "@/components/strategy/Segmented";
import { CROSS_15 } from "@/lib/swing/calc";
import { ChartLink } from "@/components/swing/ChartPopup";
import { Figures } from "@/components/swing/Figures";
import { LabState, Panel, Pct } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDesk, type Cross15Scan } from "@/lib/desk/api";
import { whileTrading } from "@/lib/marketData/policy";

const SIDES = [
  { value: "all", label: "Both" },
  { value: "buy", label: "Buy" },
  { value: "sell", label: "Sell" },
] as const;
const at = (sec: number) => new Date(sec * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
const cell = "whitespace-nowrap text-right font-num tabular-nums";

export function Cross15() {
  const q = useDesk<Cross15Scan>("cross15", undefined, { every: whileTrading(60_000) });
  const [side, setSide] = useState<(typeof SIDES)[number]["value"]>("all");
  const d = q.data;
  if (!d) return <LabState label="15-minute crosses" error={q.error} loading={q.isPending} onRetry={() => void q.refetch()} />;
  const rows = d.rows.filter((r) => side === "all" || (r.side > 0) === (side === "buy"));
  return (
    <Panel
      title="EMA 40/75 cross on 15-minute candles"
      note={`${d.checked} F&O stocks, candles up to ${at(d.asOf)}`}
      actions={<Segmented value={side} options={SIDES} onChange={setSide} ariaLabel="Side" />}
    >
      <p className="mb-2 max-w-[100ch] text-body-sm text-muted-foreground">
        Buy when the 40 EMA closes above the 75, sell when it closes below. Listed for one session, while the cross holds and the stop was not touched. The stop is beyond the last 20 candles, the target twice that far.
      </p>
      <Figures
        className="mb-4"
        items={[
          { label: "Verdict of the test", value: "No edge", tone: "text-warning", hint: "65,951 trades, 2022 to 2026" },
          { label: "Buys won", value: "40%", hint: "+0.18% each as futures, the same as the market did" },
          { label: "Sells won", value: "36%", hint: "−0.06% each" },
        ]}
      />
      {rows.length ? (
        <ScrollRegion label="Stocks with a cross" className="max-h-[70vh]">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Stock</TableHead>
                <TableHead>Side</TableHead>
                <TableHead>Crossed</TableHead>
                {["Entry", "Stop", "Target", "Risk", "Price", "Since entry"].map((h) => (
                  <TableHead key={h} className="text-right">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.sym}>
                  <TableCell>
                    <ChartLink symbol={r.sym} tf="15m" strat={CROSS_15} />
                    <span className="block text-body-sm text-muted-foreground">{r.sector}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={r.side > 0 ? "bullish" : "bearish"}>{r.side > 0 ? "Buy" : "Sell"}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-body-sm">
                    {at(r.at)} {r.ago === 0 ? <Badge variant="info">New</Badge> : null}
                  </TableCell>
                  <TableCell className={cell}>{num(r.entry)}</TableCell>
                  <TableCell className={cell}>{num(r.stop)}</TableCell>
                  <TableCell className={cell}>{num(r.target)}</TableCell>
                  <TableCell className={cell}>{num(r.risk_pct, 1)}%</TableCell>
                  <TableCell className={cell}>{num(r.price)}</TableCell>
                  <TableCell className={cell}>
                    <Pct v={r.move} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
      ) : (
        <p className="text-body-sm text-muted-foreground">No stock crossed in the last session.</p>
      )}
    </Panel>
  );
}
