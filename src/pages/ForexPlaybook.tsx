/** The ICT and SMC playbook on forex: what to trade now, which patterns are still forming, and how the setups did so far. */
import { useState } from "react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { FxChartDialog, type FxOpen } from "@/components/desk/FxChartDialog";
import { PROBLEMS, verdict } from "@/components/desk/record";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { FavStar } from "@/components/desk/FxPick";
import { LotsField, LotsText, StrengthNote, StrengthText, directions, riskText } from "@/components/desk/SizeCells";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, toneOf } from "@/components/stockScan/format";
import { Disclaimer } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel, TextLink } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useDesk, type PlayIdea, type PlayTable, type Playbook } from "@/lib/desk/api";
import { useLots } from "@/lib/desk/lots";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { cn } from "@/lib/utils";

const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";
const time = (sec: number) => formatTimeIST(sec * 1000);
const signedR = (v: number | null) => (v === null ? num(null) : `${v > 0 ? "+" : ""}${num(v)}R`);
type Checks = "full" | "trend";

const orderOf = (s: PlayIdea) => (s.status === "OPEN" ? "Entry reached" : s.order === "limit" ? `Limit until ${time(s.ends!)}` : "At market now");
const message = (s: PlayIdea, lots: number) =>
  [
    `${s.side > 0 ? "Buy" : "Sell"}${s.order === "limit" ? " limit" : ""} ${s.entry.toFixed(s.digits)}, stop ${s.stop.toFixed(s.digits)} (${num(s.pips, 1)} pips)`,
    `Half out at ${s.tp1.toFixed(s.digits)}, the rest at ${s.tp2.toFixed(s.digits)} (${num(s.rr, 1)}R)`,
    `${s.strength.word} signal (${directions(s.strength)}): ${riskText(lots, s.pips, s.pip_usd)}`,
    `Why: ${s.why}`,
    ...(s.news ? [`Stand aside: US news at ${formatTimeIST(s.news.at)} (${s.news.title})`] : []),
  ].join("\n");

