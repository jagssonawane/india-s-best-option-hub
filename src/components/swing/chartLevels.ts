/** Which smart-money levels the chart draws, and where their labels go so that none covers another. */
import type { Candle, Dir, LabChart, Pattern, PriceLevel, Zone } from "@/lib/swing/api";

export interface BreakLine {
  type: string;
  dir: Dir;
  level: number;
  from: number;
  to: number;
}
export interface Tag {
  /** Height of the price it names. */
  y: number;
  text: string;
  token: string;
  strong?: boolean;
}

/** The two nearest zones above the price and the two nearest below it. */
export function nearZones(zones: readonly Zone[]): Zone[] {
  const side = (keep: (z: Zone) => boolean) => zones.filter(keep).sort((a, b) => Math.abs(a.dist_pct) - Math.abs(b.dist_pct)).slice(0, 2);
  return [...side((z) => z.dist_pct > 0), ...side((z) => z.dist_pct <= 0)];
}

const TAGS: Record<string, string> = { BB: "Breaker", PB: "Propulsion", BAG: "Breakaway" };
const NAMES: Record<string, string> = { OB: "Order block", BB: "Breaker block", PB: "Propulsion block", IFVG: "Inverted FVG", BPR: "Balanced range", BAG: "Breakaway gap" };
/** A zone's name; gaps share one colour, so theirs says which way it works. */
export function zoneName(z: Pick<Zone, "kind" | "dir">, group: "OB" | "FVG" | "SD", size: "short" | "tag" | "full"): string {
  if (group === "SD") return z.dir > 0 ? "Demand" : "Supply";
  const kind = z.kind ?? group;
  const name = (size === "tag" ? TAGS[kind] : size === "full" ? NAMES[kind] : undefined) ?? kind;
  return group === "FVG" ? `${name} ${z.dir > 0 ? "↑" : "↓"}` : name;
}

/** R1 is the nearest resistance, S1 the nearest support. */
export function namedLevels(levels: readonly PriceLevel[]): (PriceLevel & { label: string })[] {
  const near = [...levels].sort((a, b) => Math.abs(a.dist_pct) - Math.abs(b.dist_pct));
  return levels.map((l) => ({ ...l, label: `${l.side > 0 ? "S" : "R"}${near.filter((x) => x.side === l.side).indexOf(l) + 1}` }));
}

/** Two letters for the flag on the chart. */
export const PATTERN_FLAGS: Record<string, string> = {
  "Bullish engulfing": "BE", "Bearish engulfing": "BE", Hammer: "H", "Shooting star": "SS", "Morning star": "MS", "Evening star": "ES",
  "Piercing line": "PL", "Dark cloud cover": "DC", "Three white soldiers": "3W", "Three black crows": "3C",
  "Rising three methods": "3M", "Falling three methods": "3M", "Three inside up": "3I", "Three inside down": "3I", "Three outside up": "3O", "Three outside down": "3O",
  "Bullish kicker": "K", "Bearish kicker": "K", "Tweezer bottom": "TW", "Tweezer top": "TW", "Bullish harami": "HA", "Bearish harami": "HA", "Dragonfly doji": "DD", "Gravestone doji": "GD",
  "Inverted hammer": "IH", "Hanging man": "HM", "Doji after a fall": "D", "Doji after a rise": "D", "Bullish marubozu": "MZ", "Bearish marubozu": "MZ",
};
export const RECENT_PATTERNS = 6;
export const shownPatterns = (list: readonly Pattern[], all: boolean) => (all ? list : list.slice(-RECENT_PATTERNS));

/** Each break of structure as a line from the swing it broke to the candle that broke it. */
export function breakLines(candles: readonly Candle[], events: NonNullable<LabChart["read"]>["chart"]["events"], limit: number): BreakLine[] {
  const at = new Map(candles.map((c, i) => [c.time, i]));
  return (events ?? []).slice(-limit).flatMap((e) => {
    if (e.from !== undefined) return candles.length && e.time >= candles[0].time ? [{ type: e.type, dir: e.dir, level: e.level, from: e.from, to: e.time }] : [];
    const end = at.get(e.time);
    if (end === undefined) return [];
    let i = end - 1;
    while (i >= 0 && Math.abs((e.dir === "bull" ? candles[i].high : candles[i].low) - e.level) > e.level * 1e-6) i--;
    return [{ type: e.type, dir: e.dir, level: e.level, from: candles[i >= 0 ? i : Math.max(0, end - 8)].time, to: e.time }];
  });
}

/** The index of the candle a time falls in; the first candle for an earlier time. Brokers open some candles late, so times rarely match exactly. */
export function candleAt(candles: readonly Pick<Candle, "time">[], t: number): number {
  let lo = 0;
  let hi = candles.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (candles[mid].time <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Labels in one column, in price order, each at its price or as near as its neighbours allow. Prices off the pane get none. */
export function stackTags(tags: readonly Tag[], height: number, gap: number): (Tag & { at: number })[] {
  const out = tags
    .filter((t) => t.y >= 0 && t.y <= height)
    .sort((a, b) => a.y - b.y)
    .map((t) => ({ ...t, at: t.y }));
  // Neighbours that touch become one block, centred on its members' own heights.
  const blocks: { items: typeof out; mid: number }[] = [];
  const span = (b: { items: unknown[] }) => (b.items.length * gap) / 2;
  const place = (items: typeof out) => {
    const half = (items.length * gap) / 2;
    const mid = items.reduce((a, t) => a + t.y, 0) / items.length;
    return { items, mid: Math.max(half, Math.min(height - half, mid)) };
  };
  for (const t of out) {
    let b = place([t]);
    for (let p = blocks.at(-1); p && p.mid + span(p) > b.mid - span(b); p = blocks.at(-1)) {
      blocks.pop();
      b = place([...p.items, ...b.items]);
    }
    blocks.push(b);
  }
  for (const b of blocks) b.items.forEach((t, i) => (t.at = b.mid - span(b) + gap * (i + 0.5)));
  return out;
}
