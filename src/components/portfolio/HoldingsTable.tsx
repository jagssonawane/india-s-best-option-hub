/** What is owned today, with the time until each stock is long-term. */
import { useMemo, useState } from "react";
import { BellPlus, CandlestickChart, NotebookPen } from "lucide-react";
import { Link } from "react-router-dom";
import { signedClass, signedINR } from "@/components/positions/helpers";
import { STICKY_CELL } from "@/components/positions/ui";
import { sortRows, type Sort } from "@/components/stockScan/format";
import { SortHead } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink } from "@/components/swing/ChartPopup";
import { Spark } from "@/components/swing/Spark";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DASH, formatDateIST, formatINR, formatNumberIN, formatPct } from "@/lib/options";
import { useCandles } from "@/lib/portfolio/api";
import { addDays, longFrom, type Lot } from "@/lib/portfolio/ledger";
import type { Holding } from "@/lib/portfolio/reports";
import { stockHref } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";
import { CandleCards } from "./CandleCards";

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

type Key = "symbol" | "qty" | "avg" | "price" | "value" | "gain" | "pct" | "day" | "trend";

const PERIODS = { "1M": ["1 month", 30], "3M": ["3 months", 91], "6M": ["6 months", 183], "1Y": ["1 year", 365] } as const;
type Period = keyof typeof PERIODS;
/** Days before the longest period, so that the 50-day average starts with it. */
const WARM_UP = 90;

export function HoldingsTable({ holdings, lots, today, onAlert }: { holdings: Holding[]; lots: readonly Lot[]; today: string; onAlert: (symbol: string) => void }) {
  const [sort, setSort] = useState<Sort<Key>>({ key: "value", desc: true });
  const [view, setView] = useState<"table" | "charts">("table");
  const [period, setPeriod] = useState<Period>("6M");
  const symbols = useMemo(() => holdings.map((h) => h.symbol).sort(), [holdings]);
  const q = useCandles(symbols, addDays(today, -PERIODS["1Y"][1] - WARM_UP));
  const from = addDays(today, -PERIODS[period][1]);
  const trends = useMemo(
    () =>
      new Map(
        symbols.map((s) => {
          const closes = (q.data?.[s] ?? []).filter((c) => c[0] >= from).map((c) => c[4]);
          return [s, closes.length < 2 ? null : { closes, pct: (closes[closes.length - 1] / closes[0] - 1) * 100 }];
        }),
      ),
    [q.data, symbols, from],
  );
  const rows = useMemo(() => sortRows(holdings, sort, (h, k) => (k === "pct" ? (h.gain === null || !h.invested ? null : h.gain / h.invested) : k === "trend" ? (trends.get(h.symbol)?.pct ?? null) : h[k])), [holdings, sort, trends]);
  const trend = (symbol: string) => {
    const t = trends.get(symbol);
    if (!t) return <span className="text-muted-foreground">{q.isLoading ? "…" : DASH}</span>;
    const change = formatPct(t.pct, { decimals: 1, signed: true });
    return (
      <ChartLink symbol={symbol} tf="1d" className="inline-flex items-center gap-2 rounded-chip font-normal hover:no-underline">
        <Spark values={t.closes} label={`${symbol}, ${period}: ${change}. Open the chart`} />
        <span aria-hidden="true" className={cn("w-14 text-right tabular-nums", signedClass(t.pct))}>{change}</span>
      </ChartLink>
    );
  };
  const head = (id: Key, label: string) => (
    <SortHead id={id} sort={sort} onSort={setSort} align={id === "symbol" ? "left" : "right"}>
      {label}
    </SortHead>
  );
  return (
    <>
    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
      <Segmented<"table" | "charts"> ariaLabel="View" value={view} onChange={setView} options={[{ value: "table", label: "Table" }, { value: "charts", label: "Chart view" }]} size="md" />
      <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
        <SelectTrigger className="w-32" aria-label="Duration of the charts">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(Object.keys(PERIODS) as Period[]).map((p) => <SelectItem key={p} value={p}>{PERIODS[p][0]}</SelectItem>)}
        </SelectContent>
      </Select>
      {q.error ? <p role="alert" className="text-body-sm text-warning">No trend charts: {(q.error as Error).message}</p> : null}
    </div>
    {view === "charts" ? (
      q.isLoading ? <p role="status" className="px-3 pb-3 text-body-sm text-muted-foreground">Reading the daily candles…</p> : q.data ? <CandleCards stocks={rows} candles={q.data} from={from} /> : null
    ) : (
    <Table>
      <TableHeader>
        <TableRow>
          {head("symbol", "Stock")}
          {head("trend", `Trend, ${period}`)}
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
            <TableCell className="whitespace-nowrap text-right">{trend(h.symbol)}</TableCell>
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
    )}
    </>
  );
}
