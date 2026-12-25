/** Every trade as it was made. A purchase without a date gets one here. */
import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, STICKY_CELL } from "@/components/positions/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateIST, formatINR, formatNumberIN, isValidIsoDate } from "@/lib/options";
import type { Txn } from "@/lib/portfolio/store";
import type { PortfolioView } from "./usePortfolio";

const PAGE = 200;

export function TransactionsTable({ view }: { view: PortfolioView }) {
  const { chosen, state, today } = view;
  const [find, setFind] = useState("");
  const [count, setCount] = useState(PAGE);
  const rows = useMemo(() => {
    const q = find.trim().toUpperCase();
    return chosen.flatMap((p) => p.txns.map((t) => ({ p, t }))).filter(({ t }) => !q || t.symbol.includes(q)).sort((a, b) => Number(!!b.t.dateUnknown) - Number(!!a.t.dateUnknown) || b.t.date.localeCompare(a.t.date));
  }, [chosen, find]);
  const change = (pid: string, id: string, patch: Partial<Txn>) => view.update(pid, (p) => ({ ...p, txns: p.txns.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const remove = (pid: string, t: Txn) => {
    view.update(pid, (p) => ({ ...p, txns: p.txns.filter((x) => x.id !== t.id) }));
    toast(`${t.side === "BUY" ? "Purchase" : "Sale"} of ${t.symbol} deleted`);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <Input className="w-48" placeholder="Find a stock" aria-label="Find a stock" value={find} onChange={(e) => setFind(e.target.value)} />
        <p className="text-body-sm text-muted-foreground">{rows.length} transactions</p>
      </div>
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 z-10 bg-card">Stock</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Side</TableHead>
              <TableHead className="text-right">Shares</TableHead>
              <TableHead className="text-right">Price</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="text-right">Charges</TableHead>
              <TableHead className="text-right">STT</TableHead>
              {chosen.length > 1 ? <TableHead>Portfolio</TableHead> : null}
              <TableHead>Source</TableHead>
              <TableHead>
                <span className="sr-only">Delete</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, count).map(({ p, t }) => (
              <TableRow key={`${p.id}:${t.id}`}>
                <TableCell className={`${STICKY_CELL} font-semibold`}>{t.symbol}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {t.dateUnknown ? (
                    <Input
                      type="date"
                      className="h-8 w-40"
                      max={today}
                      aria-label={`Purchase date of ${t.symbol}`}
                      title="From a holdings list. Enter the day you bought it."
                      onBlur={(e) => isValidIsoDate(e.target.value) && e.target.value > "1990" && e.target.value <= today && change(p.id, t.id, { date: e.target.value, dateUnknown: undefined })}
                    />
                  ) : (
                    formatDateIST(t.date)
                  )}
                </TableCell>
                <TableCell className={t.side === "BUY" ? "text-bullish" : "text-bearish"}>{t.side === "BUY" ? "Buy" : "Sell"}</TableCell>
                <TableCell className="text-right tabular-nums">{formatNumberIN(t.qty, 2, { minDecimals: 0 })}</TableCell>
                <TableCell className="text-right tabular-nums">{formatINR(t.price, { decimals: 2 })}</TableCell>
                <TableCell className="text-right tabular-nums">{formatINR(t.qty * t.price, { decimals: 0 })}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{formatINR(t.charges, { decimals: 2 })}</TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{formatINR(t.stt, { decimals: 2 })}</TableCell>
                {chosen.length > 1 ? <TableCell>{state.portfolios.find((x) => x.id === p.id)?.name}</TableCell> : null}
                <TableCell className="text-muted-foreground">{t.source}</TableCell>
                <TableCell className="text-right">
                  <Button size="icon" variant="ghost" aria-label={`Delete this ${t.side === "BUY" ? "purchase" : "sale"} of ${t.symbol}`} onClick={() => remove(p.id, t)}>
                    <Trash2 aria-hidden="true" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState title="No transactions" />
      )}
      {rows.length > count ? (
        <Button variant="outline" size="sm" className="mx-4 mb-3" onClick={() => setCount(count + PAGE)}>
          Show more
        </Button>
      ) : null}
    </div>
  );
}
