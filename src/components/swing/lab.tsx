/** The parts of the Swing lab beside its record: the market filter, the radar and the kinds of stock. */
import { useState, type ReactNode } from "react";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { Segmented } from "@/components/strategy/Segmented";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import type { SwingLab } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import { ChartLink, ROW_LINK } from "./ChartPopup";
import { Figures } from "./Figures";
import { Meter, Panel, Pct } from "./parts";
import { kindEnds, waiting } from "./radar";

const NUM = "whitespace-nowrap text-right font-num tabular-nums";
const day = (t: number | undefined) => (t ? formatDateIST(t * 1000) : num(null));
type Live = NonNullable<SwingLab["live"]>;

/** Whether the system may buy today. It decides how to read every tab, so it stays above them. */
export function MarketFilter({ live }: { live: SwingLab["live"] }) {
  if (!live) return <p className="text-body-sm text-muted-foreground">The engine is scanning the stocks. This takes about a minute after it starts.</p>;
  return (
    <div data-tour="market-filter" className={cn("flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-md px-3 py-2 text-body-sm", live.mkt_up ? "bg-wash-profit" : "bg-wash-loss")}>
      <p className={cn("text-headline", live.mkt_up ? "text-bullish" : "text-bearish")}>{live.mkt_up ? "Market filter on: new buys allowed" : "Market filter off: no new buys"}</p>
      <p className="font-num tabular-nums">
        NIFTY {num(live.nifty, 1)}, 200-day average {num(live.nifty_200, 1)} (<Pct v={(live.nifty / live.nifty_200 - 1) * 100} d={1} />)
      </p>
      <p>
        {live.day ? `Close of ${formatDateIST(live.day)}, ${live.checked} of ${live.of} stocks. ` : ""}Scanned {formatDateIST(live.time * 1000)}, {formatTimeIST(live.time * 1000)}
        {live.live_at ? `. Live prices checked ${formatDateIST(live.live_at * 1000)}, ${formatTimeIST(live.live_at * 1000)}` : null}
      </p>
    </div>
  );
}

