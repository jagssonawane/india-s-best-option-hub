/** The scan as a board: stocks grouped by what they need from you, and the chosen one's day beside them. Draws candles the scan has loaded already. */
import { useState } from "react";
import { ChartCandlestick, Check, Minus, X } from "lucide-react";
import { RowActions } from "@/components/screener/RowActions";
import { useWidth } from "@/components/swing/useCanvas";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { chartColors } from "@/lib/chartTheme";
import { cn } from "@/lib/utils";
import { clock, strong, type IntradayRow, type IntradayStatus, type ScanCandle } from "../../../server/engine/shared/intradayScan.mjs";
import { SCAN_STATUS, num, pct, rupees, toneOf } from "./format";

const GROUPS: ReadonlyArray<{ title: string; has: readonly IntradayStatus[] }> = [
  { title: "Open signals", has: ["signal"] },
  { title: "Waiting for a signal", has: ["watching", "candidate"] },
  { title: "Finished", has: ["target", "stopped", "closed"] },
  { title: "No trade", has: ["skipped", "invalid", "no_signal"] },
];

const CHECKS = { sector: "Sector", trend: "Trend", room: "Room to R3" } as const;
const [OPEN, CLOSE, H, TOP, FOOT] = [555, 930, 260, 20, 20];
const minuteOf = (time: number) => Math.floor(((time + 19_800) % 86_400) / 60);

interface Level {
  label: string;
  price: number;
  color: string;
}

/** Entry, stop and the scan's own levels, highest first. */
export function levelsOf(r: IntradayRow): Level[] {
  const line = (label: string, price: number | null, color: string) => (price === null ? [] : [{ label, price, color }]);
  return [
    ...(r.scanner === "r1r3"
      ? [...line("R3", r.levels.r3, chartColors.bullish), ...line("R2", r.levels.r2, chartColors.muted)]
      : [...line("S1", r.levels.s1, chartColors.muted), ...line("S2", r.levels.s2, chartColors.bullish)]),
    ...line("Entry", r.entry, chartColors.foreground),
    ...line("Stop", r.stop, chartColors.bearish),
  ].sort((a, b) => b.price - a.price);
}

/** Heights of labels that would cover each other, pushed apart; `ys` ascends. */
export function spread(ys: readonly number[], gap: number, max: number): number[] {
  const out: number[] = [];
  for (const y of ys) out.push(Math.max(y, (out[out.length - 1] ?? -Infinity) + gap));
  for (let i = out.length - 1, limit = max; i >= 0; i--, limit -= gap) out[i] = Math.min(out[i], limit);
  return out;
}

