/** The sector map: a bubble's height is the sector's move, its size the sector's value, the line NIFTY. */
import { useNavigate } from "react-router-dom";
import { pct } from "@/components/stockScan/format";
import type { HorizonSector } from "@/lib/swing/api";
import { groupColumns, placeBubbles, sectorHref } from "@/lib/swing/calc";
import { useWidth } from "./useCanvas";

const H = 640;
const TOP = 34;
const BOTTOM = H - 56;
const LEFT = 92;
/** Below this the columns no longer hold their bubbles: the map scrolls instead. */
const MIN_W = 760;
const tone = (v: number) => `var(--ml-${v >= 0 ? "up" : "down"})`;

export function SectorBubbles({ sectors, groups, nifty, label }: { sectors: HorizonSector[]; groups: string[]; nifty: number | null; label: string }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const navigate = useNavigate();
  const w = Math.max(MIN_W, width);
  const right = w - 16;
  const values = [...sectors.map((s) => s.v ?? 0), nifty ?? 0, 0];
  const lo = Math.min(...values) - 0.6;
  const hi = Math.max(...values) + 0.8;
  const y = (v: number) => TOP + ((hi - v) / (hi - lo)) * (BOTTOM - TOP);
  const step = hi - lo > 8 ? 2 : hi - lo > 4 ? 1 : 0.5;
  const grid = Array.from({ length: Math.floor(hi / step) - Math.ceil(lo / step) + 1 }, (_, i) => (Math.ceil(lo / step) + i) * step);
  const columns = groupColumns(sectors, groups, LEFT, right);
  // Large ones first, so a small bubble is never hidden behind a large one.
  const bubbles = placeBubbles(sectors, columns, y).sort((a, b) => b.r - a.r);
  return (
    <div ref={box} className="overflow-x-auto" role="region" aria-label="Sector map" tabIndex={0}>
      <svg width={w} height={H} className="block text-[11px]">
        <title>{label}</title>
        {nifty !== null ? <rect x={LEFT} y={0} width={right - LEFT} height={y(nifty)} style={{ fill: "color-mix(in srgb,var(--ml-upbg) 55%,transparent)" }} /> : null}
        {nifty !== null ? <rect x={LEFT} y={y(nifty)} width={right - LEFT} height={H - y(nifty)} style={{ fill: "color-mix(in srgb,var(--ml-downbg) 55%,transparent)" }} /> : null}
        {grid.map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={right} y1={y(v)} y2={y(v)} style={{ stroke: "var(--ml-line)" }} />
            <text x={LEFT - 8} y={y(v) + 4} textAnchor="end" className="fill-[var(--ml-muted)]">
              {v > 0 ? "+" : ""}
              {+v.toFixed(1)}%
            </text>
          </g>
        ))}
        {nifty !== null ? (
          <>
            <line x1={LEFT} x2={right} y1={y(nifty + 1)} y2={y(nifty + 1)} strokeDasharray="5 5" strokeOpacity={0.6} style={{ stroke: "var(--ml-up)" }} />
            <text x={LEFT + 6} y={y(nifty + 1) - 5} style={{ fill: "var(--ml-up)" }}>
              Running: 1% or more ahead of NIFTY
            </text>
            <line x1={LEFT} x2={right} y1={y(nifty)} y2={y(nifty)} strokeWidth={2} style={{ stroke: "var(--ml-blue)" }} />
            <g textAnchor="middle" fontWeight={600}>
              <rect x={4} y={y(nifty) - 14} width={82} height={28} rx={7} style={{ fill: "var(--ml-blue)" }} />
              <text x={45} y={y(nifty) - 2} fontSize={10} style={{ fill: "var(--ml-on)" }}>
                NIFTY 50
              </text>
              <text x={45} y={y(nifty) + 10} style={{ fill: "var(--ml-on)" }}>
                {pct(nifty)}
              </text>
            </g>
          </>
        ) : null}
        {columns.map(({ name: g, x, w: cw }) => {
          const own = bubbles.filter((b) => b.group === g);
          const mean = own.length ? own.reduce((a, b) => a + b.v, 0) / own.length : null;
          return (
            <g key={g} textAnchor="middle">
              <text x={x + cw / 2} y={H - 24} fontWeight={600} className="fill-[var(--ml-ink)]">
                {g}
              </text>
              {mean !== null ? (
                <text x={x + cw / 2} y={H - 9} style={{ fill: tone(mean) }}>
                  {pct(mean)}
                </text>
              ) : null}
            </g>
          );
        })}
        {bubbles.map((b) => {
          const running = nifty !== null && b.v - nifty >= 1;
          const color = tone(b.v);
          return (
            <g key={b.name}>
              {b.trail !== null && Math.abs(y(b.trail) - b.y) > 2 ? (
                <line x1={b.x} x2={b.x} y1={y(b.trail)} y2={b.y} strokeWidth={Math.max(3, b.r * 0.5)} strokeLinecap="round" strokeOpacity={0.28} style={{ stroke: tone(b.v - b.trail) }} />
              ) : null}
              <a
                href={sectorHref(b.name)}
                aria-label={`${b.name}: ${pct(b.v)}, rank ${b.rank} of ${sectors.length}`}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                  e.preventDefault();
                  navigate(sectorHref(b.name));
                }}
                className="group outline-none transition-transform duration-500 ease-out motion-reduce:transition-none"
                style={{ transform: `translate(${b.x}px, ${b.y}px)` }}
              >
                <title>{`${b.name} (${b.index})\n${pct(b.v)}, rank ${b.rank}${b.rank_open ? `, #${b.rank_open} at the open` : ""}\n${b.n} stocks`}</title>
                {running ? <circle r={b.r + 5} fill="none" strokeWidth={2} strokeOpacity={0.5} style={{ stroke: "var(--ml-up)" }} /> : null}
                <circle r={b.r} style={{ fill: "var(--ml-card)" }} />
                <circle r={b.r} strokeWidth={1.2} fillOpacity={0.16 + 0.3 * Math.min(1, Math.abs(b.v) / 3)} style={{ fill: color, stroke: color }} className="group-hover:[stroke-width:3px] group-focus-visible:[stroke-width:3px]" />
                <text y={-1} textAnchor="middle" fontWeight={600} className="fill-[var(--ml-ink)]">
                  {b.name}
                </text>
                <text y={12} textAnchor="middle" className="fill-[var(--ml-ink)] font-num">
                  {pct(b.v)}
                </text>
              </a>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
