/** A price on one line with the levels of its trade: red towards the stop, green towards the target. */
import { chartColors } from "@/lib/chartTheme";
import { cn } from "@/lib/utils";
import { num, pct, toneOf } from "./format";

export interface PriceMark {
  name: string;
  price: number;
  tone?: string;
}

/** Room beside the line for half of the first and last label. */
const SIDE = 30;
const labelWidth = (text: string) => text.length * 6.6;

/** The row of each label, 0 the highest. All stay centred on their marks; one that would cover another goes a row down. */
export function labelRows(at: readonly number[], widths: readonly number[]): number[] {
  const ends: number[] = [];
  return at.map((x, i) => {
    const from = x - widths[i] / 2;
    const free = ends.findIndex((end) => from >= end + 4);
    const row = free < 0 ? ends.length : free;
    ends[row] = x + widths[i] / 2;
    return row;
  });
}

export function PriceLine({
  marks,
  price,
  zero,
  move,
  note,
  label = "Price",
  down = false,
  waiting = false,
  names = false,
  length = 196,
  title,
}: {
  marks: readonly PriceMark[];
  price: number;
  /** Where neither side has gained yet: the signal's entry, or the level it waits for. */
  zero: number;
  /** Per cent since the signal, a gain positive; or the distance from `zero` while it waits. */
  move: number | null;
  note?: string;
  label?: string;
  /** The trade gains when the price falls. */
  down?: boolean;
  /** No trade yet, so nothing can be lost: only the way to the target has a colour. */
  waiting?: boolean;
  names?: boolean;
  /** Of the line, in pixels. */
  length?: number;
  title?: string;
}) {
  const sorted = [...marks].sort((a, b) => a.price - b.price);
  const all = [...sorted.map((m) => m.price), price];
  const [lo, hi] = [Math.min(...all), Math.max(...all)];
  const at = (v: number) => (hi > lo ? (v - lo) / (hi - lo) : 0.5) * 100;
  const rows = labelRows(
    sorted.map((m) => (at(m.price) / 100) * length),
    sorted.map((m) => labelWidth(names ? `${m.name} ${num(m.price)}` : num(m.price))),
  );
  const loss = waiting ? chartColors.grid : chartColors.bearish;
  const [left, right] = down ? [chartColors.bullish, loss] : [loss, chartColors.bullish];
  return (
    <div
      className="text-left font-num tabular-nums"
      style={{ width: length + 2 * SIDE, paddingInline: SIDE }}
      role="img"
      title={title}
      aria-label={`${label} ${num(price)}${move === null ? "" : `, ${pct(move)}${note ? ` ${note}` : ""}`}. ${sorted.map((m) => `${m.name} ${num(m.price)}`).join(", ")}`}
    >
      <div className="relative h-5">
        {/* The number stands on its dot; the change goes to the side with more room. */}
        <span className="absolute -translate-x-1/2 whitespace-nowrap text-body font-medium" style={{ left: `${at(price)}%` }}>
          {num(price)}
          {move === null ? null : (
            <span className={cn("absolute top-0 px-1.5 text-body-sm font-normal leading-5", at(price) > 60 ? "right-full" : "left-full", waiting ? "text-muted-foreground" : toneOf(move))}>
              {label === "Price" ? "" : `${label} `}
              {pct(move)}
              {note ? ` ${note}` : ""}
            </span>
          )}
        </span>
      </div>
      <div className="relative my-1 h-1.5 rounded-pill" style={{ background: `linear-gradient(to right, ${left}, ${chartColors.grid} ${at(zero)}%, ${right})` }}>
        {sorted.map((m) => (
          <span key={m.name} className="absolute -inset-y-0.5 w-0.5 -translate-x-1/2 bg-foreground/60" style={{ left: `${at(m.price)}%` }} />
        ))}
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-foreground ring-2 ring-card" style={{ left: `${at(price)}%` }} />
      </div>
      <div className="relative text-body-sm" style={{ height: (Math.max(...rows) + 1) * 16 }}>
        {sorted.map((m, i) => (
          <span key={m.name} className="absolute -translate-x-1/2 whitespace-nowrap" style={{ left: `${at(m.price)}%`, top: rows[i] * 16 }}>
            {names ? <span className="text-muted-foreground">{m.name} </span> : null}
            <span className={m.tone}>{num(m.price)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}
