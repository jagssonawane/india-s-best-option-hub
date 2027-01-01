import { CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { num, pct } from "@/components/stockScan/format";
import { axisProps, chartColors, gridProps, tooltipStyle } from "@/lib/chartTheme";

export interface MapPoint {
  sym: string;
  strat: string;
  kind: "trend" | "mr" | "own";
  risk: number;
  past: number;
  n: number;
}

const KINDS = [
  ["trend", "Follows the trend", chartColors.info],
  ["mr", "Buys a dip", chartColors.warning],
] as const;

/** Each setup by what it risks now and what the same setup earned on that stock before. */
export function SetupMap({ points, onOpen }: { points: readonly MapPoint[]; onOpen: (p: MapPoint) => void }) {
  return (
    <>
      <p className="mb-1 flex flex-wrap gap-x-4 text-body-sm">
        {KINDS.map(([k, label, color]) => (
          <span key={k} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-pill" style={{ background: color }} aria-hidden="true" />
            {label}
          </span>
        ))}
        <span className="text-muted-foreground">Bigger dot: more past trades</span>
      </p>
      <div className="h-[clamp(20rem,55vh,36rem)]" role="img" aria-label={`${points.length} setups by risk and past result. The list has the same numbers.`}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 8, right: 12, bottom: 18, left: 4 }}>
            <CartesianGrid {...gridProps} />
            <XAxis type="number" dataKey="risk" {...axisProps} domain={[0, "auto"]} tickFormatter={(v: number) => `${v}%`} label={{ value: "Distance from entry to stop", position: "insideBottom", offset: -10, fontSize: 12, fill: chartColors.axis }} />
            <YAxis type="number" dataKey="past" {...axisProps} width={48} tickFormatter={(v: number) => `${v}%`} />
            <ZAxis type="number" dataKey="n" range={[36, 260]} />
            <ReferenceLine y={0} stroke={chartColors.axis} />
            <Tooltip
              cursor={false}
              contentStyle={tooltipStyle}
              content={({ payload }) => {
                const p = payload?.[0]?.payload as MapPoint | undefined;
                return p ? (
                  <div style={tooltipStyle} className="p-2 text-body-sm">
                    <b>{p.sym}</b> · {p.strat}
                    <br />
                    Risk {num(p.risk)}% · past average {pct(p.past)} over {p.n} trades
                  </div>
                ) : null;
              }}
            />
            {KINDS.map(([k, label, color]) => (
              <Scatter key={k} name={label} data={points.filter((p) => p.kind === k)} fill={color} fillOpacity={0.65} isAnimationActive={false} className="cursor-pointer" onClick={(p: { payload?: MapPoint }) => p.payload && onOpen(p.payload)} />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-1 text-body-sm text-muted-foreground">Up is the average result of the same setup on the same stock in 5 years, after costs. Top left is the best corner: small risk, good record. Click a dot for its chart.</p>
    </>
  );
}
