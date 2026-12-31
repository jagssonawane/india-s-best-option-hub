/** Candles with the smart-money layers and the backtested trades, drawn from the engine's reading. */
import { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPrimitivePaneRenderer,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type ISeriesPrimitive,
  type Logical,
  type SeriesAttachedParameter,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { Candle, LabChart, LabTf, Shape, Trade, TradesAnswer, Zone } from "@/lib/swing/api";
import { StudyLayer } from "@/components/chart/studyLayer";
import { AVERAGE_INKS } from "@/components/chart/averageInks";
import { pivotLevels, studyLines, type Studies } from "@/lib/chart/studies";
import { PATTERN_FLAGS, breakLines, candleAt, namedLevels, nearZones, shownPatterns, stackTags, zoneName, type BreakLine, type Tag } from "./chartLevels";
import type { SessionSpan } from "@/lib/desk/sessions";
import { useInk, type Ink } from "./useCanvas";

export type Layer = "ob" | "fvg" | "sd" | "structure" | "liquidity" | "range" | "vwap" | "trades" | "sr" | "patterns";
export type Layers = Partial<Record<Layer, boolean>>;

const VISIBLE: Record<LabTf | "30m" | "4h", number> = { "4h": 110, "1m": 150, "5m": 120, "15m": 110, "30m": 110, "60m": 110, "1d": 85 };
/** With more finished trades than this in view, their results would cover each other. */
const MAX_RESULTS = 25;
/** Free space right of the last candle, where the labels stand. */
const gutter = (w: number) => (w < 520 ? 78 : 172);
const AXIS_W = 66;
const TAG_H = 17;
const ist = (t: Time, o: Intl.DateTimeFormatOptions) => new Date(Number(t) * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...o });
const tick = (t: Time, type: TickMarkType) =>
  ist(
    t,
    type === TickMarkType.Year
      ? { year: "numeric" }
      : type === TickMarkType.Month
        ? { month: "short" }
        : type === TickMarkType.DayOfMonth
          ? { day: "numeric", month: "short" }
          : { hour: "2-digit", minute: "2-digit", hour12: false },
  );

interface Scene {
  data: Omit<LabChart, "tf"> & { tf: LabTf | "30m" | "4h" };
  layers: Layers;
  /** Every level the engine found, not only those near the price. */
  all: boolean;
  trades: TradesAnswer | null;
  hot: Trade | null;
  /** A chart pattern, drawn on daily candles. */
  shape?: Shape | null;
  /** The levels in `read` belong to this larger timeframe ("4H"), not to the candles shown: they keep their own times and prices. */
  plot?: { label: string; bias: number; range: { lo: number; hi: number; time?: number } | null; fit: boolean; digits: number };
  /** Forex session windows, shaded behind the candles. */
  sessions?: readonly SessionSpan[];
  /** Forex: what a level or a result means in pips or dollars, in place of percent and R. */
  words?: { level: (t: Trade, price: number) => string; result: (t: Trade) => string };
  ink: Ink;
}

