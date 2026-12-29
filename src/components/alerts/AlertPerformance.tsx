/** How every trade alert ended: active, target, stop or closed by its time limit, with the result in R. */
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FxChartDialog, type FxOpen } from "@/components/desk/FxChartDialog";
import { ScrollRegion } from "@/components/ScrollRegion";
import { toneOf } from "@/components/stockScan/format";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink, ChartPopup } from "@/components/swing/ChartPopup";
import { Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fetchAlertPerformance, type AlertTrade, type AlertTradeKind } from "@/lib/alerts/serverEngine";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { cn } from "@/lib/utils";
import { KIND_NAMES, byDay, inR, tally } from "./performance";

const KINDS = Object.keys(KIND_NAMES) as AlertTradeKind[];
const PAGE_DAYS = 5;
const num = "whitespace-nowrap px-3 text-right font-num tabular-nums";
const LINK = "rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none";

const STATUS: Record<AlertTrade["status"], [string, "bullish" | "bearish" | "info" | "neutral", string]> = {
  active: ["Active", "info", "Neither the target nor the stop was reached yet. R is where it stands now"],
  waiting: ["Not open yet", "neutral", "Waiting for its entry price, or for the market to open"],
  target: ["Target", "bullish", "The target was reached"],
  stop: ["Stop", "bearish", "The stop was reached"],
  closed: ["Closed", "neutral", "Its time was up before the target or the stop"],
  missed: ["No trade", "neutral", "At the first price after the message the entry was already past the stop or the target, spread included"],
  cancelled: ["No trade", "neutral", "The entry price was not reached in time, or the pattern failed first"],
  unknown: ["No result", "neutral", "Not checked yet, or there are no candles to follow it on"],
};

const R = ({ v, open }: { v: number | null; open?: boolean }) => <span className={cn("font-num tabular-nums", open ? "text-muted-foreground" : cn("font-semibold", toneOf(v)))}>{inR(v)}</span>;

function Row({ t, onPair }: { t: AlertTrade; onPair: (o: FxOpen) => void }) {
  const [label, tone, why] = STATUS[t.status];
  const fx = t.kind === "ict_fx" || t.kind === "playbook";
  const price = (v: number | null) => (v === null ? "–" : v.toFixed(t.digits));
  return (
    <TableRow>
      <TableCell className={cn(num, "text-left text-muted-foreground")}>{formatTimeIST(t.ts)}</TableCell>
      <TableCell className="px-3">
        {fx ? (
          <button type="button" className={LINK} title={`Open the chart of ${t.symbol}`} onClick={() => onPair({ sym: t.symbol, tf: t.kind === "playbook" ? "15m" : "60m" })}>
            {t.symbol}
          </button>
        ) : (
          <ChartLink symbol={t.symbol} className={LINK} />
        )}
      </TableCell>
      <TableCell className="min-w-[12rem] px-3 text-body-sm">
        {KIND_NAMES[t.kind]}
        {t.strat ? <span className="block text-muted-foreground">{t.strat}</span> : null}
      </TableCell>
      <TableCell className="px-3 text-body-sm">{t.side > 0 ? "Buy" : "Sell"}</TableCell>
      <TableCell className={num}>
        {price(t.entry)}
        {t.fill !== null && price(t.fill) !== price(t.entry) ? <span className="block text-body-sm text-muted-foreground">got {price(t.fill)}</span> : null}
      </TableCell>
      <TableCell className={num}>{t.stop === null ? "None" : price(t.stop)}</TableCell>
      <TableCell className={num}>{price(t.target)}</TableCell>
      <TableCell className="min-w-[9rem] px-3 text-body-sm">
        <Badge variant={tone} title={why}>
          {label}
        </Badge>
        {t.note || t.endedAt ? (
          <span className="mt-0.5 block text-muted-foreground">
            {t.note || `${formatDateIST(new Date((t.endedAt as number) * 1000))}${t.kind === "ict_swing" ? "" : `, ${formatTimeIST((t.endedAt as number) * 1000)}`}`}
          </span>
        ) : null}
      </TableCell>
      <TableCell className={num}>
        <R v={t.r} open={t.status === "active"} />
      </TableCell>
    </TableRow>
  );
}

