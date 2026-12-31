/** Drawing arithmetic of the swing pages. The market numbers themselves come from the engine. */
import { isTradingDay, istDateString } from "@/lib/options/time";
import type { Candle, HorizonData, HorizonSector, LabTf, Quote, SectorData, SmLive, SmStock, StockRow } from "./api";

export const INDICES = ["NIFTY", "BANKNIFTY", "SENSEX"] as const;
const INDEX_SET = new Set<string>([...INDICES, "FINNIFTY", "MIDCPNIFTY"]);
export const isIndex = (s: string) => INDEX_SET.has(s) || s.startsWith("^");

/** Minutes since 09:15 IST, kept inside the 375-minute session. Before the open and on days without one the whole last session is shown. */
export function sessionMinute(now = Date.now()): number {
  const m = Math.floor(((now / 1000 + 19_800) % 86_400) / 60) - 555;
  return m < 0 || !isTradingDay(istDateString(new Date(now))) ? 375 : Math.max(1, Math.min(375, m));
}

/** Minute of the session → "13:05". */
export function clock(m: number): string {
  const t = 555 + m;
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

/** Small moves stay readable next to large ones. */
export const stretch = (v: number) => Math.sign(v) * Math.log1p(Math.abs(v) / 0.12);

/** The axis follows the day: as far as the stocks went, with the outliers clipped. */
export function dayRange(moves: readonly number[], least = 0.4): { lo: number; hi: number } {
  const v = [...moves].sort((a, b) => a - b);
  const q = (f: number) => v[Math.floor(f * (v.length - 1))] ?? 0;
  return { hi: Math.max(least, Math.min(8, q(0.985))), lo: Math.min(-least, Math.max(-8, q(0.015))) };
}

/** Last value of a [minute, value] path at or before minute m. */
export function valueAt(path: readonly (readonly [number, number | null])[], m: number): number | null {
  let v: number | null = null;
  for (const [min, x] of path) if (min <= m && x !== null) v = x;
  return v;
}

/**
 * The engine sends every stock's full path only when asked (1.8 MB); in between, the newest reading
 * extends the stored path.
 */
export function mergePaths(next: SmLive, paths: Map<string, [number, number][]>, full: boolean, minute: number): SmLive {
  const stocks = next.stocks.map((s): SmStock => {
    const path = (full ? s.path : paths.get(s.sym))?.slice() ?? [];
    const last = path[path.length - 1];
    if (last && last[0] >= minute) path[path.length - 1] = [last[0], s.from_open];
    else path.push([minute, s.from_open]);
    paths.set(s.sym, path);
    return { ...s, path };
  });
  return { ...next, stocks };
}

const TF_SEC: Record<Exclude<LabTf, "1d">, number> = { "1m": 60, "5m": 300, "15m": 900, "60m": 3600 };
const istDay = (s: number) => Math.floor((s + 19_800) / 86_400);

/** The newest price put on the last candle, or on a new one when its time has come. */
export function applyQuote(candles: readonly Candle[], q: Quote, tf: LabTf): Candle | null {
  const last = candles[candles.length - 1];
  if (!last || !q.ltp) return null;
  let t: number;
  if (tf === "1d") {
    t = istDay(q.time) === istDay(last.time) ? last.time : istDay(q.time) * 86_400 + 13_500; // 09:15 IST
  } else {
    const sec = TF_SEC[tf];
    const off = 13_500 % sec;
    t = Math.floor((q.time - off) / sec) * sec + off;
  }
  if (t > last.time) return { time: t, open: q.ltp, high: q.ltp, low: q.ltp, close: q.ltp };
  return { ...last, high: Math.max(last.high, q.ltp), low: Math.min(last.low, q.ltp), close: q.ltp };
}

/** The map at a past minute of today: every sector, its 30-minute-old position and NIFTY as they were then. */
export function mapAt(d: HorizonData, at: number | null): { sectors: HorizonSector[]; nifty: number | null } {
  if (at === null) return { sectors: d.sectors.filter((s) => s.v !== null), nifty: d.nifty.v };
  return {
    nifty: valueAt(d.snaps.map((s) => [s.m, s.nifty]), at),
    sectors: d.sectors.map((s) => ({ ...s, v: valueAt(s.path, at), trail: valueAt(s.path, at - 30) })).filter((s) => s.v !== null),
  };
}

/** The next recorded minute of the replay; null when the recording ends. */
export const nextSnap = (snaps: HorizonData["snaps"], at: number): number | null => snaps.find((s) => s.m > at)?.m ?? null;

export interface Bubble extends HorizonSector {
  v: number;
  x: number;
  y: number;
  r: number;
}

const radiusOf = (sectors: readonly HorizonSector[]) => {
  const max = Math.max(1, ...sectors.map((s) => s.size || 0));
  return (s: HorizonSector) => 17 + 24 * Math.sqrt((s.size || max * 0.05) / max);
};

export type Column = { name: string; x: number; w: number };

/** One column a group, a third of the width shared equally and the rest by how much room its bubbles need. */
export function groupColumns(sectors: readonly HorizonSector[], groups: readonly string[], left: number, right: number): Column[] {
  const radius = radiusOf(sectors);
  const need = groups.map((g) => sectors.filter((s) => s.group === g).reduce((a, s) => a + radius(s), 0));
  const total = need.reduce((a, b) => a + b, 0) || 1;
  let x = left;
  return groups.map((name, i) => {
    const w = (right - left) * (0.3 / groups.length + (0.7 * need[i]) / total);
    x += w;
    return { name, x: x - w, w };
  });
}

/** Bubbles in their group's column: height is the true move; only the sideways place gives way. */
export function placeBubbles(sectors: readonly HorizonSector[], columns: readonly Column[], y: (v: number) => number): Bubble[] {
  const radius = radiusOf(sectors);
  const out: Bubble[] = columns.flatMap(({ name, x, w }) => {
    const own = sectors.filter((s) => s.group === name).sort((a, b) => (b.v ?? 0) - (a.v ?? 0));
    return own.map((s, j) => ({
      ...s,
      v: s.v ?? 0,
      x: x + (w * (j + 1)) / (own.length + 1) + (j % 2 ? 8 : -8),
      y: y(s.v ?? 0),
      r: radius(s),
    }));
  });
  for (let it = 0; it < 80; it++) {
    let moved = false;
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        const dx = b.x - a.x;
        const need = a.r + b.r + 4;
        const dist = Math.hypot(dx, b.y - a.y);
        if (dist < need) {
          const push = ((need - dist) / 2) * (dx >= 0 ? 1 : -1);
          a.x -= push;
          b.x += push;
          moved = true;
        }
      }
    for (const s of out) {
      const c = columns.find((k) => k.name === s.group);
      if (c) s.x = Math.max(c.x + s.r + 2, Math.min(c.x + c.w - s.r - 2, s.x));
    }
    if (!moved) break;
  }
  return out;
}