/** Zones, trade boxes and a waiting setup's levels, painted by the chart itself so they move with it. */
class Overlay implements ISeriesPrimitive<Time> {
  scene: Scene | null = null;
  private at: SeriesAttachedParameter<Time> | null = null;
  attached(p: SeriesAttachedParameter<Time>) {
    this.at = p;
  }
  detached() {
    this.at = null;
  }
  show(scene: Scene) {
    this.scene = scene;
    this.at?.requestUpdate();
  }
  paneViews() {
    return [
      {
        zOrder: () => "bottom" as const,
        renderer: () => ({
          draw: (target: Parameters<IPrimitivePaneRenderer["draw"]>[0]) => target.useMediaCoordinateSpace(({ context, mediaSize }) => this.shade(context, mediaSize.width, mediaSize.height)),
        }),
      },
      {
        renderer: () => ({
          draw: (target: Parameters<IPrimitivePaneRenderer["draw"]>[0]) =>
            target.useMediaCoordinateSpace(({ context, mediaSize }) => this.paint(context, mediaSize.width, mediaSize.height)),
        }),
      },
    ];
  }
  private shade(x: CanvasRenderingContext2D, w: number, h: number) {
    if (!this.scene?.sessions?.length || !this.at) return;
    const { ink, sessions } = this.scene;
    const scale = this.at.chart.timeScale();
    const half = scale.options().barSpacing / 2;
    x.font = "600 10px Inter, sans-serif";
    x.textBaseline = "middle";
    for (const s of sessions) {
      const [i, j] = [scale.logicalToCoordinate(s.from as Logical), scale.logicalToCoordinate(s.to as Logical)];
      if (i === null || j === null) continue;
      const a = Math.max(0, i - half);
      const b = Math.min(w, j + half);
      if (b <= a) continue;
      x.fillStyle = ink(s.token, 0.09);
      x.fillRect(a, 0, b - a, h);
      x.fillStyle = ink(s.token, 0.7);
      x.fillRect(a, 0, b - a, 2);
      const name = [s.name, s.short].find((n) => x.measureText(n).width + 6 <= b - a);
      if (name) x.fillText(name, a + 3, 10);
    }
  }
  private paint(x: CanvasRenderingContext2D, w: number, h: number) {
    if (!this.scene || !this.at) return;
    const { data, layers, all, trades, hot, shape, plot, words, ink } = this.scene;
    const { chart, series } = this.at;
    const scale = chart.timeScale();
    const px = (t: number) => scale.timeToCoordinate(t as UTCTimestamp);
    /** Where a time of the larger timeframe stands on these candles: on the one it falls in. */
    const pt = (t: number) => (plot && data.candles.length ? scale.logicalToCoordinate(candleAt(data.candles, t) as Logical) : px(t));
    const money = (p: number) => (plot ? p.toFixed(plot.digits) : String(p));
    const own = plot ? `${plot.label} ` : "";
    const py = (p: number) => series.priceToCoordinate(p);
    const short = w < 520;
    const edge = w - gutter(w) + 8; // The label column starts here; zones and lines end here.
    const tags: Tag[] = [];
    x.font = "600 11px Inter, sans-serif";
    x.textBaseline = "middle";
    const line = (x1: number, y1: number, x2: number, y2: number, token: string, dash: number[] = [], width = 1) => {
      x.setLineDash(dash);
      x.strokeStyle = ink(token);
      x.lineWidth = width;
      x.beginPath();
      x.moveTo(x1, y1);
      x.lineTo(x2, y2);
      x.stroke();
      x.setLineDash([]);
    };
    const level = (price: number | null | undefined, from: number, token: string, text: string, dash: number[], strong = false) => {
      const y = price === null || price === undefined ? null : py(price);
      if (y === null) return;
      line(Math.min(from, edge), y, edge, y, token, dash, strong ? 1.5 : 1);
      tags.push({ y, text: short ? text : `${text} ${money(price as number)}`, token, strong });
    };

    const read = data.read;
    const zones = (list: Zone[] | undefined, kind: "OB" | "FVG" | "SD", token: (z: Zone) => string) => {
      for (const z of all ? (list ?? []) : nearZones(list ?? [])) {
        const a = Math.max(0, pt(z.time) ?? 0);
        const y1 = py(z.hi);
        const y2 = py(z.lo);
        if (y1 === null || y2 === null) continue;
        const used = z.tested; // Price has been back once: a weaker level.
        const name = plot ? `${kind} ${z.dir > 0 ? "↑" : "↓"}` : zoneName(z, kind, short ? "short" : "tag");
        x.fillStyle = ink(token(z), used ? 0.07 : 0.2);
        x.fillRect(a, y1, Math.max(0, edge - a), Math.max(2, y2 - y1));
        // The part price has not been in yet stays stronger.
        const yl = z.left === undefined ? null : py(z.left);
        if (yl !== null) {
          x.fillStyle = ink(token(z), 0.1);
          if (z.dir > 0) x.fillRect(a, yl, Math.max(0, edge - a), Math.max(0, y2 - yl));
          else x.fillRect(a, y1, Math.max(0, edge - a), Math.max(0, yl - y1));
        }
        if (kind === "SD") {
          x.strokeStyle = ink(token(z), 0.6);
          x.lineWidth = 1;
          x.setLineDash([3, 3]);
          x.strokeRect(a, y1, Math.max(0, edge - a), Math.max(2, y2 - y1));
          x.setLineDash([]);
        }
        x.fillStyle = ink(token(z), used ? 0.5 : 1);
        x.fillRect(a, y1, a < edge ? 2 : 0, Math.max(2, y2 - y1));
        tags.push({ y: (y1 + y2) / 2, text: short ? `${own}${name}` : `${own}${name} ${money(z.lo)}–${money(z.hi)}`, token: token(z) });
      }
    };
    if (layers.fvg) zones(read?.chart.fvgs, "FVG", () => "zone");
    if (layers.ob) zones(read?.chart.obs, "OB", (z) => (z.dir > 0 ? "up" : "down"));

    if (layers.sd) zones(read?.chart.sds, "SD", (z) => (z.dir > 0 ? "up" : "down"));

    if (layers.sr)
      for (const l of namedLevels(data.signs?.levels ?? [])) {
        if (!all && !/[12]$/.test(l.label)) continue;
        const [y1, y2] = [py(l.hi), py(l.lo)];
        if (y1 === null || y2 === null) continue;
        const token = l.side > 0 ? "up" : "down";
        x.fillStyle = ink(token, 0.14);
        x.fillRect(0, y1, edge, Math.max(2, y2 - y1));
        tags.push({ y: (y1 + y2) / 2, text: short ? l.label : `${l.label} ${l.lo === l.hi ? money(l.lo) : `${money(l.lo)}–${money(l.hi)}`}`, token, strong: true });
      }

    // The newest names go first; an older one that would cover them stays a bare line.
    const placed: { a: number; b: number; y: number }[] = [];
    const breaks = (list: BreakLine[], ink4: (e: BreakLine) => string, plain: string, reach = Infinity) => {
      for (const e of list.reverse()) {
        const start = pt(e.from);
        const b = pt(e.to);
        const y = py(e.level);
        if (start === null || b === null || y === null || b < 0 || start > w) continue;
        const a = Math.max(start, b - reach);
        const token = ink4(e);
        const turn = e.type !== plain;
        line(a, y, b, y, token, turn ? [] : [4, 3], turn ? 1.8 : 1.2);
        const name = own + e.type;
        const half = x.measureText(name).width / 2;
        // A line that began left of the view keeps its name in view.
        const mid = Math.max((Math.max(a, 0) + b) / 2, half + 4);
        const ty = y + (e.dir === "bull" ? -8 : 9);
        if (placed.some((p) => mid - half < p.b + 4 && mid + half > p.a - 4 && Math.abs(p.y - ty) < 13)) continue;
        placed.push({ a: mid - half, b: mid + half, y: ty });
        x.lineWidth = 3;
        x.strokeStyle = ink("card");
        x.strokeText(name, mid - half, ty);
        x.fillStyle = ink(token);
        x.fillText(name, mid - half, ty);
      }
    };
    if (layers.structure) breaks(breakLines(data.candles, read?.chart.events, all ? 40 : 6), (e) => (e.dir === "bull" ? "up" : "down"), "BOS");
    if (layers.liquidity) {
      const runs = (read?.chart.runs ?? []).filter((e) => all || !e.minor);
      breaks(breakLines(data.candles, runs, all ? 40 : 4), () => "gold", "Sweep", 90); // A level can be weeks old: only its end is drawn.
    }

    const range = plot ? null : read?.range;
    if (layers.range && range) {
      const [y1, y2, mid] = [py(range.hi), py(range.lo), py((range.lo + range.hi) / 2)];
      const from = Math.max(0, pt(range.time) ?? 0);
      if (y1 !== null && y2 !== null && mid !== null && from < edge) {
        for (const [top, end, token, name] of [[y1, mid, "down", "Premium"], [mid, y2, "up", "Discount"]] as const) {
          x.fillStyle = ink(token, 0.05);
          x.fillRect(from, top, edge - from, end - top);
          x.fillStyle = ink(token, 0.8);
          if (end - top > 16) x.fillText(name, from + 5, token === "down" ? top + 9 : end - 8);
        }
        line(from, mid, edge, mid, "blue", [1, 3]);
        tags.push({ y: mid, text: short ? "50%" : `50% ${money(+((range.lo + range.hi) / 2).toPrecision(7))}`, token: "blue" });
      }
    }

    if (layers.range && plot?.range) {
      const { lo, hi } = plot.range;
      const back = (part: number) => (plot.bias < 0 ? lo + part * (hi - lo) : hi - part * (hi - lo));
      const [y1, y2] = [py(back(0.62)), py(back(0.79))];
      const from = plot.range.time === undefined ? Math.max(0, edge - (w - gutter(w)) * 0.35) : Math.min(edge, Math.max(0, pt(plot.range.time) ?? 0));
      if (y1 !== null && y2 !== null) {
        x.fillStyle = ink("blue", 0.1);
        x.fillRect(from, Math.min(y1, y2), edge - from, Math.abs(y2 - y1));
        tags.push({ y: (y1 + y2) / 2, text: short ? "OTE" : `${own}OTE ${[back(0.62), back(0.79)].sort((p, q) => p - q).map(money).join("–")}`, token: "blue" });
      }
      const mid = py((lo + hi) / 2);
      if (mid !== null) {
        line(from, mid, edge, mid, "blue", [1, 3]);
        tags.push({ y: mid, text: short ? "50%" : `${own}50% ${money((lo + hi) / 2)}`, token: "blue" });
      }
    }

    const lq = read?.liquidity;
    if (layers.liquidity && lq) {
      const from = Math.max(0, edge - (w - gutter(w)) * 0.35);
      for (const l of lq.levels ?? []) level(l.price, l.time === undefined ? from : Math.max(0, pt(l.time) ?? 0), "gold", l.label, [2, 3]);
      level(lq.pdh, from, "gold", "PDH", [2, 3]);
      level(lq.pdl, from, "gold", "PDL", [2, 3]);
      // On daily candles the opening range is only today's high and low.
      if (data.tf !== "1d") {
        level(lq.or_hi, from, "muted", short ? "ORH" : "Open range", [2, 3]);
        level(lq.or_lo, from, "muted", short ? "ORL" : "Open range", [2, 3]);
      }
    }

    if (shape && shape.sym === data.sym && data.tf === "1d") {
      const token = shape.side > 0 ? "up" : "down";
      const spot = ([t, p]: [number, number]) => [scale.logicalToCoordinate(candleAt(data.candles, t) as Logical), py(p)] as const;
      const join = (list: [number, number][], ink4: string, dash: number[], width: number) =>
        list.slice(1).forEach((to, i) => {
          const [[x1, y1], [x2, y2]] = [spot(list[i]), spot(to)];
          if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) line(x1, y1, x2, y2, ink4, dash, width);
        });
      const candle = shape.kind === "candle";
      if (candle) {
        const [[x1, y1], [x2, y2]] = [spot(shape.points[0]), spot(shape.points[1])];
        const half = scale.options().barSpacing / 2;
        if (x1 !== null && y1 !== null && x2 !== null && y2 !== null) {
          x.fillStyle = ink(token, 0.18);
          x.fillRect(x1 - half, y1 - 4, x2 - x1 + 2 * half, y2 - y1 + 8);
        }
      } else if (shape.kind !== "line") join(shape.points, "blue", [], 1.5);
      join(shape.edge, token, [], 2);
      for (const p of candle ? [] : shape.points) {
        const [cx, cy] = spot(p);
        if (cx === null || cy === null) continue;
        x.fillStyle = ink("blue");
        x.beginPath();
        x.arc(cx, cy, 3.5, 0, 2 * Math.PI);
        x.fill();
      }
      const end = spot(shape.edge[1])[0] ?? edge;
      level(shape.line, end, token, candle ? (shape.side > 0 ? "Confirms above" : "Confirms below") : shape.state === "broke" ? "Broke at" : "Line", [6, 4], true);
      level(shape.stop, end, "muted", "Stop", [6, 4]);
      level(shape.target, end, "blue", "Height target", [6, 4]);
    }

