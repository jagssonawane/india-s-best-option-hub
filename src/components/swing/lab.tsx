/** The parts of the Swing lab under its results: the market filter, the radar and the kinds of stock. */
import { Fragment, useState, type ReactNode } from "react";
import { num } from "@/components/stockScan/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import type { SwingLab } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import { ChartLink, ROW_LINK } from "./ChartPopup";
import { Meter, Panel, Pct } from "./parts";
import { kindEnds, signed, waiting } from "./radar";

const day = (t: number | undefined) => (t ? formatDateIST(t * 1000) : "–");

export function MarketFilter({ live }: { live: SwingLab["live"] }) {
  if (!live) return <p className="text-body-sm text-muted-foreground">The engine is scanning the stocks. This takes about a minute after it starts.</p>;
  return (
    <div className={cn("space-y-0.5 rounded-md p-3 text-body-sm", live.mkt_up ? "bg-wash-profit" : "bg-wash-loss")}>
      <p className={cn("text-headline", live.mkt_up ? "text-bullish" : "text-bearish")}>{live.mkt_up ? "Market filter on: new buys allowed" : "Market filter off: no new buys"}</p>
      <p className="font-num tabular-nums">
        NIFTY {num(live.nifty, 1)}, 200-day average {num(live.nifty_200, 1)} (<Pct v={(live.nifty / live.nifty_200 - 1) * 100} d={1} />)
      </p>
      <p>
        {live.day ? `Close of ${formatDateIST(live.day)}, ${live.checked} of ${live.of} stocks` : `Scanned ${formatDateIST(live.time * 1000)}, ${formatTimeIST(live.time * 1000)}`}
        {live.live_at ? `; live prices checked ${formatDateIST(live.live_at * 1000)}, ${formatTimeIST(live.live_at * 1000)}` : null}
      </p>
    </div>
  );
}

interface Row {
  sym: string;
  key: string;
  tag?: [string, "info" | "bullish" | "warning" | "neutral"];
  /** The market filter forbids this buy today. */
  blocked?: boolean;
  beside?: string;
  right: ReactNode;
  detail: string;
  meter?: ReactNode;
}

