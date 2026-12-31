/** The chart pieces shared by the trend tab and the reports. */
import type { ReactElement, ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisProps, barCursor, chartColors, compactAxisTick, gridProps, signedColor, tooltipItemStyle, tooltipLabelStyle, tooltipStyle } from "@/lib/chartTheme";
import { cn } from "@/lib/utils";

export const plainTooltip = { contentStyle: tooltipStyle, labelStyle: tooltipLabelStyle, itemStyle: tooltipItemStyle } as const;
export const margin = { top: 8, right: 8, bottom: 0, left: 0 };

/** "2026-12" as "Dec 26". */
export const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

export function Plot({ label, height = "h-[240px]", children }: { label: string; height?: string; children: ReactElement }) {
  return (
    <div className={cn("w-full", height)} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        {children}
      </ResponsiveContainer>
    </div>
  );
}

export function Legend({ items }: { items: ReadonlyArray<{ name: string; color: string; dashed?: boolean; note?: ReactNode }> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-muted-foreground">
      {items.map((i) => (
        <li key={i.name} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: i.color, borderStyle: i.dashed ? "dashed" : "solid" }} />
          {i.name} {i.note}
        </li>
      ))}
    </ul>
  );
}

export interface ColumnSeries {
  key: string;
  name: string;
  /** Left out: green above zero and red below. */
  color?: string;
  stack?: string;
}
export function Columns({ data, series, label, format, height }: { data: ReadonlyArray<{ label: string } & Record<string, string | number>>; series: readonly ColumnSeries[]; label: string; format: (v: number) => string; height?: string }) {
  return (
    <Plot label={label} height={height}>
      <BarChart data={[...data]} margin={margin} barGap={2} stackOffset="sign">
        <CartesianGrid {...gridProps} />
        <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" minTickGap={24} />
        <YAxis {...axisProps} width={56} tickFormatter={compactAxisTick} />
        <ReferenceLine y={0} stroke={chartColors.axis} />
        <Tooltip {...plainTooltip} cursor={barCursor} formatter={(v: number, name: string) => [format(v), name]} />
        {series.map((s) => (
          <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={s.stack} radius={s.stack ? 0 : [3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false}>
            {s.color ? null : data.map((d, i) => <Cell key={i} fill={signedColor(Number(d[s.key]))} />)}
          </Bar>
        ))}
      </BarChart>
    </Plot>
  );
}

/** Horizontal bars with their figures as text; values below zero grow to the left. */
export function BarList({ rows, format, color }: { rows: ReadonlyArray<{ name: string; value: number }>; format: (v: number) => string; color?: string }) {
  const top = Math.max(0, ...rows.map((r) => r.value));
  const low = Math.min(0, ...rows.map((r) => r.value));
  const span = top - low || 1;
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.name} className="grid grid-cols-[minmax(5rem,9rem)_1fr_6.5rem] items-center gap-2 text-body-sm">
          <span className="truncate font-semibold" title={r.name}>
            {r.name}
          </span>
          <span aria-hidden="true" className="relative h-3.5">
            <span className="absolute inset-y-0 rounded-[3px]" style={{ left: `${((Math.min(0, r.value) - low) / span) * 100}%`, width: `max(2px, ${(Math.abs(r.value) / span) * 100}%)`, background: color ?? signedColor(r.value) }} />
          </span>
          <span className="text-right font-num tabular-nums">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  );
}