    if (layers.trades && trades?.sym === data.sym) {
      // Signed as the trade's own gain: a sale's target lies under its entry and is still a profit.
      const from = (t: Trade, price: number) => {
        if (words) return words.level(t, price);
        const p = (price / t.p_in - 1) * 100 * t.side;
        return `${p > 0 ? "+" : "−"}${Math.abs(p).toFixed(1)}%`;
      };
      const st = trades.state;
      if (st?.state === "FORMING") {
        const mid = Math.max(0, edge - (w - gutter(w)) * 0.35);
        level(st.trigger, mid, "blue", "Buy above", [6, 4], true);
        level(st.stop, mid, "down", "Stop", [6, 4], true);
        level(st.target, mid, "up", "Target", [6, 4], true);
      }
      const lastBar = data.candles[data.candles.length - 1];
      const view = scale.getVisibleRange();
      const crowded = !!view && trades.trades.filter((t) => t.t_in <= Number(view.to) && (t.t_out ?? t.t_in) >= Number(view.from)).length > MAX_RESULTS;
      for (const t of trades.trades) {
        const open = t.status !== "CLOSED";
        const a = t.status === "SIGNAL" && lastBar ? px(lastBar.time) : px(t.t_in);
        const end = open ? edge : t.t_out === undefined ? null : px(t.t_out);
        const yE = py(t.p_in);
        const yS = py(t.stop);
        if (a === null || end === null || yE === null || yS === null) continue;
        const b = open ? Math.max(a, end) : Math.max(a + 6, end);
        if (!open && (b < 0 || a > w)) continue;
        const yT = t.target === null ? null : py(t.target);
        const won = (t.R ?? 0) > 0;
        const token = open ? "blue" : won ? "up" : "down";
        // A finished trade is a path and its result; its box shows while its row is pointed at.
        if (open || hot === t) {
          if (yT !== null) {
            x.fillStyle = ink("up", 0.16);
            x.fillRect(a, Math.min(yE, yT), b - a, Math.abs(yT - yE));
          }
          x.fillStyle = ink("down", 0.16);
          x.fillRect(a, Math.min(yE, yS), b - a, Math.abs(yS - yE));
        }
        if (open) {
          level(t.p_in, a, "blue", t.side > 0 ? "Buy" : "Sell", [], true);
          level(t.stop, a, "down", short ? "Stop" : `Stop ${from(t, t.stop)}`, [], true);
          level(t.target, a, "up", short || t.target === null ? "Target" : `Target ${from(t, t.target)}`, [], true);
          continue;
        }
        const yX = t.p_out === undefined ? null : py(t.p_out);
        if (yX === null) continue;
        line(a, yE, b, yX, token, [3, 3], hot === t ? 2.2 : 1.4);
        if (crowded && hot !== t) continue;
        const text = words ? `${t.side > 0 ? "Buy" : "Sell"} ${words.result(t)}` : `${t.side > 0 ? "" : "Short "}${won ? "+" : ""}${t.R}R${hot === t && t.pct !== undefined ? ` · ${t.pct > 0 ? "+" : ""}${t.pct}%` : ""}`;
        const tw = x.measureText(text).width + 10;
        const left = Math.max(2, Math.min(b - tw / 2, w - tw - 2));
        const top = Math.max(2, Math.min(h - TAG_H - 2, yX + (won === t.side > 0 ? -TAG_H - 14 : 14)));
        x.fillStyle = ink(token);
        x.fillRect(left, top, tw, TAG_H - 1);
        x.fillStyle = ink("card");
        x.fillText(text, left + 5, top + TAG_H / 2);
      }
    }

