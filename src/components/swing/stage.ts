/** Geometry and drawing of the Smart money stage: lines, ranking, threads to the tiles, beads and moving lights. */
import { getMarketSession } from "@/lib/options";
import type { SmLive, SmStock } from "@/lib/swing/api";
import { INDICES, clock, dayRange, sessionMinute, stretch, valueAt } from "@/lib/swing/calc";
import { sumFlow } from "@/lib/swing/flow";
import type { Ink } from "./useCanvas";

export type Focus = { type: "stock" | "sector"; key: string } | null;
export const matches = (s: SmStock, f: Focus) => !f || (f.type === "stock" ? s.sym === f.key : (s.groups ?? [s.sector]).includes(f.key));
export const pc = (v: number | null | undefined, d = 2) => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(d)}%`);

type P = [number, number];
type X = CanvasRenderingContext2D;
export const BEADS_H = 84;

/** What differs between the F&O stocks and the currency pairs. */
export interface StageView {
  cards: readonly string[];
  /** Drawn as dashed lines among the stocks. */
  lines: readonly string[];
  noun: string;
  /** Minutes since the session's start that the picture shows. */
  minute: () => number;
  clock: (m: number) => string;
  /** Minutes between two time labels, and the first one. */
  every: number;
  first: number;
  /** The beads' axis runs from minus to plus this many percent. */
  beads: number;
  /** The lines' axis reaches at least this far, percent. */
  least: number;
  amount: (v: number) => string;
  /** Whether this market trades now. */
  trading: (now: Date) => boolean;
}
export const crore = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: v < 10 ? 1 : 0 })} Cr`;
export const NSE_VIEW: StageView = { cards: INDICES, lines: ["SENSEX", "NIFTY", "BANKNIFTY"], noun: "F&O stocks", minute: () => sessionMinute(), clock, every: 60, first: 45, beads: 4, least: 0.4, amount: crore, trading: (now) => getMarketSession(now) === "open" };
/** Height of the volume strip under the lines. */
const STRIP = 62;

export type Geo = ReturnType<typeof geometry>;
/** Left to right: sector chips, the day's lines, the ranking, a gap for the threads, the tiles. */
export function geometry(W: number, moves: readonly number[], view: StageView = NSE_VIEW, volume = false) {
  const minute = view.minute();
  const narrow = W < 820;
  const H = narrow ? 440 : 640;
  const tilesW = narrow ? 0 : Math.round(W * 0.37);
  const rankW = narrow ? 46 : Math.round(W * 0.065);
  const chartR = W - tilesW - (narrow ? 26 : Math.round(W * 0.07)) - rankW;
  const chipsW = narrow ? 0 : 118;
  const L = chipsW + (narrow ? 38 : 34);
  const T = BEADS_H + 16;
  const B = H - 18 - (volume ? STRIP : 0);
  const { lo, hi } = dayRange(moves, view.least);
  const top = stretch(hi);
  const y = (v: number) => T + ((top - stretch(Math.max(lo, Math.min(hi, v)))) / (top - stretch(lo))) * (B - T);
  const x = (m: number) => L + (m / minute) * (chartR - L);
  return { W, H, narrow, tilesW, chipsW, L, T, B, chartR, rankR: chartR + rankW, view, volume, tilesL: W - tilesW, beadsW: narrow ? W - 74 : chartR + rankW, lo, hi, minute, x, y };
}

interface Thread { sym: string; flow: SmStock["flow"]; side: SmStock["side"]; rank: number; sx: number; sy: number; cx: number; tx: number; ty: number }

/** What the last drawing put where, for pointing and for the moving lights, and the values it glides from. */
export interface Scene {
  d: SmLive;
  geo: Geo;
  focus: Focus;
  ink: Ink;
  /** Middle of a stock's tile inside the stage, or null when it has none. */
  tileY: (sym: string) => number | null;
  /** 0 to 1: how far the glide from the previous reading has come. */
  glide: number;
  from: Map<string, P>;
  lines: Map<string, P[]>;
  rows: { s: SmStock; y: number; h: number }[];
  threads: Thread[];
  beads: { s: SmStock; x: number; y: number }[];
}

const between = (sc: Scene, s: SmStock, i: 0 | 1) => {
  const now = i ? s.disp : s.from_open;
  const f = sc.from.get(s.sym);
  return f ? f[i] + (now - f[i]) * (1 - Math.pow(1 - sc.glide, 3)) : now;
};

