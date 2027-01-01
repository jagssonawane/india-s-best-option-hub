/** A scanned stock's price among the levels of its scan: R2 and R3 for a breakout, S1 and S2 for a fall. */
import type { IntradayRow } from "../../../server/engine/shared/intradayScan.mjs";
import { num } from "./format";
import { PriceLine, type PriceMark } from "./PriceLine";

export function ScanLine({ row: r }: { row: IntradayRow }) {
  const up = r.scanner === "r1r3";
  const [trigger, goal]: PriceMark[] = up
    ? [{ name: "R2", price: r.levels.r2 }, { name: "R3", price: r.levels.r3, tone: "text-bullish" }]
    : [{ name: "S1", price: r.levels.s1 }, { name: "S2", price: r.levels.s2, tone: "text-bullish" }];
  const traded = r.entry !== null;
  const ended = r.exit !== null && r.endedAt !== null;
  const price = ended ? r.exit! : r.last;
  return (
    <PriceLine
      names
      length={264}
      price={price}
      label={ended ? "Exit" : "Price"}
      title={ended ? `Last ${num(r.last)}` : undefined}
      zero={r.entry ?? trigger.price}
      move={traded ? r.resultPct : (price / trigger.price - 1) * 100}
      note={traded ? undefined : `from ${trigger.name}`}
      down={!up}
      waiting={!traded}
      marks={[
        ...(r.stop === null ? [] : [{ name: "Stop", price: r.stop, tone: "text-bearish" }]),
        ...(r.entry === null ? [] : [{ name: "Entry", price: r.entry }]),
        trigger,
        goal,
      ]}
    />
  );
}