    for (const t of stackTags(tags, h, TAG_H)) {
      const left = edge + 12;
      if (Math.abs(t.at - t.y) > 1 || !t.strong) line(edge, t.y, left, t.at, t.token);
      else line(edge, t.y, left, t.y, t.token);
      const tw = Math.min(x.measureText(t.text).width + 10, w - left - 1);
      x.fillStyle = ink(t.strong ? t.token : "card");
      x.fillRect(left, t.at - TAG_H / 2 + 0.5, tw, TAG_H - 1);
      x.fillStyle = ink(t.strong ? "card" : t.token);
      x.fillText(t.text, left + 5, t.at + 0.5, w - left - 8);
    }
  }
}

/** The larger timeframe's nearest zone above and below the price, so that short candles still show where they stand. */
function plotPrices(s: Scene | null): number[] {
  if (!s?.plot?.fit) return [];
  const c = s.data.read?.chart;
  const zones = [...(s.layers.ob ? (c?.obs ?? []) : []), ...(s.layers.fvg ? (c?.fvgs ?? []) : [])].sort((a, b) => Math.abs(a.dist_pct) - Math.abs(b.dist_pct));
  return [zones.find((z) => z.dist_pct > 0), zones.find((z) => z.dist_pct <= 0)].flatMap((z) => (z ? [z.lo, z.hi] : []));
}