function smooth(x: X, pts: readonly P[]) {
  x.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) x.quadraticCurveTo(pts[i][0], pts[i][1], (pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2);
  const last = pts[pts.length - 1];
  x.lineTo(last[0], last[1]);
}
const line = (x: X, ...pts: P[]) => {
  x.beginPath();
  pts.forEach((p, i) => (i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])));
  x.stroke();
};
const dot = (x: X, cx: number, cy: number, r: number) => {
  x.beginPath();
  x.arc(cx, cy, r, 0, 7);
  x.fill();
};
/** Every third minute is enough for a line this wide. */
const thin = (path: readonly P[], g: Geo): P[] => path.filter((_, i) => i % 3 === 0).map(([m, v]) => [g.x(m), g.y(v)]);

export function drawStage(x: X, sc: Scene) {
  const { d, geo: g, focus: f, ink } = sc;
  const single = f?.type === "stock";
  const y0 = g.y(0);
  x.font = "10px Inter, sans-serif";
  x.fillStyle = ink("muted");
  x.strokeStyle = ink("line");
  x.lineWidth = 1;
  for (const v of [5, 3, 2, 1, 0.5, 0.2, 0.1, 0, -0.1, -0.2, -0.5, -0.75, -1, -1.5, -2, -3, -5]) {
    if (v > g.hi || v < g.lo || (Math.abs(v) === 0.1 && g.view.least >= 0.4)) continue;
    line(x, [g.L, g.y(v)], [g.chartR, g.y(v)]);
    x.fillText(`${v > 0 ? "+" : ""}${v}`, g.chipsW + 6, g.y(v) + 3);
  }
  const { every, first } = g.view;
  if (first) x.fillText(g.view.clock(0), g.x(0) - 14, g.H - 4);
  for (let m = first; m < g.minute; m += every) {
    line(x, [g.x(m), g.T], [g.x(m), g.volume ? g.H - 18 : g.B]);
    if (m < g.minute - every / 3) x.fillText(g.view.clock(m), g.x(m) - 14, g.H - 4);
  }
  x.fillStyle = ink("ink");
  x.fillText(g.view.clock(g.minute), g.chartR - 16, g.H - 4);
  if (g.volume) drawVolume(x, sc);
  x.fillStyle = ink("up");
  x.fillRect(g.L - 6, g.T, 2, y0 - g.T);
  x.fillStyle = ink("down");
  x.fillRect(g.L - 6, y0, 2, g.B - y0);

  sc.lines = new Map();
  for (const s of [...d.stocks].sort((a, b) => Number(matches(a, f)) - Number(matches(b, f)))) {
    const path = s.path ?? [];
    if (path.length < 2) continue;
    const now = between(sc, s, 0);
    const pts = [...thin(path, g), [g.x(path[path.length - 1][0]), g.y(now)] as P];
    sc.lines.set(s.sym, pts);
    const strong = s.rank <= 20;
    const on = matches(s, f);
    const tone = now >= 0 ? "up" : "down";
    x.strokeStyle = !f ? ink(tone, strong ? 0.9 : 0.28) : !on ? ink(tone, 0.08) : ink(single ? "ink" : tone);
    x.lineWidth = !f ? (strong ? 1.4 : 1) : !on ? 1 : single ? 2.6 : 1.8;
    x.beginPath();
    smooth(x, pts);
    x.stroke();
    if (f ? on : strong) {
      x.fillStyle = ink(single ? "ink" : tone);
      for (const [m] of s.read?.ev ?? []) if (m <= g.minute) dot(x, g.x(m), g.y(valueAt(path, m) ?? 0), 2.4);
    }
  }
  for (const k of g.view.lines) {
    const path = d.indices[k]?.path;
    if (!path || path.length < 2) continue;
    const pts = thin(path, g);
    x.setLineDash([5, 4]);
    x.lineWidth = 1.5;
    x.strokeStyle = ink("blue", f ? 0.25 : 1);
    x.beginPath();
    smooth(x, pts);
    x.stroke();
    x.setLineDash([]);
    const [ex, ey] = pts[pts.length - 1];
    x.font = "600 9.5px Inter, sans-serif";
    const tw = x.measureText(k).width;
    x.fillStyle = ink("card");
    x.fillRect(ex - tw - 10, ey - 7, tw + 6, 13);
    x.fillStyle = ink("blue");
    x.fillText(k, ex - tw - 7, ey + 3);
  }

  // The ranking: the strongest at the top, down to the zero line; the weakest at the bottom.
  const by = new Map(d.stocks.map((s) => [s.sym, s]));
  const side = (list: string[], y: number, h: number) => list.flatMap((k) => by.get(k) ?? []).map((s, i, all) => ({ s, y: y + ((i + 0.5) * h) / all.length, h: h / all.length }));
  const bull = side(d.bull, g.T, y0 - g.T);
  const bear = side([...d.bear].reverse(), y0, g.B - y0);
  sc.rows = [...bull, ...bear];
  const most = Math.max(1, ...d.stocks.map((s) => Math.abs(between(sc, s, 1))));
  for (const { s, y, h } of sc.rows) {
    const on = matches(s, f);
    const tone = s.side === "bull" ? "up" : "down";
    const len = Math.max(3, (Math.abs(between(sc, s, 1)) / most) * (g.rankR - g.chartR - 4));
    x.fillStyle = f && !on ? ink(tone, 0.12) : single ? ink("ink") : ink(s.rank <= 20 ? tone : `${tone}mid`);
    if (single && on) x.fillRect(g.chartR + 2, y - 1.5, Math.max(4, len), 3);
    else x.fillRect(g.chartR + 2, y - Math.max(0.6, h * 0.35), len, Math.max(1.2, h * 0.7));
  }
  x.strokeStyle = ink("ink");
  x.lineWidth = 1.5;
  for (const [a, b] of [[bull[0], bull[Math.min(19, bull.length - 1)]], [bear[Math.max(0, bear.length - 20)], bear[bear.length - 1]]]) {
    if (!a || !b) continue;
    const yA = a.y - a.h / 2 - 2;
    const yB = b.y + b.h / 2 + 2;
    line(x, [g.chartR + 6, yA], [g.chartR, yA], [g.chartR, yB], [g.chartR + 6, yB]);
    line(x, [g.rankR - 6, yA], [g.rankR, yA], [g.rankR, yB], [g.rankR - 6, yB]);
  }
  x.font = "9.5px Inter, sans-serif";
  x.fillStyle = ink("muted");
  x.fillText(String(d.stocks.length), g.chartR - 24, y0 - 3);
  x.fillText(String(bear.length), g.rankR + 3, y0 - 3);

  sc.threads = [];
  const widest = Math.max(...d.stocks.map((s) => s.flow?.total ?? 0), 0);
  const cx = (g.rankR + g.tilesL) / 2;
  for (const { s, y } of sc.rows) {
    const ty = g.narrow || s.rank > 20 || !matches(s, f) ? null : sc.tileY(s.sym);
    if (ty === null) continue;
    const tx = g.tilesL - 2;
    x.strokeStyle = ink(single ? "ink" : s.side === "bull" ? "up" : "down");
    x.lineWidth = single ? 2 : widest ? 0.6 + 3.4 * Math.sqrt((s.flow?.total ?? 0) / widest) : 1;
    x.setLineDash(single ? [] : [4, 3]);
    x.beginPath();
    x.moveTo(g.rankR, y);
    x.bezierCurveTo(cx, y, cx, ty, tx, ty);
    x.stroke();
    sc.threads.push({ sym: s.sym, flow: s.flow, side: s.side, rank: s.rank, sx: g.rankR, sy: y, cx, tx, ty });
  }
  x.setLineDash([]);

  // The zero line runs on into the gap between the rising and the falling tiles.
  const mid = g.H / 2;
  x.strokeStyle = x.fillStyle = ink("blue");
  x.lineWidth = 1.6;
  x.beginPath();
  x.moveTo(g.L, y0);
  x.lineTo(g.rankR, y0);
  if (!g.narrow) {
    x.bezierCurveTo(cx, y0, cx, mid, g.tilesL, mid);
    x.lineTo(g.W, mid);
  }
  x.stroke();
  for (const [a, b] of [[g.x(Math.min(g.minute * 0.55, 200)), y0], [g.chartR, y0], [g.rankR, y0], ...(g.narrow ? [] : [[g.tilesL, mid]])]) dot(x, a, b, 3);
}

