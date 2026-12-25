import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { useChartThemeKey } from "@/hooks/useIsDark";

/** Width of an element, kept current. 0 until it is on screen. */
export function useWidth<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

/** A Smart money colour by its name in smart-money.css, see-through when `alpha` is given. Canvases cannot read CSS variables. */
export type Ink = (name: string, alpha?: number) => string;

export function useInk(): Ink {
  const theme = useChartThemeKey();
  return useMemo(() => {
    const css = getComputedStyle(document.documentElement);
    const seen = new Map<string, string>();
    return (name, alpha = 1) => {
      let c = seen.get(name);
      if (c === undefined) seen.set(name, (c = css.getPropertyValue(`--ml-${name}`).trim()));
      // Every colour there is #rrggbb, so its opacity is one more byte.
      return alpha === 1 ? c : `${c}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
    };
    // The colours behind the names change with the theme.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme]);
}

/** A canvas sized to its box at the screen's sharpness, redrawn after every render that changed `deps`. */
export function useCanvas(draw: (x: CanvasRenderingContext2D, w: number, h: number) => void, deps: readonly unknown[]): RefObject<HTMLCanvasElement> {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  latest.current = draw;
  const paint = useRef(() => {
    const cv = ref.current;
    const w = cv?.clientWidth ?? 0;
    const h = cv?.clientHeight ?? 0;
    const x = w && h ? cv?.getContext("2d") : null;
    if (!cv || !x) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);
    latest.current(x, w, h);
  });
  useEffect(() => {
    paint.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => paint.current());
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return ref;
}

/** Green or red for a move, as a CSS colour for SVG. */
export const ink = (v: number | null | undefined) => `var(--ml-${(v ?? 0) >= 0 ? "up" : "down"})`;
