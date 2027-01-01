/**
 * The NK F&O Screener's option paper trades (made by the engine, server/engine/optionTrades.mjs) in the shapes of the Paper
 * Trading, Positions and Journal pages, each with its strategy's name. They are read, never written into the paper account:
 * the engine alone buys and sells them, also with every page closed, and they use none of the account's cash.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchOptionTrades, type OptionTrade } from "@/lib/alerts/serverEngine";
import { fillsFromPaper, type JournalFill } from "@/lib/journal";
import { whileTrading } from "@/lib/marketData/policy";
import { calcCharges, formatDateIST, istDateString } from "@/lib/options";
import type { PaperPosition, PaperTrade } from "@/lib/paperTrading";
import { createPosition, type TrackedPosition } from "@/lib/positionStore";

export type Traded = Exclude<OptionTrade, { status: "skipped" }>;
export const traded = (t: OptionTrade): t is Traded => t.status !== "skipped";
export const STRATEGY_NAME = { r1r3: "R1 to R3 breakout", fire: "Fire and Forget" } as const;

const REASON = { stop: ["Stop loss", "bearish"], trail: ["Trailing stop", "info"], level: ["09:30 level broken", "bearish"], expiry: ["Expiry near", "neutral"], screener: ["Signal ended", "info"], time: ["Closed 15:15", "neutral"] } as const;
/** Why it was sold: [words, tone]. A trail that sold at a loss is a stop loss to its holder. */
export function exitOf(t: Traded) {
  if (!t.reason) return ["No result", "warning"] as const;
  return REASON[t.reason === "trail" && (t.exit ?? 0) < t.entry ? "stop" : t.reason];
}

const chargesOf = (t: Traded, side: "BUY" | "SELL", price: number) => calcCharges([{ type: t.type, qty: t.lot, side, price }], { onDate: t.day }).total;

/** Money made after charges, at the exit or, while it runs, at the newest price. Null without a price at its end. */
export function netOf(t: Traded): number | null {
  const out = t.status === "open" ? t.last : t.exit;
  return out === null ? null : (out - t.entry) * t.lot - chargesOf(t, "BUY", t.entry) - chargesOf(t, "SELL", out);
}

export type ShownPosition = PaperPosition & { strategy?: string };
export type ShownTrade = PaperTrade & { strategy?: string; exit?: ReturnType<typeof exitOf> };

const contract = (t: Traded) => ({ symbol: t.symbol, expiry: t.expiry, strike: t.strike, type: t.type });
/** The engine asks for prices once a minute. */
export const isFresh = (t: Traded) => Date.now() - t.lastAt < 180_000;

export function toPosition(t: Traded): ShownPosition {
  return { ...contract(t), key: `screener:${t.id}`, netLots: 1, lotSize: t.lot, avgPrice: t.entry, sl: t.stop, openedAt: t.ts, ltp: t.last, markAt: t.lastAt, markSource: isFresh(t) ? "engine" : "cache", strategy: STRATEGY_NAME[t.scanner] };
}

/** The sale, with its own charges like the account's: those of the purchase were paid on the day it opened. */
export function toTrade(t: Traded): ShownTrade | null {
  if (t.status !== "closed" || t.exit === null || t.endedAt === null) return null;
  const [gross, charges] = [(t.exit - t.entry) * t.lot, chargesOf(t, "SELL", t.exit)];
  return { ...contract(t), id: `screener:${t.id}`, kind: "FILL", ts: t.endedAt, date: istDateString(new Date(t.endedAt)), side: "SELL", lots: 1, lotSize: t.lot, price: t.exit, charges, realisedGross: gross, realisedNet: gross - charges, strategy: STRATEGY_NAME[t.scanner], exit: exitOf(t) };
}

/** An id of its own per trade, so that the hints never read two stocks as legs of one structure. */
export function toTracked(t: Traded): TrackedPosition {
  const iso = istDateString(new Date(t.ts));
  const id = `screener:${t.id}`;
  return createPosition({ ...contract(t), id, strategyId: id, tag: `${STRATEGY_NAME[t.scanner]}: ${t.symbol}`, action: "BUY", entryPrice: t.entry, currentPrice: t.last, lots: 1, lotSize: t.lot, entryDateIso: iso, entryDate: formatDateIST(iso) });
}

/** Purchase and sale. A trade without a price at its end is left out: any result would be invented. */
export function toFills(t: Traded): JournalFill[] {
  if (t.status === "lost") return [];
  const buy = { ...contract(t), id: `screener:${t.id}:in`, kind: "FILL" as const, ts: t.ts, date: istDateString(new Date(t.ts)), side: "BUY" as const, lots: 1, lotSize: t.lot, price: t.entry, charges: chargesOf(t, "BUY", t.entry), realisedGross: 0, realisedNet: 0 };
  const sell = toTrade(t);
  return fillsFromPaper({ trades: sell ? [buy, sell] : [buy] }).map((f) => ({ ...f, orderId: f.id, strategy: STRATEGY_NAME[t.scanner] }));
}

/** Read again every minute while the market is open. */
export function useOptionTrades(days: number, enabled = true) {
  return useQuery({ queryKey: ["option-trades", days], queryFn: () => fetchOptionTrades(days), refetchInterval: whileTrading(60_000), retry: false, enabled });
}

const NONE: Traded[] = [];
/** The trades of the last year; none while the engine cannot be reached. */
export function useScreenerTrades(enabled = true): { open: Traded[]; all: Traded[] } {
  const { data } = useOptionTrades(365, enabled);
  return useMemo(() => {
    const all = enabled && data ? data.rows.filter(traded) : NONE;
    return { all, open: all.filter((t) => t.status === "open") };
  }, [data, enabled]);
}
