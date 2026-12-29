/** Supports and resistances of a pair, what makes each one, and whether there is an entry at one of them now. */
import { ScrollRegion } from "@/components/ScrollRegion";
import { TradeMoney } from "@/components/desk/SizeCells";
import { num } from "@/components/stockScan/format";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { KeyLevels } from "@/lib/desk/api";
import type { PipValue } from "@/lib/desk/lots";
import { when } from "./useFxChart";

/** S1 is the nearest support, R1 the nearest resistance. */
export const named = (k: KeyLevels) => {
  const above = k.zones.filter((z) => z.side < 0).length;
  return k.zones.map((z, i) => ({ ...z, name: z.side < 0 ? `R${above - i}` : `S${i - above + 1}` }));
};

export function KeyLevelsTable({ sym, k, v, digits }: { sym: string; k: KeyLevels; v: PipValue; digits: number }) {
  const t = k.trade;
  const zones = named(k);
  const wanted = zones.filter((z) => z.entry);
  const up = k.trend > 0;
  return (
    <section className="mt-4 border-t border-separator pt-3" aria-label="Support and resistance">
      <h3 className="mb-1 text-headline">Support and resistance of {sym}</h3>
      <p className="mb-2 max-w-[110ch] text-body-sm" role="status">
        {t ? (
          <>
            <b className={t.side > 0 ? "text-bullish" : "text-bearish"}>
              {t.status === "OPEN" ? "Running" : "Enter now"}: {t.side > 0 ? "buy" : "sell"} {t.p_in.toFixed(digits)}
            </b>{" "}
            · {when(t.at)} · {t.why} · half out {t.tp1.toFixed(digits)} · <TradeMoney t={t} v={v} digits={digits} />
          </>
        ) : k.band ? (
          <>
            No entry now. The 1-hour trend is {up ? "up" : "down"}: wait for price between <b className="font-num">{k.band[0].toFixed(digits)}</b> and <b className="font-num">{k.band[1].toFixed(digits)}</b> (Fib 61.8 to 79%)
            {wanted.length ? `, where ${wanted.map((z) => z.name).join(" and ")} ${wanted.length > 1 ? "are" : "is"}` : ". No level stands there yet"}. Then a 15-minute {up ? "hammer, bullish engulfing or morning star" : "shooting star, bearish engulfing or evening star"} is the entry.
          </>
        ) : (
          "No entry now: the 1-hour chart has no trend."
        )}
      </p>
      <ScrollRegion label="Levels">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="px-3">Level</TableHead>
              <TableHead className="px-3 text-right">Price</TableHead>
              <TableHead className="px-3 text-right">Pips away</TableHead>
              <TableHead className="px-3">Made of</TableHead>
              <TableHead className="px-3">Fib of the 1H swing</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {zones.map((z) => (
              <TableRow key={z.name}>
                <TableCell className="whitespace-nowrap px-3">
                  <b className={z.side > 0 ? "text-bullish" : "text-bearish"}>{z.name}</b> {z.side > 0 ? "Support" : "Resistance"} {z.entry ? <Badge variant="info">Entry zone</Badge> : null}
                </TableCell>
                <TableCell className="whitespace-nowrap px-3 text-right font-num tabular-nums">{z.lo === z.hi ? z.lo.toFixed(digits) : `${z.lo.toFixed(digits)}–${z.hi.toFixed(digits)}`}</TableCell>
                <TableCell className="whitespace-nowrap px-3 text-right font-num tabular-nums">{z.pips === 0 ? "inside" : num(z.pips, 1)}</TableCell>
                <TableCell className="px-3 text-body-sm">{z.from.join(", ")}</TableCell>
                <TableCell className="whitespace-nowrap px-3 text-body-sm">{z.fib.length ? z.fib.map((f) => `${f}%`).join(", ") : num(null)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </ScrollRegion>
      <p className="mt-2 max-w-[110ch] text-body-sm text-muted-foreground">
        Levels come from closed 1-hour, 4-hour and daily candles and end when such a candle closes through them. More reasons in “Made of” did not make past entries better. The daily levels are for orientation; the entry rule uses the 1-hour and 4-hour ones. It is “Key Level Reversal” on the Forex playbook, with its past results there.
      </p>
    </section>
  );
}
