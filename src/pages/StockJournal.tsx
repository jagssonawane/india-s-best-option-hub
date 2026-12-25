/** Journal of the share trades in the portfolio: plan, mood, rules and lessons, and what they did to the results. */
import { useEffect, useMemo, useState } from "react";
import { NotebookPen } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { EquityCurve } from "@/components/journal/EquityCurve";
import { PageHeader } from "@/components/PageHeader";
import { PnLCalendar } from "@/components/paper/PnLCalendar";
import { Field } from "@/components/portfolio/AddData";
import { PortfolioBar } from "@/components/portfolio/PortfolioBar";
import { TradeNotes } from "@/components/portfolio/TradeNotes";
import { usePortfolio } from "@/components/portfolio/usePortfolio";
import { signedClass, signedINR } from "@/components/positions/helpers";
import { EduNote, EmptyState, Panel, Stat, STAT_GROUP, STICKY_CELL } from "@/components/positions/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { summarise } from "@/lib/journal/analytics";
import { DASH, formatDateIST, formatINR, formatNumberIN, formatPct } from "@/lib/options";
import { averageR, closedTrades, followed, groupTrades, GROUPS, loadStockJournal, openRisk, saveStockJournal, STOCK_JOURNAL_KEY, stockTrades, streakOf, type Group, type StockJournal as Journal, type StockTrade } from "@/lib/portfolio/journal";
import { cn } from "@/lib/utils";

const tone = (v: number) => (v > 0 ? "bullish" : v < 0 ? "bearish" : "muted");
const rText = (r: number | null) => (r === null ? DASH : `${r > 0 ? "+" : ""}${r.toFixed(1)}R`);