/** Strongest and weakest sector with at least three stocks. */
export function edgeSectors(d: SmLive) {
  const real = d.sectors.filter((s) => s.name !== "OTHERS" && s.n >= 3);
  return { lead: real[0], lag: real[real.length - 1] };
}

/** Money traded in each candle: rising ones above the line, falling ones below, for the stock or sector pointed at or for all. */
function drawVolume(x: X, { d, geo: g, focus: f, ink }: Scene) {
  const rows = sumFlow(d.stocks.filter((s) => matches(s, f))).filter(([m]) => m <= g.minute);
  const top = g.B + 14;
  const base = g.H - 20;
  const most = Math.max(...rows.map(([, up, down]) => up + down), 0);
  const w = rows.length > 1 ? Math.max(1, (g.x(rows[1][0]) - g.x(rows[0][0])) * 0.72) : 3;
  if (most)
    for (const [m, up, down] of rows) {
      const [hu, hd] = [up, down].map((v) => (v / most) * (base - top));
      const left = g.x(m) - w;
      x.fillStyle = ink("down", 0.75);
      x.fillRect(left, base - hd, w, hd);
      x.fillStyle = ink("up", 0.75);
      x.fillRect(left, base - hd - hu, w, hu);
    }
  const [up, down] = rows.reduce(([a, b], r) => [a + r[1], b + r[2]], [0, 0]);
  x.font = "600 10px Inter, sans-serif";
  x.fillStyle = ink("ink");
  x.fillText(`Volume${f ? ` ${f.key}` : ""}`, g.L, top - 3);
  const gap = x.measureText(`Volume${f ? ` ${f.key}` : ""}`).width + 10;
  const text = `${g.view.amount(up)} in rising candles, `;
  x.fillStyle = ink("up");
  x.fillText(text, g.L + gap, top - 3);
  x.fillStyle = ink("down");
  x.fillText(`${g.view.amount(down)} in falling`, g.L + gap + x.measureText(text).width, top - 3);
  x.font = "10px Inter, sans-serif";
}

