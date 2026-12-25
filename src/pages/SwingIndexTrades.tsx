import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num, toneOf } from "@/components/stockScan/format";
import { Stat } from "@/components/stockScan/parts";
import { ChartLink, ChartPopup } from "@/components/swing/ChartPopup";
import { LabNote, LabState, Panel } from "@/components/swing/parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { useLab, type Trade } from "@/lib/swing/api";
import { INDICES } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";

const when = (t: number) => `${formatDateIST(t * 1000)}, ${formatTimeIST(t * 1000)}`;
const signed = (v: number) => `${v > 0 ? "+" : ""}${num(v)}R`;

const CELLS: [string, (t: Trade) => string][] = [
  ["In", (t) => when(t.t_in)],
  ["Entry", (t) => num(t.p_in)],
  ["Stop", (t) => num(t.stop)],
  ["Target", (t) => num(t.target)],
  ["Out", (t) => (t.status === "CLOSED" && t.t_out ? when(t.t_out) : "–")],
  ["Exit", (t) => (t.status === "CLOSED" ? num(t.p_out) : "–")],
];

export default function SwingIndexTrades() {
  useDocumentTitle("Index trade journal");
  const q = useLab<{ trades: Trade[]; updated: number }>("lab/journal", undefined, { every: 60_000 });
  const trades = [...(q.data?.trades ?? [])].sort((a, b) => b.t_in - a.t_in);
  const closed = trades.filter((t) => t.status === "CLOSED" && t.R !== undefined);
  const total = closed.reduce((s, t) => s + (t.R ?? 0), 0);
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Index trade journal"
        description="The intraday opening-range system on the indices, written down live as it fires and never traded with money. Results are in R: 1R is the risk of the trade, costs taken off. Over 3 years it was about break-even."
      />
      <LabState label="Paper trades" error={q.data ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {q.data ? (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Trades" value={String(closed.length)} hint={trades.length > closed.length ? `${trades.length - closed.length} not closed` : undefined} />
            <Stat label="Won" value={closed.length ? `${num((closed.filter((t) => (t.R ?? 0) > 0).length / closed.length) * 100, 1)}%` : "–"} />
            <Stat label="Total" value={signed(total)} tone={toneOf(total)} />
            <Stat label="Average" value={closed.length ? signed(total / closed.length) : "–"} tone={toneOf(total)} />
          </dl>
          <Panel>
            {trades.length ? (
              <ScrollRegion label="Index paper trades">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Index</TableHead>
                      <TableHead>Side</TableHead>
                      {[...CELLS.map(([h]) => h), "Result"].map((h) => (
                        <TableHead key={h} className="text-right">
                          {h}
                        </TableHead>
                      ))}
                      <TableHead>Why it closed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {trades.map((t) => (
                      <TableRow key={`${t.sym}-${t.t_in}`}>
                        <TableCell>
                          {INDICES.some((s) => s === t.sym) ? <ChartLink symbol={t.sym ?? "NIFTY"} trades /> : <b>{t.sym}</b>}
                        </TableCell>
                        <TableCell className={t.side > 0 ? "text-bullish" : "text-bearish"}>{t.side > 0 ? "Long" : "Short"}</TableCell>
                        {CELLS.map(([h, cell]) => (
                          <TableCell key={h} className="whitespace-nowrap text-right font-num tabular-nums">
                            {cell(t)}
                          </TableCell>
                        ))}
                        <TableCell className={cn("text-right font-num font-semibold tabular-nums", t.status === "CLOSED" && toneOf(t.R))}>{t.R === undefined || t.status !== "CLOSED" ? "–" : signed(t.R)}</TableCell>
                        <TableCell className="text-body-sm">{t.status === "CLOSED" ? t.reason : "not closed"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollRegion>
            ) : (
              <p className="text-body-sm text-muted-foreground">No trades written down yet. The engine adds them while the market is open.</p>
            )}
          </Panel>
          <LabNote>The engine looks while a candle is still forming, so one trade can leave several lines that never close. Only closed lines count in the totals.</LabNote>
        </>
      ) : null}
      <ChartPopup />
    </div>
  );
}