export default function ForexPlaybook() {
  useDocumentTitle("Forex playbook");
  const q = useDesk<Playbook>("playbook", undefined, { every: (d) => (d?.busy ? 5000 : 60_000) });
  const [checks, setChecks] = useState<Checks>("full");
  const lots = useLots();
  const d = q.data;
  const t = useDesk<PlayTable>("playbook/table", { checks }, { enabled: !!d?.checked });
  const [open, setOpen] = useState<FxOpen | null>(null);
  const names = t.data?.rows.map((r) => r.strat) ?? [];
  const count = (s: string) => Object.values(d?.states ?? {}).filter((x) => x === s).length;
  const pair = (sym: string, strat: string) => (
    <button type="button" onClick={() => setOpen({ sym, tf: "5m", strat })} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
      {sym}
    </button>
  );
  const side = (v: 1 | -1) => <b className={v > 0 ? "text-bullish" : "text-bearish"}>{v > 0 ? "Buy" : "Sell"}</b>;
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Forex playbook"
        description="Eight ICT and SMC setups, two of our own (intraday gap, key level reversal) and four entries after a sweep at a 4-hour or daily level on 30 pairs, checked after each closed 5-minute candle, with the trade each one suggests."
        source={<Badge variant="info">MetaTrader 5 candles</Badge>}
      />
      <LabState label="Forex playbook" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d ? (
        <>
          {d.problem ? <p className="text-body-sm text-warning">{PROBLEMS[d.problem] ?? d.problem}</p> : null}
          <Panel
            title="Trade suggestions"
            actions={<LotsField />}
            note={d.last ? `Candles up to ${formatDateIST(new Date(d.last * 1000))}, ${time(d.last + 300)}. ${count("Uptrend")} pairs may be bought, ${count("Downtrend")} sold, ${count("Range")} move sideways` : undefined}
          >
            {d.busy && !d.checked ? (
              <p role="status" className="text-body-sm text-muted-foreground">
                Copying 5-minute candles, {d.done} of {d.of} pairs. The first time takes about a minute.
              </p>
            ) : d.ready.length ? (
              <ScrollRegion label="Trade suggestions">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-3">Pair</TableHead>
                      <TableHead className="px-3">Setup</TableHead>
                      <TableHead className="px-3">Order</TableHead>
                      <TableHead className="px-3 text-right">Entry</TableHead>
                      <TableHead className="px-3 text-right">Stop</TableHead>
                      <TableHead className="px-3 text-right">Half out</TableHead>
                      <TableHead className="px-3 text-right">Rest out</TableHead>
                      <TableHead className="px-3">Strength</TableHead>
                      <TableHead className="px-3 text-right">Lots</TableHead>
                      <TableHead className="px-3">
                        <span className="sr-only">Publish</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {d.ready.map((s) => (
                      <TableRow key={`${s.sym}-${s.strat}-${s.side}-${s.at}`}>
                        <TableCell className="whitespace-nowrap px-3">
                          <FavStar sym={s.sym} /> {pair(s.sym, s.strat)} {side(s.side)}
                        </TableCell>
                        <TableCell className="min-w-56 whitespace-normal px-3 text-body-sm">
                          <b>{s.strat}</b>
                          <span className="block text-muted-foreground">{s.why}</span>
                          {s.news ? (
                            <span className="block text-warning">
                              Stand aside: US news at {formatTimeIST(s.news.at)} ({s.news.title})
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-3 text-body-sm">
                          {orderOf(s)}
                          <span className="block text-muted-foreground">{s.status === "OPEN" ? `${s.half ? "half out, " : ""}now ${signedR(s.R)}` : `found ${time(s.at)}`}</span>
                        </TableCell>
                        <TableCell className={cell}>{s.entry.toFixed(s.digits)}</TableCell>
                        <TableCell className={`${cell} text-bearish`}>
                          {s.stop.toFixed(s.digits)}
                          <span className="block text-body-sm text-muted-foreground">{num(s.pips, 1)} pips</span>
                        </TableCell>
                        <TableCell className={`${cell} text-bullish`}>{s.tp1.toFixed(s.digits)}</TableCell>
                        <TableCell className={`${cell} text-bullish`}>
                          {s.tp2.toFixed(s.digits)}
                          <span className="block text-body-sm text-muted-foreground">{num(s.rr, 1)}R</span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap px-3">
                          <StrengthText s={s.strength} />
                        </TableCell>
                        <TableCell className={cell}>
                          <LotsText pips={s.pips} rr={s.rr} pip_usd={s.pip_usd} />
                        </TableCell>
                        <TableCell className="px-3 text-right">
                          <PublishButton compact title={`${s.sym}: ${s.strat}`} text={message(s, lots)} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollRegion>
            ) : (
              <p className="text-body-sm text-muted-foreground">No setup is complete on any of the {d.checked} pairs. With the full checklist, expect two or three a week.</p>
            )}
            <p className="mt-2 text-body-sm text-muted-foreground">
              New ones go to Telegram while the app runs and MetaTrader is open; <TextLink to="/alerts?tab=notifications">choose the bot in Alerts</TextLink>. Take one trade per session and never widen the stop.
            </p>
            <StrengthNote />
          </Panel>
          {d.forming.length ? (
            <Panel title="Still forming" note="Nothing to trade yet">
              <ul className="divide-y divide-separator">
                {d.forming.map((f) => (
                  <li key={`${f.sym}-${f.strat}-${f.side}`} className="flex flex-wrap items-baseline gap-x-3 py-2 text-body-sm">
                    <span>
                      {pair(f.sym, f.strat)} {side(f.side)}
                    </span>
                    <b>{f.strat}</b>
                    <span className="text-muted-foreground">
                      {f.what}, until {time(f.ends)}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
          <Panel
            title="How the setups did"
            note={t.data ? `${t.data.pairs} pairs since ${formatDateIST(new Date(t.data.from * 1000))}, recorded spread paid` : undefined}
            actions={
              <Segmented<Checks>
                ariaLabel="Which checks"
                size="md"
                value={checks}
                onChange={setChecks}
                options={[
                  { value: "full", label: "Full checklist" },
                  { value: "trend", label: "1H trend only" },
                ]}
              />
            }
          >
            <LabState label="Results" error={t.data ? null : t.error} loading={t.isPending && !!d.checked} onRetry={() => void t.refetch()} />
            {t.data ? (
              <ScrollRegion label="Results of the setups">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="px-3">Setup</TableHead>
                      <TableHead className="px-3 text-right">Trades</TableHead>
                      <TableHead className="px-3 text-right">Won</TableHead>
                      <TableHead className="px-3 text-right">Average</TableHead>
                      <TableHead className="px-3 text-right">Total</TableHead>
                      <TableHead className="px-3 text-right">First, second half</TableHead>
                      <TableHead className="px-3">Verdict</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {t.data.rows.map((r) => {
                      const [word, tone] = verdict(r);
                      return (
                        <TableRow key={r.strat}>
                          <TableCell className="min-w-72 whitespace-normal px-3">
                            <TextLink to={`/forex-backtest?strategy=${encodeURIComponent(r.strat)}`}>{r.strat}</TextLink>
                            <span className="block text-body-sm text-muted-foreground">{r.logic}</span>
                          </TableCell>
                          <TableCell className={cell}>{r.summary.n}</TableCell>
                          <TableCell className={cell}>{r.summary.win === null ? num(null) : `${num(r.summary.win, 0)}%`}</TableCell>
                          <TableCell className={cn(cell, toneOf(r.summary.avgR))}>{signedR(r.summary.avgR)}</TableCell>
                          <TableCell className={cn(cell, toneOf(r.summary.totR))}>{signedR(r.summary.totR)}</TableCell>
                          <TableCell className={cell}>
                            {signedR(r.first)}, {signedR(r.second)}
                          </TableCell>
                          <TableCell className="px-3">
                            <Badge variant={tone}>{word}</Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </ScrollRegion>
            ) : null}
            <p className="mt-2 max-w-[90ch] text-body-sm text-muted-foreground">
              The rules are written for buying; selling is the same upside down. 1R is the distance from entry to stop. The full checklist wants the daily, 4-hour and 1-hour trend to agree and an entry in the right half of the 1-hour swing; suggestions and alerts use it. “1H trend only” drops all but the 1-hour trend, which gives more trades to judge by. Past US news is not taken out, because there is no history of it here.
            </p>
          </Panel>
        </>
      ) : null}
      <FxChartDialog open={open} strategies={names} onClose={() => setOpen(null)} />
      <SentAlerts />
      <Disclaimer />
    </div>
  );
}