/** One card of the radar: every stock opens its chart with the past trades and today's setup drawn. */
function List({ title, count, note, rows, empty }: { title: string; count: string; note: string; rows: Row[]; empty: string }) {
  return (
    <Panel title={title} note={count}>
      <p className="mb-2 text-body-sm text-muted-foreground">{note}</p>
      {rows.length ? (
        <ul className="max-h-[420px] divide-y divide-separator overflow-y-auto pr-2" aria-label={title}>
          {rows.map((r) => (
            <li key={r.key} className="relative space-y-1 rounded-md px-1.5 py-2 text-body-sm hover:bg-wash-info">
              <p className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <ChartLink symbol={r.sym} trades className={ROW_LINK} />
                  {r.tag ? <Badge variant={r.tag[1]}>{r.tag[0]}</Badge> : null}
                  {r.blocked ? <Badge variant="bearish">Filter off</Badge> : null}
                  {r.beside ? <span className="truncate text-muted-foreground">{r.beside}</span> : null}
                </span>
                <b className="shrink-0 font-num tabular-nums">{r.right}</b>
              </p>
              <p className="font-num tabular-nums text-muted-foreground">{r.detail}</p>
              {r.meter}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted-foreground">{empty}</p>
      )}
    </Panel>
  );
}

export function Radar({ d }: { d: SwingLab }) {
  const live = d.live;
  const forming = (live?.forming ?? []).map((x) => ({ x, ...waiting(x) })).sort((a, b) => a.dist - b.dist);
  const far = Math.max(5, ...forming.map((f) => f.dist));
  const best = Math.max(1, ...d.best_stocks.map((x) => x.avg));
  return (
    <div className="grid items-start gap-3 lg:grid-cols-3">
      <List
        title="Setup ready, waiting for the trigger"
        count={live ? String(live.forming.length) : "scanning"}
        note="Uptrend, near the 52-week high, tight 10-day base. A close above the trigger on 1.3× the usual volume is the entry."
        rows={forming.map(({ x, row, dist }) => ({
          ...row,
          sym: x.sym,
          key: x.sym,
          blocked: !live?.mkt_up,
          right: `buy > ₹${num(x.trigger)}`,
          meter: <Meter value={Math.max(4, 100 - (dist / far) * 100)} label={dist < 0 ? "Above its trigger" : `${num(dist)}% away from its trigger`} />,
        }))}
        empty={live ? "No stock has a ready base right now. In a weak market few stocks hold near their highs." : "Scanning the stocks."}
      />
      <List
        title="Triggered and open trades"
        count={live ? `${live.signals.length} triggered · ${live.open.length} open` : "scanning"}
        note="Fired at the last close (buy at the next open), trades running, and trades of the last two weeks."
        rows={[
          ...(live?.signals ?? []).map((x): Row => ({
            sym: x.sym,
            key: x.sym,
            tag: ["Triggered", "info"],
            blocked: !live?.mkt_up,
            right: `buy ~₹${num(x.p_in)}`,
            detail: `at the next open${x.now === undefined ? "" : ` · now ₹${num(x.now)}`} · SL ₹${num(x.stop)} · T ₹${num(x.target)} · strength vs NIFTY ${signed(x.rs63)}`,
          })),
          ...(live?.open ?? []).map((x): Row => ({
            sym: x.sym,
            key: `${x.sym}-${x.t_in}`,
            tag: x.now !== undefined && x.now <= x.stop ? ["At stop", "warning"] : x.now !== undefined && x.target && x.now >= x.target ? ["At target", "bullish"] : ["Open", "bullish"],
            right: <Pct v={((x.now ?? x.p_out ?? NaN) / x.p_in - 1) * 100} d={1} />,
            detail: `since ${day(x.t_in)} · in ₹${num(x.p_in)} · ${x.now === undefined ? "close" : "now"} ₹${num(x.now ?? x.p_out)} · SL ₹${num(x.stop)} · T ₹${num(x.target)}`,
          })),
          ...(live?.recent ?? []).map((x): Row => ({
            sym: x.sym,
            key: `${x.sym}-${x.t_in}-closed`,
            tag: ["Closed", "neutral"],
            right: <Pct v={x.pct} />,
            detail: `${day(x.t_in)} → ${day(x.t_out)} · ₹${num(x.p_in)} → ₹${num(x.p_out)} · ${signed(x.R, "R")}`,
          })),
        ]}
        empty="Nothing triggered or open. With the market filter off the system is in cash."
      />
      <List
        title="Stocks where it worked best"
        count={String(d.best_stocks.length)}
        note="The system's own trades, 4 or more each, average net a trade. Few trades each: a list to watch, not a promise."
        rows={d.best_stocks.map((x) => ({
          sym: x.sym,
          key: x.sym,
          beside: x.sector,
          right: (
            <>
              <Pct v={x.avg} /> a trade
            </>
          ),
          detail: `${x.n} trades · ${num(x.win, 1)}% won · total ${signed(x.tot, "%")}`,
          meter: <Meter value={(x.avg / best) * 100} label={`${x.avg}% a trade`} tone="bg-bullish" />,
        }))}
        empty="None yet."
      />
    </div>
  );
}

/** Kinds shown before "Show all", as in Market Lab. */
const TOP = 8;

export function Kinds({ profile }: { profile: SwingLab["profile"] }) {
  const [all, setAll] = useState(false);
  const ends = kindEnds(profile);
  return (
    <>
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {Object.entries(profile).map(([title, rows]) => {
          const max = Math.max(1, ...rows.map((r) => Math.abs(r.avg)));
          return (
            <Panel key={title} title={title}>
              <ul className="space-y-2 text-body-sm">
                  {rows.slice(0, all ? undefined : TOP).map((r) => (
                    <li key={r.k}>
                      <p className="flex justify-between gap-2">
                        <span>{r.k}</span>
                        <Pct v={r.avg} />
                      </p>
                      <Meter value={(Math.abs(r.avg) / max) * 100} label={`${r.k}: ${r.avg}% a trade`} tone={r.avg >= 0 ? "bg-bullish" : "bg-bearish"} />
                      <p className="text-muted-foreground">
                        {num(r.n, 0)} trades · {r.win}% won
                      </p>
                    </li>
                  ))}
              </ul>
              {rows.length > TOP ? (
                <Button variant="ghost" size="sm" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
                  {all ? "Show fewer" : `Show all ${rows.length}`}
                </Button>
              ) : null}
            </Panel>
          );
        })}
      </div>
      <p className="max-w-[110ch] text-body-sm text-muted-foreground">
        {ends.length ? (
          <>
            <b className="text-foreground">Stock selection, in short:</b> best and worst of each kind, average net a trade.{" "}
            {ends.map(({ title, best, worst }) => (
              <Fragment key={title}>
                {title}: {best.k} <Pct v={best.avg} />, {worst.k} <Pct v={worst.avg} />.{" "}
              </Fragment>
            ))}
          </>
        ) : null}
        The least traded stocks look best on paper, but real orders there fill worse than this test assumes: prefer ₹10 crore or more traded a day. Company sizes are today's, so a winner may have grown into its group.
      </p>
    </>
  );
}
