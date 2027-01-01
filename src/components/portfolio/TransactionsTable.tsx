/** Every trade as it was made. A purchase without a date gets one here. */
import { useMemo, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, STICKY_CELL } from "@/components/positions/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateIST, formatINR, formatNumberIN, isValidIsoDate } from "@/lib/options";
import { datedOn, originsOf, withOrigin, withSureDates, type Origin } from "@/lib/portfolio/dates";
import type { Txn } from "@/lib/portfolio/store";
import type { PortfolioView } from "./usePortfolio";

const PAGE = 200;

export function TransactionsTable({ view }: { view: PortfolioView }) {
  const { chosen, state, today, info } = view;
  const [find, setFind] = useState("");
  const [count, setCount] = useState(PAGE);
  const rows = useMemo(() => {
    const q = find.trim().toUpperCase();
    return chosen.flatMap((p) => p.txns.map((t) => ({ p, t }))).filter(({ t }) => !q || t.symbol.includes(q)).sort((a, b) => Number(!!b.t.dateUnknown) - Number(!!a.t.dateUnknown) || b.t.date.localeCompare(a.t.date));
  }, [chosen, find]);
  const date = (pid: string, id: string, day: string) => view.update(pid, (p) => ({ ...p, txns: p.txns.map((t) => (t.id === id ? datedOn(p, t, day, info) : t)) }));
  const shares = (n: number) => formatNumberIN(n, 2, { minDecimals: 0 });
  const use = (pid: string, t: Txn, o: Origin) => {
    view.update(pid, (p) => withOrigin(p, t.id, o, info));
    toast.success(`${t.symbol}: ${shares(o.qty)} shares dated ${formatDateIST(o.day!)}`);
  };
  const sure = chosen.flatMap((p) => p.txns.filter((t) => originsOf(p, t, info).some((o) => o.sure)).map((t) => ({ p, t })));
  const fill = () => {
    const before = chosen;
    for (const p of before) view.update(p.id, (x) => withSureDates(x, info));
    toast.success(`${sure.length} IPO ${sure.length === 1 ? "date" : "dates"} filled in`, { action: { label: "Undo", onClick: () => before.forEach((p) => view.update(p.id, (x) => ({ ...x, txns: p.txns }))) } });
  };
  const remove = (pid: string, t: Txn) => {
    view.update(pid, (p) => ({ ...p, txns: p.txns.filter((x) => x.id !== t.id) }));
    toast(`${t.side === "BUY" ? "Purchase" : "Sale"} of ${t.symbol} deleted`);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <Input className="w-48" placeholder="Find a stock" aria-label="Find a stock" value={find} onChange={(e) => setFind(e.target.value)} />
        {sure.length > 0 && (
          <Button size="sm" title={sure.map(({ t }) => t.symbol).join(", ")} onClick={fill}>
            Fill {sure.length} IPO {sure.length === 1 ? "date" : "dates"}
          </Button>
        )}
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
                    <div className="grid justify-items-start gap-1">
                      <Input
                        type="date"
                        className="h-8 w-40"
                        max={today}
                        aria-label={`Purchase date of ${t.symbol}`}
                        title="From a holdings list. Enter the day you bought it."
                        onBlur={(e) => isValidIsoDate(e.target.value) && e.target.value > "1990" && e.target.value <= today && date(p.id, t.id, e.target.value)}
                      />
                      {originsOf(p, t, info).map((o) =>
                        o.day ? (
                          <Button key={o.kind} size="sm" variant="outline" title={o.kind === "ipo" ? "The day of the listing. For tax the holding starts at the allotment, a few days earlier." : "The day the shares were allotted"} onClick={() => use(p.id, t, o)}>
                            {o.label}, {formatDateIST(o.day)}
                            {o.qty < t.qty && `: ${shares(o.qty)} shares`}
                          </Button>
                        ) : (
                          <span key={o.kind} className="text-body-sm text-muted-foreground">
                            {o.label}, ex-date {formatDateIST(o.exDay)}: allotted some weeks later
                          </span>
                        ),
                      )}
                    </div>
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
