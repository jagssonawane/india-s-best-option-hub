import { num } from "@/components/stockScan/format";

/** Trading days since a pattern broke. */
export const daysAgo = (days: number) => (days ? `${days} day${days === 1 ? "" : "s"} ago` : "last session");

/** A price change with its sign. */
export const signed = (v: number) => `${v < 0 ? "−" : "+"}${num(Math.abs(v))}`;