/** Prices of a waiting or running trade: the price scale always keeps them in view. */
function livePrices(s: Scene | null): number[] {
  if (!s?.layers.trades || s.trades?.sym !== s.data.sym) return [];
  const st = s.trades.state;
  return [...s.trades.trades.filter((t) => t.status !== "CLOSED").flatMap((t) => [t.stop, t.target, t.p_in]), ...(st?.state === "FORMING" ? [st.stop, st.target] : [])].filter(
    (v): v is number => typeof v === "number" && Number.isFinite(v),
  );
}

/** Stop and target of a pattern stay in view like those of a trade. */
const shapePrices = (s: Scene | null) => (s?.shape && s.shape.sym === s.data.sym && s.data.tf === "1d" ? [s.shape.stop, s.shape.target].filter((v) => v !== null) : []);

export interface SmartChartProps extends Omit<Scene, "ink"> {
  /** The candle being formed, from the newest price. */
  live: Candle | null;
  studies: Studies;
  /** The chosen strategy's moving averages, drawn in place of EMA 50 and 200. */
  averages?: readonly string[];
  /** Decimals of a price, when not the two of a rupee. */
  digits?: number;
  /** Bring this trade into view. */
  goTo: Trade | null;
  /** Start with all candles in view, not only the newest. */
  fit?: boolean;
}

