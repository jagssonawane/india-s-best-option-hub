/** One or two daily lines with the day's headlines pinned above them: N news, R results, P policy. */
import type { PinChart } from "@/lib/swing/api";
import { formatDateIST } from "@/lib/options";
import { useWidth } from "./useCanvas";

const PIN: Record<string, string> = { R: "info", P: "warning" };
const H = 170;
const TOP = 46;
const BOTTOM = H - 18;

export function PinLine({ chart, name, base = "NIFTY 50" }: { chart: PinChart | null; name: string; base?: string }) {
  const [box, w] = useWidth<HTMLDivElement>();
  if (!chart) return <p className="text-body-sm text-muted-foreground">The price history is still loading. On a first start this takes a few minutes.</p>;
  const all = [...chart.a, ...(chart.b ?? [])].filter((v): v is number => v !== null);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const right = w - 52;
  const x = (i: number) => 6 + (i / Math.max(1, chart.dates.length - 1)) * (right - 6);
  const y = (v: number) => TOP + ((hi - v) / (hi - lo || 1)) * (BOTTOM - TOP);
  const line = (list: (number | null)[]) => list.flatMap((v, i) => (v === null ? [] : [`${x(i)},${y(v)}`])).join(" ");
  const last = (list: (number | null)[]) => list.filter((v) => v !== null).at(-1) ?? 0;
  const endA = last(chart.a);
  const endB = chart.b ? last(chart.b) : null;
  const months = chart.dates
    .flatMap((d, i) => (i === 0 || d.slice(0, 7) !== chart.dates[i - 1].slice(0, 7) ? [{ d, i }] : []))
    // A first month of a few days would print its name over the next one's.
    .filter((m, k, all) => !all[k + 1] || x(all[k + 1].i) - x(m.i) > 30);
  return (
    <div ref={box}>
      <p className="mb-1 flex flex-wrap gap-x-4 text-body-sm">
        <span className="text-info">
          {name} {chart.b ? endA.toFixed(1) : null}
        </span>
        {endB !== null ? (
          <span className="text-muted-foreground">
            {base} {endB.toFixed(1)}
          </span>
        ) : null}
        <span className="text-muted-foreground">{chart.b ? "both start at 100 · " : ""}N news, R results, P policy</span>
      </p>
      {w > 0 ? (
        <svg width={w} height={H} role="group" aria-label={`${name}${chart.b ? ` against ${base}` : ""}, ${formatDateIST(chart.dates[0])} to ${formatDateIST(chart.dates[chart.dates.length - 1])}, with headlines`}>
          {months.map(({ d, i }) => (
            <g key={d}>
              <line x1={x(i)} x2={x(i)} y1={TOP} y2={BOTTOM} className="stroke-separator" />
              <text x={x(i) + 2} y={H - 4} fontSize={10} className="fill-muted-foreground">
                {new Date(d).toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" })}
              </text>
            </g>
          ))}
          {chart.b ? <polyline points={line(chart.b)} fill="none" strokeWidth={1.5} className="stroke-muted-foreground" /> : null}
          <polyline points={line(chart.a)} fill="none" strokeWidth={2} className="stroke-info" />
          <text x={right + 5} y={y(endA) + 4} fontSize={10} className="fill-info">
            {endA.toFixed(chart.b ? 1 : 0)}
          </text>
          {Object.entries(chart.pins ?? {}).map(([d, pins]) => {
            const i = chart.dates.indexOf(d);
            const v = chart.a[i];
            if (i < 0 || v === null || v === undefined) return null;
            return (
              <g key={d}>
                <line x1={x(i)} x2={x(i)} y1={8} y2={y(v)} strokeDasharray="2 2" className="stroke-separator-strong" />
                {pins.slice(0, 3).map((p, j) => (
                  <a key={p.link} href={p.link} target="_blank" rel="noopener noreferrer" aria-label={`${p.title}, ${p.source}`}>
                    <title>{`${p.title} (${p.source})`}</title>
                    <circle cx={x(i)} cy={8 + j * 13} r={6} strokeWidth={1.3} style={{ fill: "hsl(var(--card))", stroke: `hsl(var(--${PIN[p.tag] ?? "muted-foreground"}))` }} />
                    <text x={x(i)} y={11 + j * 13} fontSize={8} textAnchor="middle" className="fill-foreground">
                      {p.tag}
                    </text>
                  </a>
                ))}
                {pins.length > 3 ? (
                  <text x={x(i)} y={52} fontSize={9} textAnchor="middle" className="fill-muted-foreground">
                    +{pins.length - 3}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      ) : (
        <div style={{ height: H }} />
      )}
    </div>
  );
}