export default function StockJournal() {
  useDocumentTitle("Stock journal");
  const view = usePortfolio();
  const { ledger, info, today, txns } = view;
  const [params] = useSearchParams();
  const [journal, set] = useState(loadStockJournal);
  const [find, setFind] = useState(params.get("symbol") ?? "");
  const [group, setGroup] = useState<Group>("setup");
  const [open, setOpen] = useState<StockTrade | null>(null);
  const save = (j: Journal) => {
    set(j);
    if (!saveStockJournal(j)) toast.error("Not saved: the browser has no room left.");
  };
  useEffect(() => {
    const read = (e: StorageEvent) => e.key === STOCK_JOURNAL_KEY && set(loadStockJournal());
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);

  const trades = useMemo(() => stockTrades(ledger, info, journal.entries, today), [ledger, info, journal, today]);
  const closed = useMemo(() => closedTrades(trades).sort((a, b) => a.exitDate.localeCompare(b.exitDate)), [trades]);
  const s = useMemo(() => summarise(closed), [closed]);
  const rows = useMemo(() => groupTrades(trades, group, journal, info), [trades, group, journal, info]);
  const risk = useMemo(() => openRisk(trades, journal.entries, info), [trades, journal, info]);
  const daily = useMemo(() => {
    const out: Record<string, number> = {};
    for (const g of ledger.gains) out[g.sellDate] = (out[g.sellDate] ?? 0) + g.net;
    return out;
  }, [ledger]);
  const curve = useMemo(() => {
    let [cum, grossCum] = [0, 0];
    return closed.map((t, k) => ({ i: k + 1, date: t.exitDate, cum: (cum += t.net), grossCum: (grossCum += t.gross) }));
  }, [closed]);
  const checked = trades.map((t) => followed(journal.entries[t.id], journal.rules)).filter((x) => x !== null);
  const kept = checked.filter(Boolean).length;
  const streak = streakOf(trades);
  const avgR = averageR(closed);
  const q = find.trim().toLowerCase();
  const shown = trades.filter((t) => {
    const e = journal.entries[t.id];
    return !q || [t.symbol, e?.setup, e?.note, e?.review, ...(e?.mistakes ?? [])].some((x) => x?.toLowerCase().includes(q));
  });
  const setups = [...new Set(Object.values(journal.entries).flatMap((e) => (e.setup ? [e.setup] : [])))].sort();

  return (
    <div className="space-y-4">
      <PageHeader icon={NotebookPen} title="Stock journal" description="Your share trades, why you made them, and what that did to the result." actions={<PortfolioBar view={view} />} />
      {!txns.length ? (
        <EmptyState icon={<NotebookPen aria-hidden="true" />} title="No share trades yet">
          Trades come from your{" "}
          <Link to="/portfolio" className="text-primary-ink underline-offset-4 hover:underline">
            Portfolio
          </Link>
          . Add them there once and they appear here. Options and futures are in the{" "}
          <Link to="/journal" className="text-primary-ink underline-offset-4 hover:underline">
            Trade journal
          </Link>
          .
        </EmptyState>
      ) : (
        <>
          <div className={cn(STAT_GROUP, "grid-cols-2 lg:grid-cols-4")}>
            <Stat label="Net result" value={signedINR(s.net)} tone={tone(s.net)} sub={`${s.trades} closed trade${s.trades === 1 ? "" : "s"}`} help="After the charges in your files, without STT." />
            <Stat label="Win rate" value={formatPct(s.winRate, { decimals: 0 })} sub={`${s.wins} won, ${s.losses} lost`} />
            <Stat label="Average win, loss" value={signedINR(s.avgWin)} sub={`loss ${signedINR(s.avgLoss)}`} />
            <Stat label="Profit factor" value={Number.isFinite(s.profitFactor) ? formatNumberIN(s.profitFactor, 2, { minDecimals: 2 }) : s.profitFactor === Infinity ? "∞" : DASH} sub="wins divided by losses" />
            <Stat label="Average R" value={rText(avgR)} sub="of trades with a stop" help="The result divided by what you risked: +2R earned twice the distance to the stop." />
            <Stat label="Deepest fall" value={formatINR(s.maxDrawdown, { decimals: 0 })} sub="from a high of the net result" />
            <Stat label="Rules kept" value={checked.length ? formatPct((kept / checked.length) * 100, { decimals: 0 }) : DASH} sub={checked.length ? `${kept} of ${checked.length} checked trades` : "tick them in the notes"} />
            <Stat label="In a row" value={streak ? `${Math.abs(streak)} ${streak > 0 ? "won" : "lost"}` : DASH} tone={tone(streak)} sub="up to the last closed trade" />
          </div>
          {risk.value > 0 ? (
            <p className={cn("text-body-sm", risk.high.length || risk.noStop.length ? "text-warning" : "text-muted-foreground")} role="status">
              If every stop is hit, open trades with a stop lose {formatINR(risk.risk, { decimals: 0 })} from today ({formatPct((risk.risk / risk.value) * 100, { decimals: 1 })} of their value).
              {risk.high.length ? ` More than 2% each: ${risk.high.map((h) => h.symbol).join(", ")}.` : ""}
              {risk.noStop.length ? ` No stop noted: ${risk.noStop.slice(0, 6).join(", ")}${risk.noStop.length > 6 ? ` and ${risk.noStop.length - 6} more` : ""}.` : ""}
            </p>
          ) : null}

          <Tabs defaultValue="trades" className="space-y-3">
            <div className="-mx-1 overflow-x-auto px-1">
              <TabsList>
                <TabsTrigger value="trades">Trades</TabsTrigger>
                <TabsTrigger value="works">What works</TabsTrigger>
                <TabsTrigger value="curve">Curve</TabsTrigger>
                <TabsTrigger value="calendar">Calendar</TabsTrigger>
                <TabsTrigger value="rules">Rules</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="trades" className="mt-0">
              <Panel title="Trades" subtitle="One trade is everything from the first purchase until the last share is sold." actions={<Input className="w-56" placeholder="Stock, setup or note" aria-label="Find a trade" value={find} onChange={(e) => setFind(e.target.value)} />} bodyClassName="p-0">
                {shown.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="sticky left-0 z-10 bg-card">Stock</TableHead>
                        <TableHead>Bought</TableHead>
                        <TableHead>Sold</TableHead>
                        <TableHead className="text-right">Shares</TableHead>
                        <TableHead className="text-right">Buy</TableHead>
                        <TableHead className="text-right">Sale</TableHead>
                        <TableHead className="text-right">Realised</TableHead>
                        <TableHead className="text-right">Open</TableHead>
                        <TableHead className="text-right">R</TableHead>
                        <TableHead>Setup</TableHead>
                        <TableHead>
                          <span className="sr-only">Notes</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {shown.slice(0, 300).map((t) => (
                        <TableRow key={t.id}>
                          <TableCell className={cn(STICKY_CELL, "font-semibold")}>{t.symbol}</TableCell>
                          <TableCell className="whitespace-nowrap">{t.dateUnknown ? DASH : formatDateIST(t.entryDate)}</TableCell>
                          <TableCell className="whitespace-nowrap">{t.exitDate ? formatDateIST(t.exitDate) : "Open"}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatNumberIN(t.bought, 2, { minDecimals: 0 })}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatINR(t.buyPrice, { decimals: 2 })}</TableCell>
                          <TableCell className="text-right tabular-nums">{t.sellPrice === null ? DASH : formatINR(t.sellPrice, { decimals: 2 })}</TableCell>
                          <TableCell className={cn("text-right tabular-nums", signedClass(t.net))}>{t.sellPrice === null ? DASH : signedINR(t.net)}</TableCell>
                          <TableCell className={cn("text-right tabular-nums", signedClass(t.openGain ?? 0))}>{signedINR(t.openGain ?? NaN)}</TableCell>
                          <TableCell className="text-right tabular-nums">{rText(t.r)}</TableCell>
                          <TableCell className="max-w-40 truncate">{journal.entries[t.id]?.setup ?? DASH}</TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" variant="outline" aria-label={`Notes of ${t.symbol}, ${t.exitDate ? "closed" : "open"}`} onClick={() => setOpen(t)}>
                              {journal.entries[t.id] ? "Notes" : "Add notes"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState title="No trade found" />
                )}
                {shown.length > 300 ? <p className="px-4 py-3 text-body-sm text-muted-foreground">The newest 300 of {shown.length}. Use the search to see others.</p> : null}
              </Panel>
            </TabsContent>
            <TabsContent value="works" className="mt-0">
              <Panel
                title="What works"
                subtitle="Closed trades only. A group with few trades proves little."
                bodyClassName="p-0"
                actions={
                  <Select value={group} onValueChange={(g) => setGroup(g as Group)}>
                    <SelectTrigger className="w-44" aria-label="Group by">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(GROUPS).map(([k, label]) => (
                        <SelectItem key={k} value={k}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                }
              >
                {rows.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="sticky left-0 z-10 bg-card">{GROUPS[group]}</TableHead>
                        <TableHead className="text-right">Trades</TableHead>
                        <TableHead className="text-right">Win rate</TableHead>
                        <TableHead className="text-right">Per trade</TableHead>
                        <TableHead className="text-right">Average R</TableHead>
                        <TableHead className="text-right">Charges</TableHead>
                        <TableHead className="text-right">Net</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map((r) => (
                        <TableRow key={r.key}>
                          <TableCell className={cn(STICKY_CELL, "font-semibold")}>{r.key}</TableCell>
                          <TableCell className="text-right tabular-nums">{r.trades}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatPct(r.winRate, { decimals: 0 })}</TableCell>
                          <TableCell className={cn("text-right tabular-nums", signedClass(r.expectancy))}>{signedINR(r.expectancy)}</TableCell>
                          <TableCell className="text-right tabular-nums">{rText(r.avgR)}</TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">{formatINR(r.charges, { decimals: 0 })}</TableCell>
                          <TableCell className={cn("text-right font-semibold tabular-nums", signedClass(r.net))}>{signedINR(r.net)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState title="No closed trade yet" />
                )}
              </Panel>
            </TabsContent>
            <TabsContent value="curve" className="mt-0">
              <Panel title="Result of all closed trades">
                <EquityCurve data={curve} />
              </Panel>
            </TabsContent>
            <TabsContent value="calendar" className="mt-0">
              <Panel title="Result by day">
                <PnLCalendar daily={daily} initialMonth={Object.keys(daily).sort().at(-1)?.slice(0, 7)} footnote="Realised result of the shares sold on each day." />
              </Panel>
            </TabsContent>
            <TabsContent value="rules" className="mt-0">
              <Panel title="My rules" subtitle="One on each line. You tick them in the notes of a trade.">
                <form
                  className="max-w-xl space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = String(new FormData(e.currentTarget).get("rules") ?? "");
                    save({ ...journal, rules: [...new Set(text.split("\n").map((r) => r.trim().slice(0, 120)).filter(Boolean))].slice(0, 20) });
                    toast.success("Rules saved");
                  }}
                >
                  <Field label="Rules">{(id) => <Textarea id={id} name="rules" rows={8} defaultValue={journal.rules.join("\n")} />}</Field>
                  <Button type="submit" size="sm">
                    Save rules
                  </Button>
                </form>
              </Panel>
            </TabsContent>
          </Tabs>
        </>
      )}
      {open ? (
        <TradeNotes
          key={open.id}
          trade={open}
          entry={journal.entries[open.id] ?? {}}
          rules={journal.rules}
          setups={setups}
          onClose={() => setOpen(null)}
          onSave={(e) => {
            save({ ...journal, entries: { ...journal.entries, [open.id]: e } });
            setOpen(null);
          }}
        />
      ) : null}
      <EduNote>Notes are kept only in this browser. The backup file of the portfolio menu holds them too.</EduNote>
    </div>
  );
}
