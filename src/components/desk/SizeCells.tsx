/** Strength and lot size of a forex signal, the same in every table. */
import { num } from "@/components/stockScan/format";
import { Badge } from "@/components/ui/badge";
import type { FxStrength } from "@/lib/desk/api";

const TONE = { Strong: "bullish", Medium: "warning", Weak: "neutral" } as const;

export function StrengthText({ s }: { s: FxStrength }) {
  return (
    <>
      <Badge variant={TONE[s.word]}>{s.word}</Badge>
      <span className="block text-body-sm text-muted-foreground">{s.avgR === null ? `only ${s.n} like it` : `${s.n} like it: ${s.avgR > 0 ? "+" : ""}${num(s.avgR)}R`}</span>
    </>
  );
}

export function LotsText({ lots, s }: { lots: number; s: FxStrength }) {
  return (
    <>
      {lots > 0 ? num(lots) : "under 0.01"}
      <span className="block text-body-sm text-muted-foreground">risks ${s.risk}</span>
    </>
  );
}

export const StrengthNote = ({ risk }: { risk: number }) => (
  <p className="mt-2 max-w-[110ch] text-body-sm text-muted-foreground">
    Strength is what past signals like this one earned after the spread. Strong: more than luck explains, risk ${risk}. Medium: a profit that could be luck, risk ${risk / 2}. Weak: a loss, or too few to tell, risk ${risk / 4} or leave it out. Lots are for a dollar account, from the entry to the stop.
  </p>
);
