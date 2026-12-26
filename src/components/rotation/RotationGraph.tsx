import { useEffect, useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import { Segmented } from "@/components/strategy/Segmented";
import { Button } from "@/components/ui/button";
import { niceTicks } from "@/lib/charts/niceTicks";
import { tokenColor } from "@/lib/chartTheme";
import { formatDateIST, formatNumberIN } from "@/lib/options";
import { HEADING, QUADRANT_TOKEN, readSector, type Quadrant, type SectorRow } from "@/lib/rotation/calc";
import { cn } from "@/lib/utils";

const W = 760;
const H = 480;
const PAD = 44;
const STEP_MS = 700;
const TAILS = ["5", "10", "20"] as const;
/** Points the picture can go back; the rest of the trail is left for the longest tail. */
const BACK = 10;
const ORDER: readonly [Quadrant, string][] = [
  ["Leading", "Strong against NIFTY, with speed"],
  ["Improving", "Weak, but picking up speed"],
  ["Weakening", "Strong, but losing speed"],
  ["Lagging", "Weak, without speed"],
];

/**
 * Relative rotation graph: RS-Ratio across, RS-Momentum up, both centred on 100. Each sector's tail has one
 * dot a day (or week) and an arrow where it is heading. The slider and the play button go through the last days.
 * Beside it the same reading in words. Colour repeats the quadrant; the label carries the sector's name.
 */
export function RotationGraph({
  sectors,
  selected,
  onSelect,
  unit,
}: {
  sectors: readonly SectorRow[];
  selected: string | null;
  onSelect: (s: string) => void;
  unit: "days" | "weeks";
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [back, setBack] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tail, setTail] = useState<(typeof TAILS)[number]>("5");
  const most = Math.max(0, Math.min(BACK, (sectors[0]?.trail.length ?? 1) - 1));

  useEffect(() => {
    if (!playing) return;
    if (back <= 0) return setPlaying(false);
    const id = window.setTimeout(() => setBack((b) => b - 1), STEP_MS);
    return () => window.clearTimeout(id);
  }, [playing, back]);

  // One scale for every step, so that a move in the picture is a move of the sector.
  const { x, y, ticksX, ticksY } = useMemo(() => {
    // Each side reaches as far as the sectors do, so one far away does not squeeze the rest together.
    const reach = (pick: (p: { ratio: number; momentum: number }) => number) => {
      const v = sectors.flatMap((s) => s.trail.slice(-(BACK + Number(tail) + 1)).map(pick));
      const [lo, hi] = [Math.min(99.5, ...v), Math.max(100.5, ...v)];
      return [lo - (hi - lo) * 0.06, hi + (hi - lo) * 0.06];
    };
    const [x0, x1] = reach((p) => p.ratio);
    const [y0, y1] = reach((p) => p.momentum);
    return {
      x: (v: number) => PAD + ((v - x0) / (x1 - x0)) * (W - 2 * PAD),
      y: (v: number) => H - PAD - ((v - y0) / (y1 - y0)) * (H - 2 * PAD),
      ticksX: niceTicks(x0, x1, 6).filter((v) => v >= x0 && v <= x1),
      ticksY: niceTicks(y0, y1, 5).filter((v) => v >= y0 && v <= y1),
    };
  }, [sectors, tail]);

  const now = useMemo(
    () =>
      sectors.map((s) => {
        const path = s.trail.slice(0, s.trail.length - back).slice(-(Number(tail) + 1));
        return { sector: s.sector, path, at: path[path.length - 1], read: readSector(s, back) };
      }),
    [sectors, back, tail],
  );
  const labels = useMemo(() => {
    // Place labels one by one, moving down past any earlier one they would cover.
    const placed: Array<{ left: number; right: number; y: number }> = [];
    const out = new Map<string, { x: number; y: number; end: boolean }>();
    for (const s of [...now].sort((a, b) => b.at.momentum - a.at.momentum)) {
      const width = s.sector.length * 7;
      const end = x(s.at.ratio) + width + 14 > W - 4;
      const lx = x(s.at.ratio) + (end ? -12 : 12);
      const box = { left: end ? lx - width : lx, right: end ? lx : lx + width, y: y(s.at.momentum) + 4 };
      while (placed.some((p) => box.left < p.right && box.right > p.left && Math.abs(p.y - box.y) < 14)) box.y += 3;
      placed.push(box);
      out.set(s.sector, { x: lx, y: box.y, end });
    }
    return out;
  }, [now, x, y]);

  const focus = hover ?? selected;
  const shown = now.find((s) => s.sector === focus);
  const day = now[0]?.at.day;
  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <figure className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              if (!playing && back === 0) setBack(most);
              setPlaying(!playing);
            }}
          >
            {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />} {playing ? "Pause" : `Play the last ${most} ${unit}`}
          </Button>
          <input
            type="range"
            min={0}
            max={most}
            value={most - back}
            onChange={(e) => {
              setPlaying(false);
              setBack(most - Number(e.target.value));
            }}
            aria-label="Day shown"
            aria-valuetext={day ? formatDateIST(day) : undefined}
            className="h-9 min-w-32 flex-1 accent-[hsl(var(--primary))]"
          />
          <span className="font-num text-body-sm tabular-nums">{day ? formatDateIST(day) : ""}</span>
          <Segmented ariaLabel="Tail length" value={tail} onChange={setTail} options={TAILS.map((v) => ({ value: v, label: `Tail ${v}` }))} size="md" />
        </div>
        <div className="overflow-x-auto">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[560px]" role="img" aria-label="Relative rotation graph. The lists beside it and the table below say the same in words and numbers.">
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
                  width={tx < W / 2 ? x(100) - PAD : W - PAD - x(100)}
                  height={ty < H / 2 ? y(100) - PAD : H - PAD - y(100)}
                  fill={tokenColor(QUADRANT_TOKEN[q], 0.06)} />
                <text x={tx} y={ty} textAnchor={anchor} fontSize="12" fontWeight="550" fill={tokenColor("muted-foreground")}>
                  {q}
                </text>
              </g>
            ))}
            {ticksX.map((v) => (
              <text key={v} x={x(v)} y={H - PAD + 14} textAnchor="middle" fontSize="10" fill={tokenColor("muted-foreground")}>
                {formatNumberIN(v, 1)}
              </text>
            ))}
            {ticksY.map((v) => (
              <text key={v} x={PAD - 5} y={y(v) + 3} textAnchor="end" fontSize="10" fill={tokenColor("muted-foreground")}>
                {formatNumberIN(v, 1)}
              </text>
            ))}
            <path d={`M${x(100)} ${PAD}V${H - PAD}M${PAD} ${y(100)}H${W - PAD}`} stroke={tokenColor("border")} strokeWidth="1" />
            <text x={W / 2} y={H - 10} textAnchor="middle" fontSize="12" fill={tokenColor("muted-foreground")}>
              RS-Ratio: strength against NIFTY →
            </text>
            <text transform={`translate(12 ${H / 2}) rotate(-90)`} textAnchor="middle" fontSize="12" fill={tokenColor("muted-foreground")}>
              RS-Momentum: is that strength growing →
            </text>
            {now.map((s) => {
              const color = tokenColor(QUADRANT_TOKEN[s.read.quadrant]);
              const label = labels.get(s.sector);
              const on = focus === s.sector;
              const [px, py] = [x(s.at.ratio), y(s.at.momentum)];
              const old = s.path[Math.max(0, s.path.length - 2)];
              const angle = (Math.atan2(py - y(old.momentum), px - x(old.ratio)) * 180) / Math.PI;
              return (
                <g
                  key={s.sector}
                  opacity={focus && !on ? 0.15 : 1}
                  className="cursor-pointer transition-opacity duration-fast"
                  onMouseEnter={() => setHover(s.sector)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => onSelect(s.sector)}
                >
                  {/* Older pieces are thinner and fainter. */}
                  {s.path.slice(1).map((p, i) => {
                    const age = (i + 1) / s.path.length;
                    return (
                      <g key={p.day} opacity={on ? 0.35 + 0.65 * age : 0.12 + 0.45 * age}>
                        <line x1={x(s.path[i].ratio)} y1={y(s.path[i].momentum)} x2={x(p.ratio)} y2={y(p.momentum)} stroke={color} strokeWidth={1 + 1.8 * age} strokeLinecap="round" />
                        <circle cx={x(s.path[i].ratio)} cy={y(s.path[i].momentum)} r={1.2 + 1.2 * age} fill={color}>
                          <title>{`${s.sector}, ${formatDateIST(s.path[i].day)}`}</title>
                        </circle>
                      </g>
                    );
                  })}
                  <circle cx={px} cy={py} r="16" fill="transparent" />
                  <path d="M9 0L-6 6L-3 0L-6 -6Z" transform={`translate(${px} ${py}) rotate(${angle})`} fill={color} stroke={tokenColor("card")} strokeWidth="1.5" strokeLinejoin="round" />
                  <text
                    x={label?.x}
                    y={label?.y}
                    textAnchor={label?.end ? "end" : "start"}
                    fontSize="12"
                    fontWeight={on ? 600 : 450}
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
        </div>
        <figcaption className="min-h-5 text-body-sm text-muted-foreground">
          {shown
            ? `${shown.sector}: ${shown.read.quadrant}, RS-Ratio ${formatNumberIN(shown.at.ratio, 2)}, RS-Momentum ${formatNumberIN(shown.at.momentum, 2)}. ${shown.read.dRatio > 0 ? "Stronger" : "Weaker"} than ${HEADING} ${unit} ago.`
            : "Each arrow points where the sector is heading; the tail is where it came from. Far from the centre means a big difference from NIFTY."}
        </figcaption>
      </figure>
      <div className="grid content-start gap-3 sm:grid-cols-2 xl:grid-cols-1">
        <p className="text-body-sm text-muted-foreground sm:col-span-2 xl:col-span-1">
          ▲ stronger, ▼ weaker against NIFTY than {HEADING} {unit} ago
        </p>
        {ORDER.map(([q, what]) => {
          const list = now.filter((s) => s.read.quadrant === q).sort((a, b) => b.read.dRatio - a.read.dRatio);
          return (
            <section key={q} aria-label={q}>
              <h3 className="flex flex-wrap items-center gap-x-1.5 text-body font-semibold">
                <span className="h-2 w-2 rounded-full" style={{ background: tokenColor(QUADRANT_TOKEN[q]) }} aria-hidden="true" />
                {q} <span className="text-body-sm font-normal text-muted-foreground">{what}</span>
              </h3>
              <ul className="mt-1">
                {list.map((s) => (
                  <li key={s.sector}>
                    <button
                      type="button"
                      aria-pressed={selected === s.sector}
                      onClick={() => onSelect(s.sector)}
                      onMouseEnter={() => setHover(s.sector)}
                      onMouseLeave={() => setHover(null)}
                      className={cn("w-full rounded-chip px-1.5 py-0.5 text-left hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none", focus === s.sector && "bg-muted")}
                    >
                      <span className={s.read.dRatio > 0 ? "text-bullish" : "text-bearish"} aria-label={s.read.dRatio > 0 ? "Stronger" : "Weaker"}>
                        {s.read.dRatio > 0 ? "▲" : "▼"}
                      </span>{" "}
                      <span className="text-body font-semibold">{s.sector}</span>{" "}
                      {s.read.since ? <span className="whitespace-nowrap text-body-sm text-muted-foreground">{`since ${formatDateIST(s.read.since).slice(0, 6).trim()}, was ${s.read.from}`}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
