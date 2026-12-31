/** Company score, price changes and company figures of the stocks in a portfolio. */
import { useQueries, useQuery } from "@tanstack/react-query";
import { labGet, type Research } from "@/lib/swing/api";
import { postStocks } from "./api";

export const PERIODS = [["w1", "1W"], ["m1", "1M"], ["m3", "3M"], ["m6", "6M"], ["y1", "1Y"]] as const;
type Period = (typeof PERIODS)[number][0];

/** Percent, except pe, pb and de (times) and marketCap (rupees). Null: not known, or without meaning for this company. */
export interface Figures {
  symbol: string;
  /** Price change in percent up to the last price. */
  change: Record<Period, number | null>;
  /** Day of the figures below; null without any. */
  day: string | null;
  pe: number | null;
  pb: number | null;
  roce: number | null;
  roe: number | null;
  de: number | null;
  margin: number | null;
  salesGrowth: number | null;
  profitGrowth: number | null;
  dividend: number | null;
  marketCap: number | null;
  /** Medians of the sector's companies from ₹1,000 crore up. */
  sectorPe: number | null;
  sectorPb: number | null;
  sectorRoce: number | null;
}

export type Level = "good" | "watch" | "risk";
/** Common limits: good from the first, a risk beyond the second, in between worth a look. */
const LIMITS = { pe: [1, 1.5], pb: [1, 1.5], roce: [15, 10], roe: [15, 10], de: [1, 2], margin: [10, 5], salesGrowth: [10, 0], profitGrowth: [10, 0] } as const;

/** Null without a figure or a rule. P/E and P/B are measured against the sector; debt and margin of banks and lenders say little. */
export function levelOf(key: string, f: Figures, sector: string): Level | null {
  if (!(key in LIMITS) || (sector === "Finance" && (key === "de" || key === "margin"))) return null;
  const k = key as keyof typeof LIMITS;
  if (k === "pe" && f.pe === null && f.margin !== null && f.margin < 0) return "risk"; // a loss
  const beside = k === "pe" ? f.sectorPe : k === "pb" ? f.sectorPb : 1;
  const own = f[k];
  if (own === null || !beside) return null;
  const v = own / beside;
  const [good, risk] = LIMITS[k];
  return good < risk ? (v <= good ? "good" : v <= risk ? "watch" : "risk") : v >= good ? "good" : v >= risk ? "watch" : "risk";
}

export const useFigures = (symbols: string[]) =>
  useQuery({
    queryKey: ["portfolio-figures", symbols],
    queryFn: async () => new Map((await postStocks<Figures>({ symbols, figures: true })).map((f) => [f.symbol, f])),
    enabled: symbols.length > 0,
    staleTime: 5 * 60_000,
    placeholderData: (d) => d,
    retry: false,
  });

/** The parts of the company score that are about the business itself: no share price, valuation, industry or economy. */
export const FUNDAMENTAL = ["Business", "Growth", "Profitability", "Financial health"];

/** 0 to 100 with the score's own weights, and with its grades. Null when fewer than three of the four parts are known. */
export function fundamentalStrength(r: Pick<Research, "scores" | "weights">): number | null {
  const have = FUNDAMENTAL.filter((k) => typeof r.scores[k] === "number" && r.weights[k] > 0);
  if (have.length < 3) return null;
  const weight = have.reduce((a, k) => a + r.weights[k], 0);
  return Math.round((have.reduce((a, k) => a + (r.scores[k] as number) * r.weights[k], 0) / weight) * 10);
}

/** The engine's grades (lab/research.py). */
export const gradeOf = (score: number) => (score >= 75 ? "Strong" : score >= 62 ? "Good" : score >= 48 ? "Average" : score >= 35 ? "Weak" : "Poor");

let last: Promise<unknown> = Promise.resolve();
/** One after the other: a new score makes the engine read several NSE filings. */
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const mine = last.then(job, job);
  last = mine.catch(() => undefined);
  return mine;
}

/** A score may be a week old: it changes with quarterly results. Leaving the page drops those not asked for yet. */
export const useScores = (symbols: string[]) =>
  useQueries({
    queries: symbols.map((sym) => ({
      queryKey: ["swing", "research", { sym, days: "7" }],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        inTurn(() => {
          signal.throwIfAborted();
          return labGet<Research>("research", { sym, days: "7" }, signal);
        }),
      staleTime: 6 * 3_600_000,
      gcTime: 6 * 3_600_000,
      retry: false,
    })),
  });