export default function AlertPerformance() {
  const [days, setDays] = useState<"7" | "30" | "365">("30");
  const [kind, setKind] = useState<AlertTradeKind | "all">("all");
  const [shown, setShown] = useState(PAGE_DAYS);
  const [open, setOpen] = useState<FxOpen | null>(null);
  const q = useQuery({ queryKey: ["engine", "performance", days], queryFn: () => fetchAlertPerformance(Number(days)), refetchInterval: 5 * 60_000, retry: false });
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  const groups = useMemo(() => byDay(kind === "all" ? rows : rows.filter((r) => r.kind === kind)), [rows, kind]);

  if (q.isPending)
    return (
      <p role="status" className="text-body-sm text-muted-foreground">
        Loading…
      </p>
    );
  if (!q.data) return <p className="text-body-sm text-warning">Not available: {q.error?.message}</p>;
  return (
    <div className="space-y-4">
      <Panel
        title="Result by alert type"
        note={q.data.at ? `Checked ${formatDateIST(new Date(q.data.at))}, ${formatTimeIST(q.data.at)}, every 15 minutes` : "Not checked yet"}
        actions={
          <Segmented
            ariaLabel="Period"
            size="md"
            value={days}
            onChange={setDays}
            options={[
              { value: "7", label: "7 days" },
              { value: "30", label: "30 days" },
              { value: "365", label: "1 year" },
            ]}
          />
        }
      >
        {q.data.error ? <p className="mb-2 text-body-sm text-warning">Some results are from an earlier check: {q.data.error}</p> : null}
        <ScrollRegion label="Result by alert type">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-3">Alert</TableHead>
                {["Sent", "Active", "Not open yet", "Won", "Lost", "Total", "Per trade"].map((h) => (
                  <TableHead key={h} className="px-3 text-right">
                    {h}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {([...KINDS, "all"] as const).map((k) => {
                const s = tally(k === "all" ? rows : rows.filter((r) => r.kind === k));
                return (
                  <TableRow key={k} className={k === "all" ? "font-semibold" : undefined}>
                    <TableCell className="whitespace-nowrap px-3">{k === "all" ? "All" : KIND_NAMES[k]}</TableCell>
                    {[s.sent, s.active, s.waiting, s.won, s.lost].map((v, i) => (
                      <TableCell key={i} className={num}>
                        {v}
                      </TableCell>
                    ))}
                    <TableCell className={num}>
                      <R v={s.average === null ? null : s.total} />
                    </TableCell>
                    <TableCell className={num}>
                      <R v={s.average} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </ScrollRegion>
        <p className="mt-2 max-w-[90ch] text-body-sm text-muted-foreground">
          1R is the distance from the entry to the stop. For ICT/SMC alerts the entry is the first price after the message (“got”), as the market may have moved by then. Fire and Forget has no stop, so its 1R is the distance to its first goal. Totals count ended trades only. Forex pays the spread; stocks are before charges. Price alerts are not here: they name no entry or stop.
        </p>
      </Panel>

      <Panel
        title="Day by day"
        actions={<Segmented ariaLabel="Which alerts" size="md" value={kind} onChange={setKind} options={[{ value: "all" as const, label: "All" }, ...KINDS.map((k) => ({ value: k, label: KIND_NAMES[k] }))]} />}
      >
        {groups.length ? (
          <ScrollRegion label="Trade alerts by day">
            <Table>
              <TableHeader>
                <TableRow>
                  {["Sent", "Name", "Alert", "Side"].map((h) => (
                    <TableHead key={h} className="px-3">
                      {h}
                    </TableHead>
                  ))}
                  {["Entry", "Stop", "Target"].map((h) => (
                    <TableHead key={h} className="px-3 text-right">
                      {h}
                    </TableHead>
                  ))}
                  <TableHead className="px-3">State</TableHead>
                  <TableHead className="px-3 text-right">Result</TableHead>
                </TableRow>
              </TableHeader>
              {groups.slice(0, shown).map(([day, list]) => {
                const s = tally(list);
                return (
                  <TableBody key={day}>
                    <TableRow className="bg-muted/50">
                      <th scope="rowgroup" colSpan={8} className="px-3 py-2 text-left text-body-sm font-semibold">
                        {formatDateIST(day)}{" "}
                        <span className="font-normal text-muted-foreground">
                          {s.sent} sent, {s.active} active{s.waiting ? `, ${s.waiting} not open yet` : ""}, {s.won} won, {s.lost} lost
                        </span>
                      </th>
                      <TableCell className={num}>
                        <R v={s.average === null ? null : s.total} />
                      </TableCell>
                    </TableRow>
                    {list.map((t) => (
                      <Row key={t.id} t={t} onPair={setOpen} />
                    ))}
                  </TableBody>
                );
              })}
            </Table>
          </ScrollRegion>
        ) : (
          <p className="text-body-sm text-muted-foreground">No trade alert was sent in this period.</p>
        )}
        {groups.length > shown ? (
          <Button size="pill" variant="secondary" className="mt-3" onClick={() => setShown(shown + PAGE_DAYS)}>
            Show earlier days
          </Button>
        ) : null}
      </Panel>
      <FxChartDialog open={open} strategies={[]} onClose={() => setOpen(null)} />
      <ChartPopup />
    </div>
  );
}
