import { useMemo, useState } from "react";
import { tokenColor } from "@/lib/chartTheme";
import { formatDateIST, formatNumberIN } from "@/lib/options";
import { QUADRANT_TOKEN, type SectorRow } from "@/lib/rotation/calc";

const W = 760;
const H = 460;
const PAD = 40;

/**
 * Relative rotation graph: RS-Ratio across, RS-Momentum up, both centred on 100, with each sector's
 * last ten points as a tail (faint until the sector is pointed at or selected). Colour repeats the quadrant; the label carries the sector's name.
 */
export function RotationGraph({
  sectors,
  selected,
  onSelect,
}: {
  sectors: readonly SectorRow[];
  selected: string | null;
  onSelect: (s: string) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const { x, y, labels } = useMemo(() => {
    const reach = (pick: (p: { ratio: number; momentum: number }) => number) =>
      1.12 * Math.max(0.5, ...sectors.flatMap((s) => s.trail.map((p) => Math.abs(pick(p) - 100))));
    const rx = reach((p) => p.ratio);
    const ry = reach((p) => p.momentum);
    const x = (v: number) => PAD + ((v - 100 + rx) / (2 * rx)) * (W - 2 * PAD);
    const y = (v: number) => H - PAD - ((v - 100 + ry) / (2 * ry)) * (H - 2 * PAD);
    // Place labels one by one, moving down past any earlier one they would cover.
    const placed: Array<{ left: number; right: number; y: number }> = [];
    const labels = new Map<string, { x: number; y: number; end: boolean }>();
    for (const s of [...sectors].sort((a, b) => b.momentum - a.momentum)) {
      const width = s.sector.length * 7;
      const end = x(s.ratio) + width + 12 > W - 4;
      const lx = x(s.ratio) + (end ? -10 : 10);
      const box = { left: end ? lx - width : lx, right: end ? lx : lx + width, y: y(s.momentum) + 4 };
      while (placed.some((p) => box.left < p.right && box.right > p.left && Math.abs(p.y - box.y) < 14)) box.y += 3;
      placed.push(box);
      labels.set(s.sector, { x: lx, y: box.y, end });
    }
    return { x, y, labels };
  }, [sectors]);
  const focus = hover ?? selected;
  const shown = sectors.find((s) => s.sector === focus);
  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[560px]"
        role="img"
        aria-label="Relative rotation graph. The table below has the same numbers."
      >
        {(
          [
            ["Improving", PAD + 6, PAD + 16, "start"],
            ["Leading", W - PAD - 6, PAD + 16, "end"],
            ["Lagging", PAD + 6, H - PAD - 8, "start"],
            ["Weakening", W - PAD - 6, H - PAD - 8, "end"],
          ] as const
        ).map(([q, tx, ty, anchor]) => (
          <g key={q}>
            <rect
              x={tx < W / 2 ? PAD : x(100)}
              y={ty < H / 2 ? PAD : y(100)}
              width={W / 2 - PAD}
              height={H / 2 - PAD}
              fill={tokenColor(QUADRANT_TOKEN[q], 0.05)}
            />
            <text
              x={tx}
              y={ty}
              textAnchor={anchor}
              fontSize="12"
              fontWeight="550"
              fill={tokenColor("muted-foreground")}
            >
              {q}
            </text>
          </g>
        ))}
        <path
          d={`M${x(100)} ${PAD}V${H - PAD}M${PAD} ${y(100)}H${W - PAD}`}
          stroke={tokenColor("border")}
          strokeWidth="1"
        />
        <text x={W / 2} y={H - 12} textAnchor="middle" fontSize="12" fill={tokenColor("muted-foreground")}>
          RS-Ratio: strength against NIFTY →
        </text>
        <text
          transform={`translate(14 ${H / 2}) rotate(-90)`}
          textAnchor="middle"
          fontSize="12"
          fill={tokenColor("muted-foreground")}
        >
          RS-Momentum →
        </text>
        {sectors.map((s) => {
          const color = tokenColor(QUADRANT_TOKEN[s.quadrant]);
          const label = labels.get(s.sector);
          return (
            <g
              key={s.sector}
              opacity={focus && focus !== s.sector ? 0.2 : 1}
              className="cursor-pointer transition-opacity duration-fast"
              onMouseEnter={() => setHover(s.sector)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSelect(s.sector)}
            >
              <polyline
                points={s.trail.map((p) => `${x(p.ratio)},${y(p.momentum)}`).join(" ")}
                fill="none"
                stroke={color}
                strokeOpacity={focus === s.sector ? 0.8 : 0.22}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <circle cx={x(s.ratio)} cy={y(s.momentum)} r="16" fill="transparent" />
              <circle
                cx={x(s.ratio)}
                cy={y(s.momentum)}
                r="6"
                fill={color}
                stroke={tokenColor("card")}
                strokeWidth="2"
              />
              <text
                x={label?.x}
                y={label?.y}
                textAnchor={label?.end ? "end" : "start"}
                fontSize="12"
                fontWeight={focus === s.sector ? 600 : 450}
                fill={tokenColor("foreground")}
                stroke={tokenColor("card")}
                strokeWidth="3"
                paintOrder="stroke"
              >
                {s.sector}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="min-h-5 text-body-sm text-muted-foreground">
        {shown
          ? `${shown.sector}: ${shown.quadrant}, RS-Ratio ${formatNumberIN(shown.ratio, 2)}, RS-Momentum ${formatNumberIN(shown.momentum, 2)}. Tail from ${formatDateIST(shown.trail[0].day)}.`
          : "Sectors usually move clockwise: Improving, Leading, Weakening, Lagging. Select one to see its stocks."}
      </figcaption>
    </figure>
  );
}