/** A table of stocks; the first heading is on the left, those in `left` too. Every row opens its chart with the past trades. */
function StockTable({ label, heads, left = [], empty, children }: { label: string; heads: string[]; left?: string[]; empty: string; children: ReactNode[] }) {
  if (!children.length) return <p className="text-body text-muted-foreground">{empty}</p>;
  return (
    <ScrollRegion label={label} className="max-h-[70vh]">
      <Table className="[&_:is(td,th)]:px-2.5">
        <TableHeader>
          <TableRow>
            {heads.map((h, i) => (
              <TableHead key={h} className={cn("whitespace-nowrap", i > 0 && !left.includes(h) && "text-right")}>
                {h}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>{children}</TableBody>
      </Table>
    </ScrollRegion>
  );
}

const Stock = ({ sym, sector }: { sym: string; sector?: string }) => (
  <TableCell>
    <ChartLink symbol={sym} trades className={ROW_LINK} />
    {sector ? <span className="block text-body-sm text-muted-foreground">{sector}</span> : null}
  </TableCell>
);

function WaitingStocks({ live }: { live: Live | null }) {
  const rows = (live?.forming ?? []).map((x) => ({ x, ...waiting(x) })).sort((a, b) => a.dist - b.dist);
  const far = Math.max(5, ...rows.map((r) => r.dist));
  return (
    <StockTable
      label="Stocks waiting for the trigger"
      heads={["Stock", "State", "Price", "Buy above", "To the trigger", "Stop", "Target", "Risk", "Against NIFTY"]}
      left={["State"]}
      empty={live ? "No stock has a ready base right now. In a weak market few stocks hold near their highs." : "Scanning the stocks."}
    >
      {rows.map(({ x, tag, note, now, dist, reward }) => (
        <TableRow key={x.sym} className="relative">
          <Stock sym={x.sym} />
          <TableCell className="whitespace-nowrap">
            <Badge variant={tag[1]}>{tag[0]}</Badge>
            {note ? <span className="block pt-0.5 text-body-sm text-muted-foreground">{note}</span> : null}
          </TableCell>
          <TableCell className={NUM}>
            {num(now)}
            {x.now === undefined ? <span className="block text-body-sm text-muted-foreground">last close</span> : null}
          </TableCell>
          <TableCell className={cn(NUM, "font-medium")}>{num(x.trigger)}</TableCell>
          <TableCell className={NUM}>
            {dist < 0 ? `${num(-dist)}% above` : `${num(dist)}% to go`}
            <div className="ml-auto mt-1 w-24">
              <Meter value={Math.max(4, 100 - (dist / far) * 100)} label={dist < 0 ? "Above its trigger" : `${num(dist)}% away from its trigger`} />
            </div>
          </TableCell>
          <TableCell className={NUM}>{num(x.stop)}</TableCell>
          <TableCell className={NUM}>
            {num(x.target)}
            <span className="block text-body-sm text-muted-foreground">{num(reward, 0)}× the risk</span>
          </TableCell>
          <TableCell className={NUM}>{num(x.risk_pct)}%</TableCell>
          <TableCell className={NUM}>
            <Pct v={x.rs63} d={1} />
          </TableCell>
        </TableRow>
      ))}
    </StockTable>
  );
}

/** Where the price stands between the stop, on the left, and the target. */
function Track({ stop, target, entry, now }: { stop: number; target: number | null; entry: number; now: number }) {
  if (!target) return <>{num(stop)}</>;
  const at = (v: number) => `${Math.max(0, Math.min(100, ((v - stop) / (target - stop)) * 100))}%`;
  return (
    <div className="ml-auto w-44">
      <div className="relative h-1.5 rounded-pill bg-muted" role="img" aria-label={`Price ${num(now)} between stop ${num(stop)} and target ${num(target)}, entry ${num(entry)}`}>
        <span className="absolute inset-y-0 w-px bg-muted-foreground" style={{ left: at(entry) }} />
        <span className={cn("absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-pill", now >= entry ? "bg-bullish" : "bg-bearish")} style={{ left: at(now) }} />
      </div>
      <p className="mt-1 flex justify-between text-body-sm text-muted-foreground">
        <span>{num(stop)}</span>
        <span>{num(target)}</span>
      </p>
    </div>
  );
}

function Triggered({ live }: { live: Live | null }) {
  return (
    <StockTable label="Triggered stocks" heads={["Stock", "Buy near", "Price", "Stop", "Target", "Against NIFTY"]} empty="Nothing triggered at the last close.">
      {(live?.signals ?? []).map((x) => (
        <TableRow key={x.sym} className="relative">
          <Stock sym={x.sym} />
          <TableCell className={cn(NUM, "font-medium")}>{num(x.p_in)}</TableCell>
          <TableCell className={NUM}>{num(x.now)}</TableCell>
          <TableCell className={NUM}>{num(x.stop)}</TableCell>
          <TableCell className={NUM}>{num(x.target)}</TableCell>
          <TableCell className={NUM}>
            <Pct v={x.rs63} d={1} />
          </TableCell>
        </TableRow>
      ))}
    </StockTable>
  );
}

function OpenTrades({ live }: { live: Live | null }) {
  return (
    <StockTable label="Open trades" heads={["Stock", "State", "Since", "Entry", "Price", "Result", "Stop to target"]} left={["State"]} empty="No trade is open. With the market filter off the system is in cash.">
      {(live?.open ?? []).map((x) => {
        const now = x.now ?? x.p_out ?? x.p_in;
        const atStop = x.now !== undefined && x.now <= x.stop;
        const atTarget = x.now !== undefined && !!x.target && x.now >= x.target;
        return (
          <TableRow key={`${x.sym}-${x.t_in}`} className="relative">
            <Stock sym={x.sym} />
            <TableCell>
              <Badge variant={atStop ? "warning" : atTarget ? "bullish" : "neutral"}>{atStop ? "At stop" : atTarget ? "At target" : "Open"}</Badge>
            </TableCell>
            <TableCell className={NUM}>{day(x.t_in)}</TableCell>
            <TableCell className={NUM}>{num(x.p_in)}</TableCell>
            <TableCell className={NUM}>
              {num(now)}
              {x.now === undefined ? <span className="block text-body-sm text-muted-foreground">last close</span> : null}
            </TableCell>
            <TableCell className={cn(NUM, "font-medium")}>
              <Pct v={(now / x.p_in - 1) * 100} d={1} />
            </TableCell>
            <TableCell className={NUM}>
              <Track stop={x.stop} target={x.target} entry={x.p_in} now={now} />
            </TableCell>
          </TableRow>
        );
      })}
    </StockTable>
  );
}

function ClosedTrades({ live }: { live: Live | null }) {
  return (
    <StockTable label="Closed trades" heads={["Stock", "In", "Out", "Entry", "Exit", "Result", "Times the risk"]} empty="No trade was closed in the last two weeks.">
      {(live?.recent ?? []).map((x) => (
        <TableRow key={`${x.sym}-${x.t_in}`} className="relative">
          <Stock sym={x.sym} />
          <TableCell className={NUM}>{day(x.t_in)}</TableCell>
          <TableCell className={NUM}>{day(x.t_out)}</TableCell>
          <TableCell className={NUM}>{num(x.p_in)}</TableCell>
          <TableCell className={NUM}>{num(x.p_out)}</TableCell>
          <TableCell className={cn(NUM, "font-medium")}>
            <Pct v={x.pct} />
          </TableCell>
          <TableCell className={NUM}>{num(x.R)}R</TableCell>
        </TableRow>
      ))}
    </StockTable>
  );
}

function BestStocks({ rows }: { rows: SwingLab["best_stocks"] }) {
  const best = Math.max(1, ...rows.map((x) => x.avg));
  return (
    <StockTable label="Stocks where it worked best" heads={["Stock", "Trades", "Won", "Average a trade", "All trades together"]} empty="None yet.">
      {rows.map((x) => (
        <TableRow key={x.sym} className="relative">
          <Stock sym={x.sym} sector={x.sector} />
          <TableCell className={NUM}>{x.n}</TableCell>
          <TableCell className={NUM}>{num(x.win, 1)}%</TableCell>
          <TableCell className={NUM}>
            <Pct v={x.avg} className="font-medium" />
            <div className="ml-auto mt-1 w-24">
              <Meter value={(x.avg / best) * 100} label={`${x.avg}% a trade`} tone="bg-bullish" />
            </div>
          </TableCell>
          <TableCell className={NUM}>
            <Pct v={x.tot} />
          </TableCell>
        </TableRow>
      ))}
    </StockTable>
  );
}

const NOTES = {
  waiting: "Uptrend, near the 52-week high, tight 10-day base. A close above the trigger on 1.3× the usual volume is the entry.",
  triggered: "Fired at the last close: buy at the next open.",
  open: "Trades the system still holds. The mark on the bar is the entry, the dot is the price.",
  closed: "Trades of the last two weeks that ended.",
  best: "The system's own trades, 4 or more each, average after costs. Few trades each: a list to watch, not a promise.",
} as const;

export function Radar({ d }: { d: SwingLab }) {
  const [view, setView] = useState<keyof typeof NOTES>("waiting");
  const { live } = d;
  const count = (list?: readonly unknown[]) => (live ? ` ${list?.length ?? 0}` : "");
  return (
    <Panel title="Stocks in radar" note="Compared with live prices every minute of market hours. Click a stock for its chart">
      <div className="max-w-full overflow-x-auto pb-0.5">
        <Segmented
          size="md"
          ariaLabel="Radar list"
          itemClassName="min-w-fit"
          value={view}
          onChange={setView}
          options={[
            { value: "waiting", label: `Waiting for the trigger${count(live?.forming)}` },
            { value: "triggered", label: `Triggered${count(live?.signals)}` },
            { value: "open", label: `Open trades${count(live?.open)}` },
            { value: "closed", label: `Just closed${count(live?.recent)}` },
            { value: "best", label: `Worked best ${d.best_stocks.length}` },
          ]}
        />
      </div>
      <p className="my-3 max-w-[100ch] text-body-sm text-muted-foreground">
        {NOTES[view]}
        {live && !live.mkt_up && (view === "waiting" || view === "triggered") ? <span className="text-bearish"> The market filter is off, so the system buys none of them today.</span> : null}
      </p>
      {view === "waiting" ? <WaitingStocks live={live} /> : view === "triggered" ? <Triggered live={live} /> : view === "open" ? <OpenTrades live={live} /> : view === "closed" ? <ClosedTrades live={live} /> : <BestStocks rows={d.best_stocks} />}
    </Panel>
  );
}

export function Kinds({ profile }: { profile: SwingLab["profile"] }) {
  const ends = kindEnds(profile);
  return (
    <Panel title="What kind of stocks it works in" note="Average result of the system's own trades, after costs">
      {ends.length ? (
        <Figures
          className="sm:grid sm:grid-cols-3 sm:gap-x-8 xl:grid-cols-5"
          items={ends.map(({ title, best, worst }) => ({
            label: title,
            value: best.k,
            hint: (
              <>
                best, <Pct v={best.avg} />. Worst: {worst.k}, <Pct v={worst.avg} />
              </>
            ),
          }))}
        />
      ) : null}
      <div className="mt-6 gap-x-10 lg:columns-2">
        {Object.entries(profile).map(([title, rows]) => {
          const max = Math.max(1, ...rows.map((r) => Math.abs(r.avg)));
          return (
            <section key={title} className="mb-6 break-inside-avoid">
              <h3 className="mb-1.5 text-headline">{title}</h3>
              <ul className="flex flex-col gap-1.5">
                {rows.map((r) => (
                  <li key={r.k} className="grid grid-cols-[minmax(0,1fr)_4rem_4.5rem] items-center gap-x-3 text-body sm:grid-cols-[minmax(0,1fr)_7rem_4.5rem_9rem]">
                    <span>{r.k}</span>
                    <Meter value={(Math.abs(r.avg) / max) * 100} label={`${r.k}: ${r.avg}% a trade`} tone={r.avg >= 0 ? "bg-bullish" : "bg-bearish"} />
                    <Pct v={r.avg} className="text-right" />
                    <span className="text-body-sm text-muted-foreground max-sm:col-span-3 sm:text-right">
                      {num(r.n, 0)} trades, {num(r.win, 0)}% won
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
      <p className="mt-4 max-w-[100ch] text-body-sm text-muted-foreground">
        The least traded stocks look best on paper, but real orders there fill worse than this test assumes: prefer ₹10 crore or more traded a day. Company sizes are today&apos;s, so a winner may have grown into its group.
      </p>
    </Panel>
  );
}
