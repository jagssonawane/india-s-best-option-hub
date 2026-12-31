import { useCallback } from "react";
import { useLocation, useNavigate, type Location } from "react-router-dom";

export interface ChartOptions {
  trades?: boolean;
  strat?: string;
  tf?: string;
  /** A chart pattern to draw: "1w:cup:1", its candle length, kind and direction. */
  shape?: string;
}
const KEYS = ["chart", "tf", "trades", "strat", "exit", "shape"];

/** The same address with this symbol's chart open, or with none. */
export function withChart({ search, hash }: Location, symbol: string | null, { trades, strat, tf, shape }: ChartOptions = {}) {
  const p = new URLSearchParams(search);
  for (const k of KEYS) p.delete(k);
  if (symbol) p.set("chart", symbol);
  if (tf) p.set("tf", tf);
  if (trades) p.set("trades", "1");
  if (strat) p.set("strat", strat);
  if (shape) p.set("shape", shape);
  return { search: p.toString(), hash };
}

export function useOpenChart() {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback((symbol: string, opts?: ChartOptions) => navigate(withChart(location, symbol, opts), { state: { popup: true } }), [location, navigate]);
}