/** Where a move falls on the beads' axis, which ends at `most` percent. */
export const beadX = (v: number, w: number, most: number) => 20 + ((Math.max(-most, Math.min(most, v)) + most) / (2 * most)) * (w - 42);

/** One bead a stock with a tail to where it was; indices as dots, best and worst sector as diamonds. */
export function drawBeads(x: X, sc: Scene) {
  const { d, focus: f, ink } = sc;
  const w = sc.geo.beadsW;
  const R = w - 22;
  const ax = BEADS_H - 26;
  const end = sc.geo.view.beads;
  const px = (v: number) => beadX(v, w, end);
  const single = f?.type === "stock";
  x.strokeStyle = ink("line");
  x.lineWidth = 1;
  line(x, [20, ax], [R, ax]);
  line(x, [px(0), 4], [px(0), BEADS_H]);
  x.fillStyle = ink("muted");
  x.font = "9px Inter, sans-serif";
  x.fillText(`-${end}%`, 0, ax + 3);
  x.fillText(`+${end}%`, R + 3, ax + 3);
  for (let v = -end * 0.75; v < end; v += end / 4) if (v) line(x, [px(v), ax - 3], [px(v), ax + 3]);
  const stack = new Map<number, number>();
  sc.beads = [];
  for (const { s, v } of d.stocks.map((s) => ({ s, v: between(sc, s, 0) })).sort((a, b) => Math.abs(a.v) - Math.abs(b.v))) {
    const bx = Math.round(px(v) / 6) * 6;
    const k = (stack.get(bx) ?? 0) + 1;
    stack.set(bx, k);
    const up = v >= 0;
    const by = up ? ax - 6 * k : ax + 6 * k;
    if (by < 2 || by > BEADS_H - 2) continue;
    const on = matches(s, f);
    const tone = up ? "up" : "down";
    if (s.trail !== null && s.trail !== undefined && Math.abs(s.trail - v) > 0.0375 * end && on) {
      const tail = x.createLinearGradient(px(s.trail), 0, bx, 0);
      tail.addColorStop(0, ink(tone, 0));
      tail.addColorStop(1, ink(tone, 0.35));
      x.strokeStyle = tail;
      x.lineWidth = 3;
      line(x, [px(s.trail), by], [bx, by]);
    }
    x.fillStyle = f && !on ? ink(tone, 0.15) : ink(single ? "ink" : tone);
    dot(x, bx, by, single && on ? 4.5 : 2.6);
    sc.beads.push({ s, x: bx, y: by });
    if (single && on) {
      x.font = "600 10px Inter, sans-serif";
      x.fillText(`${s.sym} ${pc(v)}`, Math.min(R - 90, bx - 30), up ? by - 8 : by + 16);
    }
  }
  for (const [sym, tone] of [[d.bull[0], "up"], [d.bear[0], "down"]]) {
    const b = sc.beads.find((q) => q.s.sym === sym);
    if (!b) continue;
    x.strokeStyle = ink(tone);
    x.lineWidth = 2;
    x.beginPath();
    x.arc(b.x, b.y, 6, 0, 7);
    x.stroke();
  }
  x.fillStyle = ink("ink");
  for (const k of sc.geo.view.cards) if (d.indices[k]) dot(x, px(d.indices[k].from_open), ax, 3);
  const { lead, lag } = edgeSectors(d);
  x.lineWidth = 1;
  for (const s of [lag, lead]) {
    if (!s) continue;
    const c = px(s.pct);
    x.beginPath();
    x.moveTo(c, ax - 5);
    x.lineTo(c + 5, ax);
    x.lineTo(c, ax + 5);
    x.lineTo(c - 5, ax);
    x.fill();
    x.setLineDash([2, 2]);
    x.strokeStyle = ink("muted");
    line(x, [c, ax - 6], [c, 14]);
    x.setLineDash([]);
  }
}

