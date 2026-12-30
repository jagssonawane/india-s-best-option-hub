/** The AI's opinion on each share owned: buy more, keep or sell, from its results, headlines and trend. Only the stock's name leaves the browser. */
import { useEffect, useState } from "react";
import { Points } from "@/components/desk/AiReviewDialog";
import { Panel } from "@/components/positions/ui";
import { num } from "@/components/stockScan/format";
import { LabState } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDesk, type HoldingReview } from "@/lib/desk/api";
import { formatDateIST } from "@/lib/options";
import type { Holding } from "@/lib/portfolio/reports";

const LEFT_OUT = "The AI's text was left out: a number in it could not be traced to the data.";
const TONE = { "Buy more": "bullish", Keep: "neutral", Sell: "bearish" } as const;

function Details({ r }: { r: HoldingReview }) {
  return (
    <div className="space-y-3 pt-2">
      <p className="text-body-sm">
        <b>Results:</b> {r.results || LEFT_OUT}
      </p>
      {r.quarters.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              {["Quarter to", "Sales, ₹ cr", "on last year", "Profit, ₹ cr", "on last year"].map((h, i) => (
                <TableHead key={i} className={i ? "text-right" : undefined}>
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {r.quarters.map((q) => (
              <TableRow key={q.ends}>
                <TableCell>{formatDateIST(q.ends)}</TableCell>
                {[q.sales, q.sales_growth, q.profit, q.profit_growth].map((v, i) => (
                  <TableCell key={i} className="text-right font-num tabular-nums">
                    {i % 2 && v !== null && v !== undefined ? `${v > 0 ? "+" : ""}${num(v, 1)}%` : num(v ?? null, 0)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : null}
      <p className="text-body-sm">
        <b>News:</b> {r.news || LEFT_OUT}
      </p>
      {r.headlines.length ? (
        <ul className="space-y-1 text-body-sm">
          {r.headlines.map((h) => (
            <li key={h.link}>
              <span className="text-muted-foreground">{formatDateIST(h.day)}</span>{" "}
              <a href={/^https:\/\//.test(h.link) ? h.link : undefined} target="_blank" rel="noopener noreferrer" className="hover:underline">
                {h.title}
              </a>{" "}
              <span className="text-muted-foreground">{h.source}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        <Points title="For it" items={r.for_it} />
        <Points title="Against it" items={r.against} />
      </div>
      {r.watch ? (
        <p className="text-body-sm">
          <b>Would change this:</b> {r.watch}
        </p>
      ) : null}
      <p className="text-body-sm text-muted-foreground">
        Reviewed {formatDateIST(r.time * 1000)}, kept for a week.{r.dropped ? ` ${r.dropped} sentence${r.dropped === 1 ? " was" : "s were"} left out because a number could not be traced to the data.` : ""}
      </p>
    </div>
  );
}

function Row({ h, asked, onAsk, onDone }: { h: Holding; asked: boolean; onAsk: () => void; onDone: () => void }) {
  const q = useDesk<HoldingReview>("ai/holding", { sym: h.symbol }, { enabled: asked, keep: true });
  const r = q.data;
  const settled = asked && !q.isFetching && (!!r || !!q.error);
  useEffect(() => {
    if (settled) onDone();
    // Only when this answer arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);
  return (
    <li className="space-y-1 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <b className="w-28">{h.symbol}</b>
        {r ? <Badge variant={TONE[r.verdict]}>{r.verdict}</Badge> : null}
        <span className="min-w-0 flex-1 text-body-sm">{r?.summary}</span>
        {r ? null : (
          <Button size="sm" variant="outline" disabled={q.isFetching} aria-label={`Review ${h.symbol}`} onClick={() => (asked ? void q.refetch() : onAsk())}>
            {q.isFetching ? "Reading…" : "Review"}
          </Button>
        )}
      </div>
      {q.error && !q.isFetching ? <LabState label={`Review of ${h.symbol}`} error={q.error} /> : null}
      {r ? (
        <details>
          <summary className="cursor-pointer text-body-sm text-primary-ink">Results, news and reasons</summary>
          <Details r={r} />
        </details>
      ) : null}
    </li>
  );
}

export function AiTab({ holdings }: { holdings: Holding[] }) {
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [all, setAll] = useState(false);
  const ask = (symbol: string) => setAsked((s) => new Set(s).add(symbol));
  // One after the other: the model's free plan allows few requests a minute.
  const next = all && asked.size === done.size ? holdings.find((h) => !asked.has(h.symbol))?.symbol : undefined;
  useEffect(() => {
    if (next) ask(next);
  }, [next]);
  const running = all && done.size < holdings.length;
  return (
    <Panel
      title="Buy more, keep or sell"
      subtitle="An AI reads each company's results, its headlines of 60 days and the price trend. Only the stock's symbol is sent, not your shares or prices."
      actions={
        <Button size="sm" disabled={!holdings.length} onClick={() => setAll(!running)}>
          {running ? `Stop, ${done.size} of ${holdings.length} done` : "Review all"}
        </Button>
      }
    >
      <ul className="divide-y divide-separator" aria-label="Reviews">
        {holdings.map((h) => (
          <Row key={h.symbol} h={h} asked={asked.has(h.symbol)} onAsk={() => ask(h.symbol)} onDone={() => setDone((s) => new Set(s).add(h.symbol))} />
        ))}
      </ul>
      <p className="mt-2 text-body-sm text-muted-foreground">An AI opinion for learning, not investment advice. Its verdicts have not been tested against later prices. It does not know your tax: see the Tax tab before you sell.</p>
    </Panel>
  );
}
