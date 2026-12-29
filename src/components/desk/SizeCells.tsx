/** Strength, lot size and money of a forex signal, the same on every page. */
import { useId, useState } from "react";
import { num, toneOf } from "@/components/stockScan/format";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { FxStrength } from "@/lib/desk/api";
import { dollars, pctAt, pipText, pipsAt, setLots, usdOf, useLots, validLots, type PipValue } from "@/lib/desk/lots";
import { formatPct } from "@/lib/options";
import type { Trade } from "@/lib/swing/api";

const TONE = { Strong: "bullish", Medium: "warning", Weak: "neutral" } as const;
const way = (v: number) => (v > 0 ? "up" : v < 0 ? "down" : "no trend");
export const directions = (s: Pick<FxStrength, "h1" | "h4">) => `1H ${way(s.h1)}, 4H ${way(s.h4)}`;

export function StrengthText({ s }: { s: FxStrength }) {
  return (
    <>
      <Badge variant={TONE[s.word]}>{s.word}</Badge>
      <span className="block text-body-sm">{directions(s)}</span>
      <span className="block text-body-sm text-muted-foreground">{s.avgR === null ? `only ${s.n} like it` : `${s.n} like it: ${s.avgR > 0 ? "+" : ""}${num(s.avgR)}R`}</span>
    </>
  );
}

/** "0.01 lots risk $7.11", for a message; without the rate only the lots. */
export const riskText = (lots: number, pips: number, pip_usd: number | null | undefined) => {
  const usd = usdOf(pips, pip_usd, lots);
  return `${num(lots)} lots${usd === null ? "" : ` risk ${dollars(usd).slice(1)}`}`;
};

/** `pips` from entry to stop, `rr` how many times that the last exit brings. */
export function LotsText({ pips, rr, pip_usd }: { pips: number; rr: number; pip_usd: number | null | undefined }) {
  const lots = useLots();
  const usd = usdOf(pips, pip_usd, lots);
  return (
    <>
      {num(lots)}
      {usd === null ? null : (
        <span className="block text-body-sm text-muted-foreground">
          {dollars(-usd)} or {dollars(usd * rr)}
        </span>
      )}
    </>
  );
}

export function LotsField() {
  const id = useId();
  const lots = useLots();
  const [text, setText] = useState<string | null>(null); // only while it is being typed
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="whitespace-nowrap text-body-sm">
        Lots
      </Label>
      <Input
        id={id}
        type="number"
        min={0.01}
        max={100}
        step={0.01}
        inputMode="decimal"
        className="h-8 w-24"
        value={text ?? lots}
        aria-invalid={text !== null && !validLots(Number(text))}
        onChange={(e) => {
          setText(e.target.value);
          if (validLots(Number(e.target.value))) setLots(Number(e.target.value));
        }}
        onBlur={() => setText(null)}
      />
    </div>
  );
}

/** What a trade loses at its stop and gains at its target, in pips, percent and dollars. */
export function TradeMoney({ t, v, digits }: { t: Trade; v: PipValue; digits: number }) {
  const lots = useLots();
  const at = (name: string, price: number) => {
    const pips = pipsAt(t, price, v.pip);
    const usd = usdOf(pips, v.pip_usd, lots);
    return (
      <>
        {name} {price.toFixed(digits)}: <b className={toneOf(pips)}>{[pipText(pips), formatPct(pctAt(t, price), { decimals: 2, signed: true }), ...(usd === null ? [] : [dollars(usd)])].join(", ")}</b>
      </>
    );
  };
  return (
    <span className="font-num tabular-nums">
      {at("Stop", t.stop)}
      {t.target === null ? null : <> · {at("Target", t.target)}</>} · {num(lots)} lots
    </span>
  );
}

export const StrengthNote = () => (
  <p className="mt-2 max-w-[110ch] text-body-sm text-muted-foreground">
    Strength is the direction of the 1-hour and 4-hour charts when the signal came. Strong: both point the signal&apos;s way. Medium: one does. Weak: neither. Under it stands what past signals like this one earned after the spread: a strong direction alone has not made them profitable. Dollars are for your lots, from the entry to the stop and to the last exit.
  </p>
);
