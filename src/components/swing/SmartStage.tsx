/**
 * Every F&O stock on one stage, as Market Lab draws it: sector chips, the day's lines, the ranking, and dashed
 * threads to the 40 tiles. Pointing at one stock or sector follows it everywhere.
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Pause, Play } from "lucide-react";
import type { ShortRead, SmIndex, SmLive, SmStock } from "@/lib/swing/api";
import { usePreferences } from "@/lib/preferences";
import { useNow } from "@/hooks/useNow";
import { useRememberedToggle } from "@/lib/ui/useRememberedToggle";
import { cn } from "@/lib/utils";
import { BEADS_H, NSE_VIEW, beadX, drawBeads, drawLights, drawStage, edgeSectors, geometry, matches, pc, stockAt, type Focus, type Scene, type StageView } from "./stage";
import { useCanvas, useInk, useWidth, type Ink } from "./useCanvas";
import "./smart-money.css";

const price = (v: number, digits = 2) => v.toLocaleString("en-IN", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const tone = (v: number) => (v >= 0 ? "up" : "down");
const place = (z: { dist_pct: number }) => `${Math.abs(z.dist_pct)}% ${z.dist_pct < 0 ? "below" : "above"}`;

function StructTag({ struct }: { struct?: ShortRead["struct"] }) {
  if (!struct) return null;
  return (
    <span className={cn("tag", struct.dir, struct.type.startsWith("CHoCH") && "choch")}>
      {struct.type} {struct.dir === "bull" ? "↑" : "↓"}
    </span>
  );
}

/** 5-minute closes as columns of short dashes coloured against the day's open, with the last price dotted across. */
function Ladder({ bars, ink, step = 3 }: { bars?: number[][]; ink: Ink; step?: number }) {
  const ref = useCanvas(
    (x, w, h) => {
      if (!bars || bars.length < 2) return;
      const lo = Math.min(...bars.map((b) => b[2]));
      const hi = Math.max(...bars.map((b) => b[1]));
      const pad = (hi - lo) * 0.08 || 1;
      const y = (v: number) => h - 3 - ((v - lo + pad) / (hi - lo + 2 * pad)) * (h - 6);
      const bw = w / bars.length;
      bars.forEach((b, i) => {
        const up = b[3] >= bars[0][0];
        x.fillStyle = ink(up ? (b[3] >= b[0] ? "up" : "upmid") : b[3] < b[0] ? "down" : "downmid");
        for (let yy = h - 2; yy > y(b[3]); yy -= step) x.fillRect(i * bw + 0.5, yy, Math.max(1, bw - 1.2), 1.1);
      });
      const last = y(bars[bars.length - 1][3]);
      x.strokeStyle = ink("ink");
      x.setLineDash([2, 2]);
      x.beginPath();
      x.moveTo(0, last);
      x.lineTo(w, last);
      x.stroke();
      x.setLineDash([]);
    },
    [bars, ink, step],
  );
  return <canvas ref={ref} aria-hidden="true" />;
}

/** Outlines the box for a moment when its price changes. */
function useFlash(v: number) {
  const ref = useRef<HTMLButtonElement>(null);
  const old = useRef(v);
  useEffect(() => {
    const el = ref.current;
    if (!el || old.current === v) return;
    el.classList.remove("flash-up", "flash-down");
    void el.offsetWidth; // Restarts the animation when it is the same one again.
    el.classList.add(v > old.current ? "flash-up" : "flash-down");
    old.current = v;
  }, [v]);
  return ref;
}