/** Runs of days with the market filter off: [first day, last day]. */
export function cashPeriods(regime: readonly (readonly [string, boolean])[]): [string, string][] {
  const out: [string, string][] = [];
  let start: string | null = null;
  regime.forEach(([day, on], i) => {
    if (!on && start === null) start = day;
    if (start !== null && (on || i === regime.length - 1)) {
      out.push([start, day]);
      start = null;
    }
  });
  return out;
}

/** The first day of each year in the curve that starts within it, for the time axis. */
export const yearStarts = (days: readonly string[]) => days.filter((d, i) => i > 0 && d.slice(0, 4) !== days[i - 1].slice(0, 4));

/** Stocks drawn around one group; the rest are in the table under the map. */
export const WEB_STOCKS = 14;

export interface WebNode {
  s: StockRow;
  x: number;
  y: number;
  r: number;
  /** The label stands right (1) or left (-1) of the dot. */
  side: 1 | -1;
}
export interface WebGroup {
  g: SectorData["groups"][number];
  x: number;
  y: number;
  nodes: WebNode[];
}
type Rect = { x1: number; x2: number; y1: number; y2: number };

/** The room a stock takes: its dot and the name beside it. */
export function nodeRect({ s, x, y, r, side }: WebNode): Rect {
  const label = Math.max(44, s.sym.length * 7) + 6;
  return { x1: x - r - (side < 0 ? label : 0), x2: x + r + (side > 0 ? label : 0), y1: y - Math.max(r, 13), y2: y + Math.max(r, 13) };
}

