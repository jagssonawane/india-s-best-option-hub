/** What is owned today, with the time until each stock is long-term. */
import { useMemo, useState } from "react";
import { BellPlus, CandlestickChart, NotebookPen } from "lucide-react";
import { Link } from "react-router-dom";
import { signedClass, signedINR } from "@/components/positions/helpers";
import { STICKY_CELL } from "@/components/positions/ui";
import { sortRows, type Sort } from "@/components/stockScan/format";
import { SortHead } from "@/components/stockScan/parts";
import { ChartLink } from "@/components/swing/ChartPopup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DASH, formatDateIST, formatINR, formatNumberIN, formatPct } from "@/lib/options";
import { longFrom, type Lot } from "@/lib/portfolio/ledger";
import type { Holding } from "@/lib/portfolio/reports";
import { stockHref } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";

const shares = (n: number) => formatNumberIN(n, 2, { minDecimals: 0 });

/** Long-term, part of it, or the days until the next shares are. */
export function TermBadge({ h, lots, today }: { h: Holding; lots: readonly Lot[]; today: string }) {
  const next = lots.filter((l) => l.symbol === h.symbol && !l.dateUnknown).map((l) => longFrom(l.date)).filter((d) => d > today).sort()[0];
  const days = next ? Math.round((Date.parse(next) - Date.parse(today)) / 86_400_000) : null;
  const wait = days === null ? "" : ` · ${days} day${days === 1 ? "" : "s"} left`;
  const title = [h.long && `${shares(h.long)} long-term`, h.short && `${shares(h.short)} short-term`, h.unknown && `${shares(h.unknown)} without a purchase date`, next && `next on ${formatDateIST(next)}`].filter(Boolean).join(", ");
  if (h.unknown === h.qty) return <Badge variant="warning" title={title}>Date needed</Badge>;
  if (!h.short && !h.unknown) return <Badge variant="bullish" title={title}>Long-term</Badge>;
  if (!h.long) return <Badge variant="neutral" title={title}>Short-term{wait}</Badge>;
  return <Badge variant="info" title={title}>{Math.round((h.long / h.qty) * 100)}% long-term{wait}</Badge>;
}

type Key = "symbol" | "qty" | "avg" | "price" | "value" | "gain" | "pct" | "day";

export function HoldingsTable({ holdings, lots, today, onAlert }: { holdings: Holding[]; lots: readonly Lot[]; today: string; onAlert: (symbol: string) => void }) {
  const [sort, setSort] = useState<Sort<Key>>({ key: "value", desc: true });
  const rows = useMemo(() => sortRows(holdings, sort, (h, k) => (k === "pct" ? (h.gain === null || !h.invested ? null : h.gain / h.invested) : h[k])), [holdings, sort]);
  const head = (id: Key, label: string) => (
    <SortHead id={id} sort={sort} onSort={setSort} align={id === "symbol" ? "left" : "right"}>
      {label}
    </SortHead>
  );
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {head("symbol", "Stock")}
          {head("qty", "Shares")}
          {head("avg", "Avg cost")}
          {head("price", "Price")}
          {head("value", "Value")}
          {head("gain", "Gain")}
          {head("pct", "Gain %")}
          {head("day", "Today")}
          <TableHead>Tax term</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((h) => (
          <TableRow key={h.symbol}>
            <TableCell className={STICKY_CELL}>
              <Link to={stockHref(h.symbol)} className="font-semibold hover:underline">
                {h.symbol}
              </Link>
              <ChartLink symbol={h.symbol} tf="1d" className="ml-1.5 inline-block rounded-chip p-1 align-middle text-muted-foreground hover:text-foreground">
                <CandlestickChart className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">Chart of {h.symbol}</span>
              </ChartLink>
              <span className="block max-w-44 truncate text-body-sm text-muted-foreground">{h.name || "Not found on NSE"}</span>
            </TableCell>
            <TableCell className="text-right tabular-nums">{shares(h.qty)}</TableCell>
            <TableCell className="text-right tabular-nums">{formatINR(h.avg, { decimals: 2 })}</TableCell>
            <TableCell className="text-right tabular-nums">{h.price === null ? DASH : formatINR(h.price, { decimals: 2 })}</TableCell>
            <TableCell className="text-right tabular-nums">{h.value === null ? DASH : formatINR(h.value, { decimals: 0 })}</TableCell>
            <TableCell className={cn("text-right tabular-nums", signedClass(h.gain ?? 0))}>{signedINR(h.gain ?? NaN)}</TableCell>
            <TableCell className={cn("text-right tabular-nums", signedClass(h.gain ?? 0))}>{h.gain === null || !h.invested ? DASH : formatPct((h.gain / h.invested) * 100, { decimals: 1, signed: true })}</TableCell>
            <TableCell className={cn("text-right tabular-nums", signedClass(h.day ?? 0))}>{signedINR(h.day ?? NaN)}</TableCell>
            <TableCell className="whitespace-nowrap">
              <TermBadge h={h} lots={lots} today={today} />
            </TableCell>
            <TableCell className="whitespace-nowrap text-right">
              <Button size="icon" variant="ghost" aria-label={`Set an alert on ${h.symbol}`} title="Set an alert" onClick={() => onAlert(h.symbol)}>
                <BellPlus aria-hidden="true" />
              </Button>
              <Button size="icon" variant="ghost" asChild>
                <Link to={`/stock-journal?symbol=${encodeURIComponent(h.symbol)}`} aria-label={`Journal of ${h.symbol}`} title="Open in the stock journal">
                  <NotebookPen aria-hidden="true" />
                </Link>
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
