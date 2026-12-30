/** The option paper trades the engine makes for the screener's signals, and what each strategy earned with them. */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { ScrollRegion } from "@/components/ScrollRegion";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink } from "@/components/swing/ChartPopup";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fetchOptionTrades, setOptionTrades, type OptionTrade } from "@/lib/alerts/serverEngine";
import { whileTrading } from "@/lib/marketData/policy";
import { calcCharges, formatDateIST, formatTimeIST } from "@/lib/options";
import { cn } from "@/lib/utils";
import { PANEL, num, pct, rupees, toneOf } from "./format";

export type Traded = Exclude<OptionTrade, { status: "skipped" }>;
const traded = (t: OptionTrade): t is Traded => t.status !== "skipped";
const NAMES = { r1r3: "R1 to R3 breakout", fire: "Fire and Forget" } as const;
const REASON = { stop: ["Stop loss", "bearish"], trail: ["Trailing stop", "info"], level: ["09:30 level broken", "bearish"], expiry: ["Expiry near", "neutral"], screener: ["Signal ended", "info"], time: ["Closed 15:15", "neutral"] } as const;
const PAGE = 25;
const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";

/** Money made after charges, at the exit or, while it runs, at the newest price. Null without a price at its end. */
export function netOf(t: Traded): number | null {
  const out = t.status === "open" ? t.last : t.exit;
  if (out === null) return null;
  const fill = { type: t.type, qty: t.lot };
  return (out - t.entry) * t.lot - calcCharges([{ ...fill, side: "BUY", price: t.entry }, { ...fill, side: "SELL", price: out }], { onDate: t.day }).total;
}

/** What the ended trades of a strategy earned, oldest first for the worst fall. */
export function record(rows: readonly Traded[]) {
  const ended = rows.filter((t) => t.status === "closed").sort((a, b) => (a.endedAt ?? 0) - (b.endedAt ?? 0));
  const nets = ended.map((t) => netOf(t) as number);
  let [sum, top, fall] = [0, 0, 0];
  for (const n of nets) {
    sum += n;
    top = Math.max(top, sum);
    fall = Math.min(fall, sum - top);
  }
  const paid = ended.reduce((a, t) => a + t.entry * t.lot, 0);
  return { n: nets.length, won: nets.filter((n) => n > 0).length, stopped: ended.filter((t) => t.reason === "stop" || t.reason === "level").length, net: sum, fall, onPaid: paid ? (sum / paid) * 100 : null };
}

function State({ t }: { t: OptionTrade }) {
  if (t.status === "skipped") return <Badge variant="neutral">Not traded</Badge>;
  if (t.status === "open") {
    if (!t.watch) return <Badge variant="info">Open</Badge>; // not looked at yet
    const careful = t.watch.some(([tone]) => tone === "warning");
    return <Badge variant={careful ? "warning" : "info"}>{careful ? "Open, be careful" : "Open, hold"}</Badge>;
  }
  if (!t.reason) return <Badge variant="warning">No result</Badge>;
  const [label, tone] = REASON[t.reason];
  return <Badge variant={tone}>{label}</Badge>;
}

function Row({ t }: { t: OptionTrade }) {
  const x = traded(t) ? t : null;
  const net = x && netOf(x);
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap px-3 text-body-sm">
        {formatDateIST(t.day)}
        <span className="block text-muted-foreground">{formatTimeIST(t.ts)}</span>
      </TableCell>
      <TableCell className="whitespace-nowrap px-3">
        <ChartLink symbol={t.symbol} tf="5m" /> <span className="font-num">{x ? `${x.strike} ${x.type}` : t.type}</span>
        <span className="block text-body-sm text-muted-foreground">
          {NAMES[t.scanner]}
          {x ? `, ${formatDateIST(x.expiry)}` : ""}
          {x?.status === "open" && x.now ? ` (${x.now.left} sessions)` : ""}
        </span>
        {x?.status === "open" && x.level ? (
          <span className="block text-body-sm text-muted-foreground">
            Stock {num(x.now?.spot)}, out {x.type === "CE" ? "under" : "over"} {num(x.level)}
          </span>
        ) : null}
      </TableCell>
      <TableCell className={cell}>{x ? num(x.lot, 0) : "–"}</TableCell>
      <TableCell className={cell}>
        {x ? num(x.entry) : "–"}
        {x ? <span className="block text-body-sm text-bearish">{num(x.stop)}</span> : null}
      </TableCell>
      <TableCell className={cell}>{x ? `₹${num(x.entry * x.lot, 0)}` : "–"}</TableCell>
      <TableCell className={cell}>
        {x ? num(x.exit ?? x.last) : "–"}
        {x ? <span className="block text-body-sm text-muted-foreground">{formatTimeIST(x.endedAt ?? x.lastAt)}</span> : null}
      </TableCell>
      <TableCell className="min-w-[14rem] max-w-[17rem] whitespace-normal px-3 text-body-sm">
        <State t={t} />
        {t.note ? <span className="mt-0.5 block text-muted-foreground">{t.note}</span> : null}
        {x?.status === "open" && x.watch?.length ? (
          <ul className="mt-1 space-y-0.5">
            {x.watch.map(([tone, text]) => (
              <li key={text} className={tone === "warning" ? "text-warning" : "text-muted-foreground"}>
                {text}
              </li>
            ))}
          </ul>
        ) : null}
      </TableCell>
      <TableCell className={cell}>
        {x && net !== null ? (
          <span className={cn(x.status === "closed" && "font-semibold", toneOf(net))}>
            {rupees(net)}
            <span className="block text-body-sm">{pct((net / (x.entry * x.lot)) * 100, 1)}</span>
          </span>
        ) : (
          "–"
        )}
      </TableCell>
    </TableRow>
  );
}

