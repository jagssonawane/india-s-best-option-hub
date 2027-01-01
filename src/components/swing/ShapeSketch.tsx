/** A chart pattern drawn from its own corners: the line that has to break, dashed, and the last close as a dot. */
import { num } from "@/components/stockScan/format";
import type { Shape } from "@/lib/swing/api";

const [W, H, PAD] = [64, 32, 4];

export function ShapeSketch({ shape: s }: { shape: Shape }) {
  const end = s.edge[s.edge.length - 1]?.[0];
  if (end === undefined || !s.points.length) return null;
  const all = [...s.points, ...s.edge, [end, s.close] as [number, number]];
  const [t0, t1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [lo, hi] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const at = ([t, v]: [number, number]) => [PAD + ((t - t0) / (t1 - t0 || 1)) * (W - 2 * PAD), PAD + ((hi - v) / (hi - lo || 1)) * (H - 2 * PAD)] as const;
  const path = (points: [number, number][]) => points.map((p) => at(p).map((v) => v.toFixed(1)).join(",")).join(" ");
  const [x, y] = at([end, s.close]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-8 w-16 shrink-0" role="img" aria-label={`Sketch: line at ${num(s.line)}, last close ${num(s.close)}`}>
      {/* The touches of a trend line lie on the line itself. */}
      {s.kind === "line" ? (
        s.points.map((p) => <circle key={p[0]} cx={at(p)[0]} cy={at(p)[1]} r="1.5" className="fill-muted-foreground" />)
      ) : (
        <polyline points={path([...s.points, [end, s.close]])} fill="none" strokeWidth="1.5" strokeLinejoin="round" className="stroke-muted-foreground" />
      )}
      <polyline points={path(s.edge)} fill="none" strokeDasharray="3 2" className="stroke-foreground" />
      <circle cx={x} cy={y} r="2.5" className={s.side > 0 ? "fill-bullish" : "fill-bearish"} />
    </svg>
  );
}