const IndexCard = memo(function IndexCard({ k, i, ink, open }: { k: string; i: SmIndex; ink: Ink; open: (s: string) => void }) {
  const ref = useFlash(i.ltp);
  const swept = i.read?.liq?.swept ?? [];
  return (
    <button ref={ref} type="button" className={cn("icard", i.pct < 0 && "neg")} onClick={() => open(k)} aria-label={`${k} ${price(i.ltp, i.digits)}, ${pc(i.pct)}. Open its chart`}>
      <Ladder bars={i.bars} ink={ink} />
      <span className="lab">
        <b>{k}</b>
        <span className={tone(i.pct)}>{pc(i.pct)}</span>
        {i.delay > 300 ? <span className="muted"> · 15 min late</span> : null}
        <br />
        <StructTag struct={i.read?.struct} />
      </span>
      <span className="px">{price(i.ltp, i.digits)} ◂</span>
      <span className="foot">
        <span>
          <span className="muted">OB</span> <b>{i.read?.ob ? place(i.read.ob) : "–"}</b>
          <br />
          <span className="muted">LIQ</span> <b>{[...swept.map((x) => `${x} swept`), ...(i.read?.liq?.beyond ?? []).map((x) => `beyond ${x}`)].join(", ") || "not swept"}</b>
        </span>
        {i.expiry === undefined ? null : <span className="exp">{i.expiry ? new Date(`${i.expiry}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "–"}</span>}
      </span>
    </button>
  );
});

const Tile = memo(function Tile({ s, ink, open, dim, on }: { s: SmStock; ink: Ink; open: (s: string) => void; dim: boolean; on: boolean }) {
  const ref = useFlash(s.ltp);
  const bars = useMemo(() => s.bars?.slice(-36), [s]);
  const big = s.rank <= 3;
  const r = s.read;
  const strength = Math.max(1, Math.min(5, Math.ceil(Math.abs(s.disp) / 0.8)));
  const side = s.side === "bull" ? "up" : "down";
  return (
    <button ref={ref} type="button" data-s={s.sym} className={cn("tile", s.side, big && "big", dim && "dim", on && "hl")} onClick={() => open(s.sym)} aria-label={`${s.sym} ${price(s.ltp, s.digits)}, ${pc(s.pct)}, ${s.side === "bull" ? "strongest" : "weakest"} ${s.rank}. Open its chart`}>
      <Ladder bars={bars} ink={ink} step={big ? 3 : 2.5} />
      <span className="lab">
        {big ? <span className={cn("logo", side)}>{s.sym[0]}</span> : null}
        <b style={{ display: "inline" }}>{s.sym}</b>
        <br />
        <span className={tone(s.pct)}>{pc(s.pct)}</span>
        <br />
        {big ? (
          <span className={cn("stars", side)}>
            {"●".repeat(strength)}
            <span style={{ opacity: 0.25 }}>{"●".repeat(5 - strength)}</span>
          </span>
        ) : (
          <StructTag struct={r?.struct} />
        )}
      </span>
      <span className={cn("rk", side)}>{String(s.rank).padStart(2, "0")}</span>
      {s.rank <= 7 ? <span className="px">{price(s.ltp, s.digits)}</span> : null}
      {big ? (
        <span className="det">
          ST{" "}
          {r?.struct ? (
            <>
              <b className={r.struct.dir === "bull" ? "up" : "down"}>
                {r.struct.type} {r.struct.dir === "bull" ? "↑" : "↓"}
              </b>{" "}
              {r.struct.time}
            </>
          ) : (
            "–"
          )}
          {r?.ob ? (
            <>
              <br />
              OB {place(r.ob)}
            </>
          ) : null}
          {r?.fvg ? (
            <>
              <br />
              FVG {place(r.fvg)}
            </>
          ) : null}
          <br />
          LIQ {s.liq?.length ? <span style={{ color: "var(--ml-gold)" }}>{s.liq.join(" + ")}</span> : "not swept"}
        </span>
      ) : null}
    </button>
  );
});

/** Ranks in each of the four columns, and the columns' share of the width. */
const COLUMNS = [
  { ranks: [13, 20], share: 1 },
  { ranks: [8, 12], share: 1.05 },
  { ranks: [4, 7], share: 1.25 },
  { ranks: [1, 3], share: 1.6 },
] as const;
const SHARES = COLUMNS.reduce((a, c) => a + c.share, 0);

function Tip({ s, view }: { s: SmStock; view: StageView }) {
  const st = s.read?.struct;
  return (
    <>
      <b>{s.sym}</b> <span className="muted">· {s.sector}</span>
      <br />
      {s.digits === undefined ? "₹" : ""}
      {price(s.ltp, s.digits)} · <span className={tone(s.pct)}>{pc(s.pct)}</span>
      <br />
      Displacement {s.disp > 0 ? "+" : ""}
      {s.disp.toFixed(2)} · {s.side === "bull" ? "bullish" : "bearish"} #{s.rank}
      <br />
      From the open {pc(s.from_open)}
      <br />
      {s.flow ? (
        <>
          Volume {view.amount(s.flow.total)}
          {s.flow.rel === null ? "" : `, ${s.flow.rel.toFixed(1)}× a normal day`}
          <br />
          Net {s.flow.net >= 0 ? "rising" : "falling"} {view.amount(Math.abs(s.flow.net))}
          <br />
        </>
      ) : null}
      Structure {st ? `${st.type} ${st.dir === "bull" ? "↑" : "↓"} ${st.time}` : "–"}
    </>
  );
}

export function SmartStage({ d, open, paused, view = NSE_VIEW }: { d: SmLive; open: (symbol: string) => void; paused: boolean; view?: StageView }) {
  const [box, W] = useWidth<HTMLDivElement>();
  const ink = useInk();
  const [focus, setFocusState] = useState<Focus>(null);
  const setFocus = (f: Focus) => setFocusState((c) => (c?.key === f?.key && c?.type === f?.type ? c : f));
  const [tipOn, setTipOn] = useState(false);
  const tip = useRef<HTMLDivElement>(null);
  const bg = useRef<HTMLCanvasElement>(null);
  const beads = useRef<HTMLCanvasElement>(null);
  const fx = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const by = useMemo(() => new Map(d.stocks.map((s) => [s.sym, s])), [d]);
  const geo = useMemo(() => (W ? geometry(W, d.stocks.map((s) => s.from_open), view, d.stocks.some((s) => s.flow)) : null), [W, d, view]);
  // The moving lights are this picture's data, so the device's reduce-motion setting alone does not hide them. The app's own setting
  // does. While the market is closed they rest; Play then runs them for this visit only. The button has the last word.
  const trading = view.trading(useNow(60_000));
  const [replay, setReplay] = useState(false);
  useEffect(() => setReplay(false), [trading]);
  const [live, , toggleLive] = useRememberedToggle("smart-lights", usePreferences().appearance.motion !== "reduced");
  const moving = trading ? live : replay;
  const glides = useRef(moving);
  glides.current = moving;
  const picked = focus?.type === "stock" ? by.get(focus.key) : undefined;

  const paint = useRef(() => {
    const sc = scene.current;
    if (!sc) return;
    for (const [cv, w, h, draw] of [
      [bg.current, sc.geo.W, sc.geo.H, drawStage],
      [beads.current, sc.geo.beadsW, BEADS_H, drawBeads],
    ] as const) {
      const x = cv?.getContext("2d");
      if (!cv || !x) continue;
      const dpr = window.devicePixelRatio || 1;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(x, sc);
    }
  });

  // A new reading: the values glide from the old one for two thirds of a second.
  useLayoutEffect(() => {
    if (!geo) return;
    const old = scene.current;
    const tileY = (sym: string) => {
      const el = box.current;
      const t = el?.querySelector(`[data-s="${CSS.escape(sym)}"]`)?.getBoundingClientRect();
      return el && t ? t.top - el.getBoundingClientRect().top + t.height / 2 : null;
    };
    const from = new Map((old?.d.stocks ?? []).map((s) => [s.sym, [s.from_open, s.disp] as [number, number]]));
    const glide = old && old.d !== d && glides.current ? 0 : 1;
    const sc: Scene = { d, geo, focus: old?.focus ?? null, ink, tileY, glide, from, lines: new Map(), rows: [], threads: [], beads: [] };
    scene.current = sc;
    paint.current();
    if (glide === 1) return;
    const t0 = performance.now();
    let id = requestAnimationFrame(function step(now) {
      sc.glide = Math.max(0, Math.min(1, (now - t0) / 650));
      paint.current();
      if (sc.glide < 1) id = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(id);
  }, [d, geo, ink, box]);

  useEffect(() => {
    if (!scene.current) return;
    scene.current.focus = focus;
    paint.current();
  }, [focus]);

  useEffect(() => {
    if (paused || !moving) return;
    let last = 0;
    let id = requestAnimationFrame(function step(now) {
      id = requestAnimationFrame(step);
      const sc = scene.current;
      const cv = fx.current;
      // About 15 frames a second is enough for a slow dot.
      if (!sc || !cv || now - last < 66) return;
      last = now;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const [w, h] = [Math.round(sc.geo.W * dpr), Math.round(sc.geo.H * dpr)];
      if (cv.width !== w || cv.height !== h) [cv.width, cv.height] = [w, h];
      const x = cv.getContext("2d");
      if (!x) return;
      x.setTransform(dpr, 0, 0, dpr, 0, 0);
      x.clearRect(0, 0, sc.geo.W, sc.geo.H);
      drawLights(x, sc, now / 1000);
    });
    return () => cancelAnimationFrame(id);
  }, [paused, moving]);

  const under = (target: EventTarget): Focus | undefined => {
    const el = target instanceof Element ? target : null;
    const sym = el?.closest<HTMLElement>("[data-s]")?.dataset.s;
    if (sym) return { type: "stock", key: sym };
    const sec = el?.closest<HTMLElement>("[data-sec]")?.dataset.sec;
    return sec ? { type: "sector", key: sec } : undefined;
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    let f = under(e.target);
    if (!f && scene.current) {
      const b = e.currentTarget.getBoundingClientRect();
      const sym = stockAt(scene.current, e.clientX - b.left, e.clientY - b.top);
      f = sym ? { type: "stock", key: sym } : undefined;
    }
    setFocus(f ?? null);
    setTipOn(f?.type === "stock");
    if (tip.current) {
      tip.current.style.left = `${Math.min(window.innerWidth - 240, e.clientX + 14)}px`;
      tip.current.style.top = `${Math.min(window.innerHeight - 120, e.clientY + 14)}px`;
    }
  };
  const clear = () => {
    setFocus(null);
    setTipOn(false);
  };

  const { lead, lag } = edgeSectors(d);
  const label = (s: typeof lead, body: ReactNode) => (s && geo ? <div className="slabel" style={{ top: 0, left: Math.max(0, Math.min(geo.beadsW - 250, beadX(s.pct, geo.beadsW, view.beads) - 120)) }}>{body}</div> : null);
  const room = geo && !geo.narrow ? Math.max(4, Math.floor((geo.H - 18 - geo.T + 2) / 21)) : d.sectors.length;
  const half = geo ? (geo.H - 6) / 2 : 0;

  return (
    <>
      <div className="cards">
        {view.cards.map((k) => (d.indices[k] ? <IndexCard key={k} k={k} i={d.indices[k]} ink={ink} open={open} /> : null))}
      </div>
      <div className="note motion">
        {trading ? null : <span>{moving ? "Market closed: showing the last session" : "Market closed: the lights rest"}</span>}
        <button type="button" onClick={trading ? toggleLive : () => setReplay(!replay)}>
          {moving ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          {moving ? "Pause the lights" : "Play the lights"}
        </button>
      </div>
      <div
        ref={box}
        className={cn("stage", geo?.narrow && "narrow", focus?.type === "stock" && "pick")}
        onPointerMove={onMove}
        onPointerLeave={clear}
        onFocus={(e: FocusEvent) => setFocus(under(e.target) ?? null)}
        onBlur={clear}
        onClick={(e) => {
          // Tiles open themselves; a chip only points.
          if (!under(e.target) && focus?.type === "stock") open(focus.key);
        }}
      >
        <canvas ref={bg} className="bg" role="img" aria-label={`Move since the open of ${d.stocks.length} ${view.noun}, ranked: ${d.bull.length} up, ${d.bear.length} down. The table under this picture has the same numbers.`} />
        <canvas ref={fx} className="fx" aria-hidden="true" style={{ width: geo?.W, height: geo?.H }} />
        <canvas ref={beads} className="beads" role="img" aria-label="Spread of the moves since the open, in percent" style={{ width: geo?.beadsW }} />
        {geo ? (
          <>
            {label(
              lag,
              <>
                Lagging <b>{lag?.name}</b> <span className={tone(lag?.pct ?? 0)}>{pc(lag?.pct)}</span> <span className="down">↘</span>
              </>,
            )}
            {label(
              lead,
              <>
                <span className="up">↗</span> Leading <b>{lead?.name}</b> <span className={tone(lead?.pct ?? 0)}>{pc(lead?.pct)}</span>
              </>,
            )}
            <div className="counts" style={{ left: geo.beadsW + 6 }}>
              <div className="up">▲ Bullish</div>
              <div className="n up">{d.bull.length}</div>
              <div className="down">▼ Bearish</div>
              <div className="n down">{d.bear.length}</div>
            </div>
            <div className="chips" style={geo.narrow ? undefined : { left: 0, top: geo.T, height: geo.H - 18 - geo.T, width: geo.chipsW }}>
              {d.sectors.slice(0, room).map((s) => {
                const on = focus?.type === "sector" && focus.key === s.name;
                return (
                  <button key={s.name} type="button" data-sec={s.name} className={cn("chip", on && "on", focus?.type === "sector" && !on && "dim")} aria-label={`${s.name} ${pc(s.pct)}: ${s.up} up, ${s.down} down`}>
                    <span className="h">
                      <span>{s.name}</span>
                      <span className={tone(s.pct)}>{pc(s.pct)}</span>
                    </span>
                    <span className="seg">
                      {[...Array(Math.min(s.up, 24)).keys()].map((n) => (
                        <i key={`u${n}`} />
                      ))}
                      {[...Array(Math.min(s.down, 24)).keys()].map((n) => (
                        <i key={`d${n}`} className="d" />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="tiles" style={geo.narrow ? undefined : { width: geo.tilesW }}>
              {([["bull", d.bull, 0], ["bear", d.bear, half + 6]] as const).map(([side, list, top]) => (
                <div key={side} className={cn("half", side)} style={geo.narrow ? undefined : { top, height: half }}>
                  {COLUMNS.map(({ ranks: [a, b], share }) => {
                    const col = list.slice(a - 1, b);
                    return (
                      <div key={a} className="col" style={{ width: `${(share / SHARES) * 100}%` }}>
                        {/* The weakest sit at the bottom, mirroring the strongest at the top. */}
                        {(side === "bear" ? col.reverse() : col).map((sym) => {
                          const s = by.get(sym);
                          return s ? <Tile key={sym} s={s} ink={ink} open={open} dim={!!focus && !matches(s, focus)} on={focus?.type === "stock" && focus.key === sym} /> : null;
                        })}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </>
        ) : null}
      </div>
      {createPortal(
        <div ref={tip} className="ml tip" aria-hidden="true" style={{ display: tipOn && picked && !paused ? undefined : "none" }}>
          {picked ? <Tip s={picked} view={view} /> : null}
        </div>,
        document.body,
      )}
    </>
  );
}
