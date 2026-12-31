/** One small daily candle chart for each stock: volume and the 20 and 50-day averages, from saved candles only. */
import { memo } from "react";
import { signedClass } from "@/components/positions/helpers";
import { ChartLink, ROW_LINK } from "@/components/swing/ChartPopup";
import { chartColors } from "@/lib/chartTheme";
import { bollinger } from "@/lib/chart/studies";
import { formatDateIST, formatNumberIN, formatPct } from "@/lib/options";
import type { DayCandle } from "@/lib/portfolio/api";
import { Legend, monthName } from "./charts";

const [W, H, RIGHT, TOP, FOOT] = [360, 190, 48, 6, 18];
const PLOT = W - RIGHT;
const BASE = H - FOOT;
const VOLUME = 34;
const AVERAGES = [{ n: 20, name: "20-day average", color: chartColors.c2 }, { n: 50, name: "50-day average", color: chartColors.c1 }];

/** About four round prices between two others. */
function ticks(low: number, high: number): number[] {
  const rough = (high - low) / 4;
  const ten = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * ten).find((s) => s >= rough) ?? 10 * ten;
  return Array.from({ length: 6 }, (_, i) => (Math.ceil(low / step) + i) * step).filter((v) => v <= high);
}

/** `candles` reach further back than `from`, so the averages are there from the first day that is drawn. */
const Candles = memo(function Candles({ candles, from }: { candles: readonly DayCandle[]; from: string }) {
  const start = candles.findIndex((c) => c[0] >= from);
  const shown = candles.slice(start);
  const closes = candles.map((c) => c[4]);
  const lines = AVERAGES.map((a) => ({ ...a, values: bollinger(closes, a.n).mid.slice(start) }));
  const prices = [...shown.flatMap((c) => [c[2], c[3]]), ...lines.flatMap((l) => l.values.filter((v) => v !== null))];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const most = Math.max(1, ...shown.map((c) => c[5]));
  const step = PLOT / shown.length;
  const body = Math.min(8, step * 0.7);
  const x = (i: number) => (i + 0.5) * step;
  const y = (v: number) => TOP + (high > low ? (high - v) / (high - low) : 0.5) * (BASE - TOP - 4);
  const f = (v: number) => v.toFixed(1);
  const paths = { up: { wick: "", body: "", volume: "" }, down: { wick: "", body: "", volume: "" } };
  shown.forEach(([, o, h, l, c, v], i) => {
    const p = paths[c >= o ? "up" : "down"];
    const left = f(x(i) - body / 2);
    p.wick += `M${f(x(i))} ${f(y(h))}V${f(y(l))}`;
    p.body += `M${left} ${f(y(Math.max(o, c)))}h${f(body)}v${f(Math.max(0.8, Math.abs(y(o) - y(c))))}h${f(-body)}z`;
    p.volume += `M${left} ${BASE}h${f(body)}v${f((-v / most) * VOLUME)}h${f(-body)}z`;
  });
  const months = shown.flatMap((c, i) => (i && c[0].slice(0, 7) !== shown[i - 1][0].slice(0, 7) ? [{ key: c[0].slice(0, 7), at: x(i) }] : []));
  const every = Math.ceil(months.length / 6);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block w-full" aria-hidden="true">
      {(high > low ? ticks(low, high) : [low]).map((v) => (
        <g key={v}>
          <line x1={0} x2={PLOT} y1={y(v)} y2={y(v)} stroke={chartColors.grid} />
          <text x={PLOT + 5} y={y(v) + 3.5} fontSize={10.5} fill={chartColors.axis}>{formatNumberIN(v, 2, { minDecimals: 0 })}</text>
        </g>
      ))}
      {months.map((m, i) => (i % every ? null : (
        <g key={m.key}>
          <line x1={m.at} x2={m.at} y1={TOP} y2={BASE} stroke={chartColors.grid} />
          {m.at < PLOT - 12 ? <text x={m.at} y={H - 4} fontSize={10.5} textAnchor="middle" fill={chartColors.axis}>{monthName(m.key).slice(0, 3)}</text> : null}
        </g>
      )))}
      {([["up", chartColors.bullish], ["down", chartColors.bearish]] as const).map(([k, color]) => (
        <g key={k} fill={color} stroke="none">
          <path d={paths[k].volume} opacity={0.25} />
          <path d={paths[k].wick} stroke={color} strokeWidth={Math.min(1, step * 0.4)} />
          <path d={paths[k].body} />
        </g>
      ))}
      {lines.map((l) => (
        <polyline key={l.n} fill="none" stroke={l.color} strokeWidth={1.5} strokeLinejoin="round" points={l.values.flatMap((v, i) => (v === null ? [] : [`${f(x(i))},${f(y(v))}`])).join(" ")} />
      ))}
    </svg>
  );
});

export function CandleCards({ stocks, candles, from }: { stocks: ReadonlyArray<{ symbol: string; name: string }>; candles: Record<string, DayCandle[]>; from: string }) {
  return (
    <div className="space-y-3 p-3 pt-0">
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {stocks.map(({ symbol, name }) => {
          const own = candles[symbol] ?? [];
          const last = own[own.length - 1];
          const before = own[own.length - 2];
          const change = last && before ? last[4] - before[4] : null;
          return (
            <li key={symbol} className="relative min-w-0 rounded-card border border-border p-3 hover:border-foreground/30">
              <div className="flex items-baseline gap-2">
                <ChartLink symbol={symbol} tf="1d" className={ROW_LINK} />
                <span className="min-w-0 truncate text-body-sm text-muted-foreground">{name}</span>
              </div>
              {last && last[0] >= from ? (
                <>
                  <p className="mb-1 flex flex-wrap gap-x-2 text-body-sm tabular-nums">
                    <span className="text-muted-foreground">{formatDateIST(last[0])}</span>
                    <span>{formatNumberIN(last[4], 2)}</span>
                    {change === null ? null : <span className={signedClass(change)}>{change > 0 ? "+" : change < 0 ? "−" : ""}{formatNumberIN(Math.abs(change), 2)} ({formatPct((change / before[4]) * 100, { decimals: 2, signed: true })})</span>}
                  </p>
                  <Candles candles={own} from={from} />
                </>
              ) : (
                <p className="grid min-h-40 place-items-center text-center text-body-sm text-muted-foreground">No daily candles saved for this period.</p>
              )}
            </li>
          );
        })}
      </ul>
      <Legend items={AVERAGES} />
    </div>
  );
}
