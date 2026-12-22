import type { ScanCandle } from "./intradayScan.mjs";

export type Period = "daily" | "weekly";
export type Quadrant = "Leading" | "Weakening" | "Lagging" | "Improving";
export declare const QUADRANT_TOKEN: {
  readonly Leading: "bullish";
  readonly Improving: "info";
  readonly Weakening: "warning";
  readonly Lagging: "bearish";
};
export declare const RETURN_LABELS: readonly ["1W", "1M", "3M", "6M", "1Y"];
export declare const SETTINGS: Record<
  Period,
  { ratio: number; momentum: number; returns: number[]; averages: [number, number, number]; volume: number }
>;
export interface Line {
  days: string[];
  close: number[];
  volume: number[];
}
export interface SectorRow {
  sector: string;
  members: number;
  ratio: number;
  momentum: number;
  quadrant: Quadrant;
  /** Oldest first; the last point is the current one. */
  trail: Array<{ day: string; ratio: number; momentum: number }>;
  returns: Array<number | null>;
  relative: Array<number | null>;
  /** % of members above the short, medium and long average. */
  breadth: Array<number | null>;
  score: number | null;
  rank: number | null;
  /** True when under 80% of the members have data for the short average. */
  partial: boolean;
}
export interface LeaderRow {
  symbol: string;
  sector: string;
  price: number;
  returns: Array<number | null>;
  vsSector: number | null;
  vsNifty: number | null;
  relVolume: number | null;
  score: number | null;
  rank: number | null;
}
export interface Rotation {
  day: string;
  sectors: SectorRow[];
  leaders: LeaderRow[];
}
export declare function quadrant(ratio: number, momentum: number): Quadrant;
export declare function percentileRanks(values: ReadonlyMap<string, number | null>): Map<string, number | null>;
export declare function weighted(parts: ReadonlyArray<readonly [number | null, number]>): number | null;
export declare function toLine(bars: readonly ScanCandle[]): Line;
export declare function toWeekly(l: Line, final: string): Line;
export declare function basket(members: readonly Line[], days: readonly string[]): number[];
export declare function rotation(
  stocks: ReadonlyMap<string, readonly ScanCandle[]>,
  nifty: readonly ScanCandle[],
  sectorOf: (symbol: string) => string,
  period: Period,
): Rotation | null;
export declare function adjustGaps<B extends ScanCandle>(
  series: ReadonlyMap<string, readonly B[]>,
): { series: Map<string, B[]>; adjusted: string[] };
export declare function rotationChanges(
  stocks: ReadonlyMap<string, readonly ScanCandle[]>,
  nifty: readonly ScanCandle[],
  sectorOf: (symbol: string) => string,
): {
  day: string;
  changes: string[];
  sectors: Array<{ sector: string; quadrant: Quadrant; score: number | null }>;
} | null;