export function OptionPaper() {
  const [days, setDays] = useState("30");
  const [limit, setLimit] = useState(PAGE);
  const [busy, setBusy] = useState(false);
  const client = useQueryClient();
  const q = useQuery({ queryKey: ["option-trades", days], queryFn: () => fetchOptionTrades(Number(days)), refetchInterval: whileTrading(60_000), retry: false });
  const d = q.data;
  const all = useMemo(() => (d?.rows ?? []).filter(traded), [d]);
  const toggle = async (on: boolean) => {
    setBusy(true);
    await setOptionTrades(on).catch((e: Error) => toast.error("Not saved", { description: e.message }));
    await client.invalidateQueries({ queryKey: ["option-trades"] });
    setBusy(false);
  };
  const newest = d?.rows[0];
  const noPrices = !!d?.error || (newest?.status === "skipped" && newest.note === "No live option prices");
  return (
    <section className={cn(PANEL, "space-y-3 p-4")} aria-labelledby="option-paper">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="option-paper" className="font-display text-headline">
          Paper trades in options
        </h2>
        <div className="flex flex-wrap items-center gap-4">
          {d ? (
            <span className="flex items-center gap-2">
              <Switch id="option-paper-on" checked={d.on} disabled={busy} onCheckedChange={(on) => void toggle(on)} />
              <Label htmlFor="option-paper-on">Trade new signals</Label>
            </span>
          ) : null}
          <Segmented ariaLabel="Period of the paper trades" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "365", label: "1 year" }]} />
        </div>
      </div>
      <p className="max-w-[100ch] text-body-sm text-muted-foreground">
        Every new signal of the background scan buys one lot, also with this page closed: a call for R1 to R3, a put for Fire and Forget, at the strike nearest to the price and the nearest expiry with more than four sessions left. The stop is {d?.stopPct ?? 5}% under the price paid; once
        the option is in profit it follows {d?.stopPct ?? 5}% under its best price. It is also sold when a 15-minute candle of the stock closes under the low (call) or over the high (put) of the signal day&apos;s 09:30 candle, and at 15:15 four sessions before the
        expiry. Until then it is carried to the next day. No real order is placed.
      </p>
      {noPrices ? (
        <p className="text-body-sm text-warning">
          There are no live option prices, so signals cannot be traded. Choose a connected live source in{" "}
          <Link className="underline" to="/broker-settings">
            Broker settings
          </Link>
          .
        </p>
      ) : null}
      {q.error ? <p className="text-body-sm text-bearish">{q.error.message}</p> : null}
      {d ? (
        <>
          <ScrollRegion label="Result by strategy">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-3">Strategy</TableHead>
                  {["Ended", "Open", "Won", "Stopped", "Net", "Per trade", "On money paid", "Worst fall"].map((h) => (
                    <TableHead key={h} className="px-3 text-right">
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {(["r1r3", "fire", "all"] as const).map((k) => {
                  const mine = k === "all" ? all : all.filter((t) => t.scanner === k);
                  const r = record(mine);
                  const money = (v: number) => (r.n ? <span className={toneOf(v)}>{rupees(v)}</span> : "–");
                  return (
                    <TableRow key={k} className={k === "all" ? "font-semibold" : undefined}>
                      <TableCell className="whitespace-nowrap px-3">{k === "all" ? "Both" : NAMES[k]}</TableCell>
                      <TableCell className={cell}>{r.n}</TableCell>
                      <TableCell className={cell}>{mine.filter((t) => t.status === "open").length}</TableCell>
                      <TableCell className={cell}>{r.n ? `${r.won} (${num((r.won / r.n) * 100, 0)}%)` : "–"}</TableCell>
                      <TableCell className={cell}>{r.n ? r.stopped : "–"}</TableCell>
                      <TableCell className={cell}>{money(r.net)}</TableCell>
                      <TableCell className={cell}>{money(r.net / r.n)}</TableCell>
                      <TableCell className={cell}>{r.onPaid === null ? "–" : <span className={toneOf(r.onPaid)}>{pct(r.onPaid)}</span>}</TableCell>
                      <TableCell className={cell}>{r.n ? rupees(r.fall).replace("+", "") : "–"}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </ScrollRegion>
          {d.rows.length ? (
            <ScrollRegion label="Paper trades" className="max-h-[60vh]">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-3">Bought</TableHead>
                    <TableHead className="px-3">Option</TableHead>
                    {["Lot", "Paid, stop", "Money", "Sold or now"].map((h) => (
                      <TableHead key={h} className="px-3 text-right">
                        {h}
                      </TableHead>
                    ))}
                    <TableHead className="px-3">State</TableHead>
                    <TableHead className="px-3 text-right">Net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {d.rows.slice(0, limit).map((t) => (
                    <Row key={t.id} t={t} />
                  ))}
                </TableBody>
              </Table>
            </ScrollRegion>
          ) : (
            <p className="text-body-sm text-muted-foreground">No trade yet. The next signal starts the record.</p>
          )}
          {d.rows.length > limit ? (
            <Button size="sm" variant="secondary" onClick={() => setLimit(limit + PAGE)}>
              Show more
            </Button>
          ) : null}
          <p className="max-w-[100ch] text-body-sm text-muted-foreground">
            Bought at the ask and sold at the bid, net of charges. Prices are read once a minute, so a fast fall, or a jump overnight, can cost more than {d.stopPct}%. One lot cannot be halved, so nothing is booked early at R3.
          </p>
        </>
      ) : null}
    </section>
  );
}