/** Most lights one stock can have, and the volume (× a normal day) each stands for. */
const LIGHTS = 5;
const PER_LIGHT = 0.4;

/**
 * Slow lights along each stock's line from the open to now, then down its thread. `t` in seconds. More lights mean
 * more volume than usual; a light swells where much was traded, and is green in a rising candle, red in a falling one.
 */
export function drawLights(x: X, sc: Scene, t: number) {
  const { ink } = sc;
  for (const c of sc.threads) {
    const pts = sc.lines.get(c.sym);
    if (!pts || pts.length < 2) continue;
    const bars = c.flow?.bars;
    const peak = bars ? Math.max(...bars.map((b) => b[1])) : 0;
    const count = c.flow ? Math.max(1, Math.min(LIGHTS, Math.round((c.flow.rel ?? PER_LIGHT) / PER_LIGHT))) : 1;
    for (let n = 0; n < count; n++) {
      const at = ((t * 0.18) / 4 + c.rank * 0.05 + (n * 1.25) / count) % 1.25;
      let px: number;
      let py: number;
      if (at < 1) {
        const f = at * (pts.length - 1);
        const i = Math.min(pts.length - 2, Math.floor(f));
        px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * (f - i);
        py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * (f - i);
      } else {
        const k = (at - 1) / 0.25;
        const u = 1 - k;
        px = u * u * u * c.sx + 3 * u * k * c.cx + k * k * k * c.tx; // both handles share cx
        py = u * u * (u + 3 * k) * c.sy + k * k * (k + 3 * u) * c.ty;
      }
      // Along the line the light shows its candle's volume; on the thread, the whole day's direction.
      const bar = at < 1 && bars?.length ? bars[Math.min(bars.length - 1, Math.floor(at * bars.length))] : null;
      const up = bar ? bar[2] > 0 : c.flow ? c.flow.net >= 0 : c.side === "bull";
      const size = bar && peak ? 1.4 + 3.6 * Math.sqrt(bar[1] / peak) : 2.2;
      const tone = up ? "up" : "down";
      x.fillStyle = ink(tone, 0.18);
      dot(x, px, py, size * 2.2);
      x.fillStyle = ink(tone);
      dot(x, px, py, size);
    }
  }
}

/** The stock under the pointer: a bead, a bar of the ranking or the nearest line. */
export function stockAt(sc: Scene, mx: number, my: number): string | null {
  const g = sc.geo;
  let best: string | null = null;
  if (my < BEADS_H && mx < g.rankR) {
    let near = 8;
    for (const b of sc.beads) {
      const gap = Math.hypot(b.x - mx, b.y - my);
      if (gap < near) [near, best] = [gap, b.s.sym];
    }
  } else if (mx >= g.chartR && mx <= g.rankR) best = sc.rows.find((r) => Math.abs(r.y - my) <= Math.max(2, r.h / 2))?.s.sym ?? null;
  else if (mx > g.L && mx < g.chartR) {
    let near = 9;
    for (const [sym, pts] of sc.lines)
      for (const [a, b] of pts) if (Math.abs(a - mx) <= 7 && Math.abs(b - my) < near) [near, best] = [Math.abs(b - my), sym];
  }
  return best;
}