export function SmartChart({ data, layers, all, trades, hot, shape, plot, sessions, words, live, goTo, studies, averages, digits = 2, fit = false }: SmartChartProps) {
  const box = useRef<HTMLDivElement>(null);
  const ink = useInk();
  const api = useRef<{ chart: IChartApi; candles: ISeriesApi<"Candlestick">; vwap: ISeriesApi<"Line">; marks: ISeriesMarkersPluginApi<Time>; lines: StudyLayer; overlay: Overlay; volume: ISeriesApi<"Histogram"> } | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const chart = createChart(box.current, {
      autoSize: true,
      timeScale: { timeVisible: true, tickMarkFormatter: tick },
      crosshair: { mode: 0 },
      localization: { timeFormatter: (t: Time) => ist(t, { day: "2-digit", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }) },
    });
    const overlay = new Overlay();
    const candles = chart.addSeries(CandlestickSeries, {
      borderVisible: false,
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
        const r = original();
        const extra = [...livePrices(overlay.scene), ...plotPrices(overlay.scene), ...shapePrices(overlay.scene)];
        if (!r?.priceRange || !extra.length) return r;
        return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...extra), maxValue: Math.max(r.priceRange.maxValue, ...extra) } };
      },
    });
    candles.attachPrimitive(overlay);
    const volume = chart.addSeries(HistogramSeries, { priceScaleId: "volume", priceFormat: { type: "volume" }, priceLineVisible: false, lastValueVisible: false });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.87, bottom: 0 } });
    chart.priceScale("right").applyOptions({ scaleMargins: { top: 0.06, bottom: 0.15 } });
    const vwap = chart.addSeries(LineSeries, { lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false });
    api.current = { chart, candles, vwap, marks: createSeriesMarkers(candles, []), lines: new StudyLayer(chart, candles), overlay, volume };
    return () => {
      api.current = null;
      chart.remove();
    };
  }, []);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.chart.applyOptions({
      layout: { background: { type: ColorType.Solid, color: ink("card") }, textColor: ink("muted"), fontFamily: "Inter, system-ui, sans-serif", fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { color: ink("line") } },
      timeScale: { borderColor: ink("line") },
      rightPriceScale: { borderColor: ink("line") },
    });
    a.candles.applyOptions({ upColor: ink("up"), wickUpColor: ink("up"), downColor: ink("down"), wickDownColor: ink("down") });
    a.vwap.applyOptions({ color: ink("blue") });
  }, [ink]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.candles.setData(data.candles.map(({ time, open, high, low, close }) => ({ time: time as UTCTimestamp, open, high, low, close })));
    a.volume.setData(
      data.candles.flatMap((c) => (c.volume ? [{ time: c.time as UTCTimestamp, value: c.volume, color: ink(c.close >= c.open ? "up" : "down", 0.35) }] : [])),
    );
    a.candles.applyOptions({ priceFormat: { type: "price", precision: digits, minMove: 10 ** -digits } });
    a.chart.priceScale("right").applyOptions({ autoScale: true });
  }, [data, ink, digits]);

  // VWAP is the engine's own layer here. The previous day comes from the engine too: these candles may not reach back to its start.
  useEffect(() => {
    const lq = data.read?.liquidity;
    const pivots = studies.pivots ? pivotLevels({ high: lq?.pdh ?? undefined, low: lq?.pdl ?? undefined, close: lq?.pdc ?? undefined }) : [];
    api.current?.lines.show(studyLines(data.candles, { ...studies, vwap: false }, String, averages), pivots, { averages: AVERAGE_INKS.map((k) => ink(k)), ema50: ink("gold"), ema200: ink("zone"), bb: ink("muted"), vwap: ink("blue"), pivots: ink("ink2") }, digits);
  }, [data, studies, averages, ink, digits]);

  // A refresh of the same chart must not move the view the reader chose.
  useEffect(() => {
    const n = data.candles.length;
    const w = Math.max(200, (box.current?.clientWidth ?? 0) - AXIS_W);
    const bars = fit ? n : Math.min(n, w < 520 ? 60 : VISIBLE[data.tf]);
    api.current?.chart.timeScale().applyOptions({ minBarSpacing: fit ? 0.05 : 0.5 });
    api.current?.chart.timeScale().setVisibleLogicalRange({ from: n - bars, to: n + (bars * gutter(w)) / (w - gutter(w)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.sym, data.tf]);

  useEffect(() => {
    // The chart throws on a candle older than its newest one, which can be an earlier live one.
    const last = api.current?.candles.data().at(-1);
    if (live && last && live.time >= (last.time as number)) api.current?.candles.update({ time: live.time as UTCTimestamp, open: live.open, high: live.high, low: live.low, close: live.close });
  }, [live, data]);

  useEffect(() => {
    const a = api.current;
    if (!a) return;
    a.overlay.show({ data, layers, all, trades, hot, shape, plot, sessions, words, ink });
    const read = data.read?.chart;
    a.vwap.setData(layers.vwap ? (read?.vwap ?? []).map((v) => ({ time: v.time as UTCTimestamp, value: v.value })) : []);
    const have = new Set(data.candles.map((c) => c.time));
    const marks: SeriesMarker<Time>[] = [];
    if (layers.trades && trades?.sym === data.sym)
      for (const t of trades.trades) {
        const long = t.side > 0;
        if (have.has(t.t_in)) marks.push({ time: t.t_in as UTCTimestamp, position: long ? "belowBar" : "aboveBar", color: ink("blue"), shape: long ? "arrowUp" : "arrowDown" });
        if (t.status === "CLOSED" && t.t_out !== undefined && have.has(t.t_out))
          marks.push({ time: t.t_out as UTCTimestamp, position: long ? "aboveBar" : "belowBar", color: ink((t.R ?? 0) > 0 ? "up" : "down"), shape: "circle" });
      }
    if (layers.patterns)
      for (const p of shownPatterns(data.signs?.patterns ?? [], all))
        if (have.has(p.time)) marks.push({ time: p.time as UTCTimestamp, position: p.side > 0 ? "belowBar" : "aboveBar", color: ink(p.side > 0 ? "up" : "down"), shape: "square", size: 0.6, text: PATTERN_FLAGS[p.name] ?? p.name });
    a.marks.setMarkers(marks.sort((p, q) => Number(p.time) - Number(q.time)));
  }, [data, layers, all, trades, hot, shape, plot, sessions, words, ink]);

  const first = shape && shape.sym === data.sym && data.tf === "1d" ? Math.min(shape.points[0][0], shape.edge[0][0]) : null;
  useEffect(() => {
    if (first === null) return;
    const n = data.candles.length;
    const w = Math.max(200, (box.current?.clientWidth ?? 0) - AXIS_W);
    const from = Math.max(0, Math.min(candleAt(data.candles, first) - 12, n - VISIBLE["1d"]));
    api.current?.chart.timeScale().setVisibleLogicalRange({ from, to: n + ((n - from) * gutter(w)) / (w - gutter(w)) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, data.sym, data.tf]);

  useEffect(() => {
    if (!goTo) return;
    const k = data.candles.findIndex((c) => c.time >= goTo.t_in);
    if (k < 0) return;
    // Near the newest candle the label column needs its room again.
    const w = Math.max(200, (box.current?.clientWidth ?? 0) - AXIS_W);
    const n = data.candles.length;
    const to = k + 60 < n ? k + 60 : n + ((n - k + 60) * gutter(w)) / (w - gutter(w));
    api.current?.chart.timeScale().setVisibleLogicalRange({ from: k - 60, to });
    // Only when a trade is picked: a refresh must not jump back to it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goTo]);

  return <div ref={box} role="group" aria-label={`${data.sym} candles, ${data.tf}`} className="absolute inset-0" />;
}