/** A sector as a web: the index in the middle, its groups around it, their stocks around them, no name over another. */
export function sectorWeb(groups: SectorData["groups"], w: number, h: number, left = 0): { cx: number; cy: number; ring: number; groups: WebGroup[] } {
  const cx = left + (w - left) / 2;
  const cy = h / 2 + 10;
  const ring = Math.min((w - left) * 0.27, h * 0.29);
  const at = groups.map((g, i) => {
    const a = ((groups.length === 1 ? -90 : -125 + (i * 360) / groups.length) * Math.PI) / 180;
    return { g, a, x: cx + Math.cos(a) * ring * 1.1, y: cy + Math.sin(a) * ring * 0.92 };
  });
  const taken: Rect[] = [
    { x1: cx - 60, x2: cx + 60, y1: cy - 60, y2: cy + 60 },
    ...at.map(({ g, x, y }) => {
      const half = Math.max(g.n > WEB_STOCKS ? 100 : 68, g.name.length * 3.6);
      return { x1: x - half, x2: x + half, y1: y - 24, y2: y + 52 };
    }),
  ];
  const free = (b: Rect) => b.x1 >= left + 6 && b.x2 <= w - 6 && b.y1 >= 60 && b.y2 <= h - 36 && taken.every((t) => b.x1 >= t.x2 + 2 || b.x2 <= t.x1 - 2 || b.y1 >= t.y2 || b.y2 <= t.y1);
  return {
    cx,
    cy,
    ring,
    groups: at.map(({ g, a, x, y }) => {
      const shown = g.stocks.slice(0, WEB_STOCKS);
      const spread = Math.min(2.6, 0.4 + shown.length * 0.19);
      const nodes = shown.map((s, j): WebNode => {
        const want = a + (shown.length === 1 ? 0 : (j / (shown.length - 1) - 0.5) * spread);
        const spot = (t: number, d: number): WebNode => ({ s, x: x + Math.cos(t) * d, y: y + Math.sin(t) * d * 0.9, r: 6 + Math.min(10, Math.abs(s.pct ?? 0) * 2.2), side: Math.cos(t) >= 0 ? 1 : -1 });
        // The nearest free spot to its group, turning away from its own direction as little as possible.
        for (let d = 58; d < w; d += 10)
          for (let k = 0; k <= 32; k++) {
            const n = spot(want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.196, d);
            const b = nodeRect(n);
            if (!free(b)) continue;
            taken.push(b);
            return n;
          }
        return spot(want, 58);
      });
      return { g, x, y, nodes };
    }),
  };
}

/** The sector map's three views share one page: all sectors, one sector, one stock. */
export const sectorHref = (name: string) => `/sector-map?name=${encodeURIComponent(name)}`;
export const stockHref = (symbol: string) => `/sector-map?symbol=${encodeURIComponent(symbol)}`;

/** Exit rules of the intraday index system, by the engine's names. */
/** The one rule for stocks on 15-minute candles; the others read daily ones. */
export const CROSS_15 = "EMA 40/75 cross";
export const CROSS_EXITS: Record<string, string> = { rr2: "2R or the opposite cross", cross: "Opposite cross", trail3: "3-ATR trailing stop", trail6: "6-ATR trailing stop" };
export const INTRADAY_EXITS: Record<string, string> = { rr15: "Target 1.5R", rr2: "Target 2R", rr3: "Target 3R", trail: "Trailing stop", eod: "Hold to 15:15" };