/** The whole session on one axis, so the empty part shows the time that is left. */
function DayChart({ row, bars }: { row: IntradayRow; bars: readonly ScanCandle[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const levels = levelsOf(row);
  const prices = [...bars.flatMap((b) => [b.high, b.low]), ...levels.map((l) => l.price)];
  const [low, high] = [Math.min(...prices), Math.max(...prices)];
  const plot = Math.max(0, width - 116);
  const x = (minute: number) => ((minute - OPEN) / (CLOSE - OPEN)) * plot;
  const y = (v: number) => TOP + (high > low ? (high - v) / (high - low) : 0.5) * (H - TOP - FOOT);
  const step = (5 / (CLOSE - OPEN)) * plot;
  const tags = spread(levels.map((l) => y(l.price)), 14, H - FOOT);
  return (
    <div
      ref={box}
      role="img"
      aria-label={`5-minute candles of ${row.symbol}, last ${num(row.last)}. ${levels.map((l) => `${l.label} ${num(l.price)}`).join(", ")}`}
      style={{ height: H }}
    >
      {plot > 0 ? (
        <svg width={width} height={H} className="block text-label" aria-hidden="true">
          {[600, 660, 720, 780, 840, 900].map((m) => (
            <text key={m} x={x(m)} y={H - 4} textAnchor="middle" fill={chartColors.axis}>
              {clock(m)}
            </text>
          ))}
          {levels.map((l, i) => (
            <g key={l.label}>
              <line x1={0} x2={plot} y1={y(l.price)} y2={y(l.price)} stroke={l.color} strokeDasharray={l.label === "Entry" ? undefined : "4 4"} />
              <text x={plot + 8} y={tags[i] + 4} fill={l.color}>
                {l.label} {num(l.price)}
              </text>
            </g>
          ))}
          {row.signalAt === null ? null : (
            <>
              <line x1={x(row.signalAt)} x2={x(row.signalAt)} y1={TOP - 4} y2={H - FOOT} stroke={chartColors.axis} strokeDasharray="1 3" />
              <text x={x(row.signalAt)} y={11} textAnchor={x(row.signalAt) < 40 ? "start" : plot - x(row.signalAt) < 40 ? "end" : "middle"} fill={chartColors.foreground}>
                Signal {clock(row.signalAt)}
              </text>
            </>
          )}
          {bars.map((b) => {
            const at = x(minuteOf(b.time)) + step / 2;
            const color = b.close >= b.open ? chartColors.bullish : chartColors.bearish;
            return (
              <g key={b.time} stroke={color} fill={color}>
                <title>{`${clock(minuteOf(b.time))}: open ${num(b.open)}, high ${num(b.high)}, low ${num(b.low)}, close ${num(b.close)}`}</title>
                <line x1={at} x2={at} y1={y(b.high)} y2={y(b.low)} />
                <rect x={at - step * 0.35} width={step * 0.7} y={y(Math.max(b.open, b.close))} height={Math.max(1, Math.abs(y(b.open) - y(b.close)))} stroke="none" />
                <rect x={at - step / 2} width={step} y={TOP} height={H - TOP - FOOT} fill="transparent" stroke="none" />
              </g>
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}

function Fact({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className={cn("text-headline", tone)}>{value}</dd>
    </div>
  );
}

function Detail({ row: r, bars, onChart, onReview }: { row: IntradayRow; bars: readonly ScanCandle[]; onChart: () => void; onReview: () => void }) {
  const up = r.scanner === "r1r3";
  const note = [r.note, up && r.status === "signal" && strong(r.checks) ? "Strong: half at R3, then trail." : ""].filter(Boolean).join(" ");
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {note ? <p className="text-body">{note}</p> : null}
      {bars.length ? <DayChart row={r} bars={bars} /> : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {r.endedAt === null ? <Fact label="Last" value={num(r.last)} /> : <Fact label="Exit price" value={num(r.exit)} />}
        <Fact label="Entry" value={num(r.entry)} />
        {up ? <Fact label="Stop" value={num(r.stop)} /> : <Fact label="S1" value={num(r.levels.s1)} />}
        <Fact label={up ? "Target, R3" : "Goal, S2"} value={num(up ? r.levels.r3 : r.levels.s2)} />
        <Fact label="Signal time" value={r.signalAt === null ? num(null) : clock(r.signalAt)} />
        <Fact label="Exit time" value={r.endedAt === null ? num(null) : clock(r.endedAt)} />
        <Fact label="Result" value={pct(r.resultPct)} tone={toneOf(r.resultPct)} />
        <Fact label="Net on ₹10,000" value={typeof r.money?.net === "number" ? rupees(r.money.net) : num(null)} tone={toneOf(r.money?.net)} />
      </dl>
      {r.checks ? (
        <ul aria-label="Checks" className="flex flex-col gap-1.5">
          {(Object.keys(CHECKS) as Array<keyof typeof CHECKS>).map((k) => {
            const [ok, text] = r.checks![k];
            const Icon = ok === null ? Minus : ok ? Check : X;
            return (
              <li key={k} className="flex items-start gap-2 text-body">
                <Icon className={cn("mt-0.5 size-4 shrink-0", ok === null ? "text-muted-foreground" : ok ? "text-bullish" : "text-bearish")} aria-hidden="true" />
                <span>
                  <span className="sr-only">{ok === null ? "Not known" : ok ? "Passed" : "Failed"}: </span>
                  <b className="font-medium">{CHECKS[k]}.</b> {text}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={onChart}>
          <ChartCandlestick data-icon="inline-start" aria-hidden="true" /> Open full chart
        </Button>
        <Button variant="outline" onClick={onReview}>
          Review with AI
        </Button>
        <RowActions symbol={r.symbol} />
      </div>
    </div>
  );
}

export function SignalBoard({
  rows,
  barsOf,
  onChart,
  onReview,
}: {
  rows: readonly IntradayRow[];
  barsOf: (r: IntradayRow) => readonly ScanCandle[];
  onChart: (r: IntradayRow) => void;
  onReview: (symbol: string) => void;
}) {
  const phone = useIsMobile();
  const [picked, setPicked] = useState<string | null>(null);
  const groups = GROUPS.map((g) => ({ ...g, rows: rows.filter((r) => g.has.includes(r.status)) })).filter((g) => g.rows.length);
  // A phone has room for the list only: there the detail opens when a stock is tapped.
  const row = rows.find((r) => r.symbol === picked) ?? (phone ? undefined : groups[0]?.rows[0]);
  const detail = row ? (
    <Detail key={row.symbol} row={row} bars={barsOf(row)} onChart={() => onChart(row)} onReview={() => onReview(row.symbol)} />
  ) : null;
  return (
    <div className="grid md:grid-cols-3">
      <div className="flex flex-col gap-4 p-2 pt-0 md:max-h-dvh md:overflow-y-auto">
        {groups.map((g) => (
          <section key={g.title} aria-label={g.title}>
            <h3 className="px-2 pb-1 text-body-sm text-muted-foreground">
              {g.title} {g.rows.length}
            </h3>
            <ul className="flex flex-col gap-0.5">
              {g.rows.map((r) => (
                <li key={r.symbol}>
                  <button
                    type="button"
                    aria-current={row?.symbol === r.symbol || undefined}
                    onClick={() => setPicked(r.symbol)}
                    className={cn(
                      "grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-3 rounded-md px-2 py-2 text-left transition-colors duration-fast hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none",
                      row?.symbol === r.symbol && "bg-muted",
                    )}
                  >
                    <span className="truncate text-headline">{r.symbol}</span>
                    <span className="text-right text-headline">{num(r.endedAt === null ? r.last : r.exit)}</span>
                    <span className="text-body-sm text-foreground/70">
                      {SCAN_STATUS[r.status].label}
                      {r.signalAt === null ? null : `${r.status === "signal" ? " at" : ", signal"} ${clock(r.signalAt)}`}
                    </span>
                    <span className={cn("text-right text-body-sm", toneOf(r.resultPct))}>{r.entry === null ? null : pct(r.resultPct)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      {phone ? (
        <Sheet open={!!row} onOpenChange={(open) => !open && setPicked(null)}>
          <SheetContent side="bottom">
            <SheetHeader>
              <SheetTitle>{row?.symbol}</SheetTitle>
              <SheetDescription>{row ? SCAN_STATUS[row.status].label : null}</SheetDescription>
            </SheetHeader>
            <div className="mt-3">{detail}</div>
          </SheetContent>
        </Sheet>
      ) : row ? (
        <section aria-label={`${row.symbol} in detail`} className="min-w-0 p-4 pt-1 md:col-span-2">
          <h3 className="mb-2 flex items-center gap-2 text-title">
            {row.symbol} <Badge variant={SCAN_STATUS[row.status].variant}>{SCAN_STATUS[row.status].label}</Badge>
          </h3>
          {detail}
        </section>
      ) : null}
    </div>
  );
}
