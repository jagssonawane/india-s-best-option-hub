/** Where shares without a purchase date can have come from: an IPO or a rights issue. Bonus shares the ledger adds by itself. */
import { heldOn } from "./import";
import { addDays, buildLedger, type InfoMap, type StockInfo } from "./ledger";
import { newId, type Portfolio, type Txn } from "./store";

export interface Origin {
  kind: "ipo" | "rights";
  /** The day to enter; null when only the ex-date is known, not the allotment. */
  day: string | null;
  exDay: string;
  /** Shares of the row it explains, on today's scale. */
  qty: number;
  /** What was allotted on that day, before later splits and bonus shares. */
  bought: number;
  price: number;
  /** The cost is exactly the issue price: no other purchase fits as well. */
  sure: boolean;
  label: string;
}

const EPS = 1e-6;
const ratioText = (r: number) => {
  for (let b = 1; b <= 1000; b++) if (Math.abs(r * b - Math.round(r * b)) < 1e-4) return `${Math.round(r * b)}:${b}`;
  return r.toFixed(2);
};
/** Shares on `to` for one share on `from`. */
const factor = (i: StockInfo | undefined, from: string, to: string) =>
  (i?.actions ?? []).filter((a) => (a.kind === "split" || a.kind === "bonus") && a.value > 0 && a.day > from && a.day <= to).reduce((x, a) => x * a.value, 1);

/** The cost of the row's shares: as saved, and if that is the average of all shares, without what the known trades cost. */
function costs(p: Portfolio, t: Txn, info: InfoMap): number[] {
  const lots = buildLedger([{ ...p, txns: p.txns.filter((x) => x.symbol === t.symbol && x.id !== t.id && x.date <= t.date) }], info, t.date).lots;
  const known = lots.reduce((a, l) => a + l.qty, 0);
  return [t.price, ((t.qty + known) * t.price - lots.reduce((a, l) => a + l.qty * l.price, 0)) / t.qty];
}

export function originsOf(p: Portfolio, t: Txn, info: InfoMap): Origin[] {
  const i = info.get(t.symbol);
  if (!i || !t.dateUnknown) return [];
  const out: Origin[] = [];
  const stated = t.statedOn ?? t.date;
  const ipo = i.actions.find((a) => a.kind === "ipo_price" && a.day < t.date);
  if (ipo) {
    // A bonus leaves out fractions of a share, so whole shares were bought.
    const bought = Math.ceil(t.qty / factor(i, ipo.day, stated) - EPS);
    const paid = costs(p, t, info).map((c) => (c * t.qty) / bought / ipo.value);
    const sure = paid.some((x) => Math.abs(x - 1) < 0.005);
    // Small investors and employees often get a discount on the issue price.
    const near = paid.find((x) => x > 0.88 && x < 1);
    if (sure || near) out.push({ kind: "ipo", day: ipo.day, exDay: ipo.day, qty: t.qty, bought, price: sure ? ipo.value : near! * ipo.value, sure, label: sure ? `IPO at ₹${ipo.value}` : `Cost is near the IPO price of ₹${ipo.value}` });
  }
  // The newest rights issue first: the shares it brought must be taken out before an older one can be counted.
  for (const r of i.actions.filter((a) => a.kind === "rights" && a.day < t.date).sort((a, b) => b.day.localeCompare(a.day))) {
    const fact = (kind: string) => i.actions.find((a) => a.kind === kind && a.day === r.day)?.value;
    const price = fact("rights_price");
    const wait = fact("rights_days");
    const day = wait ? addDays(r.day, wait) : null;
    if (price === undefined || p.txns.some((x) => x.symbol === t.symbol && x.source === "rights" && x.date >= r.day && x.date <= (day ?? addDays(r.day, 90)))) continue;
    const f = factor(i, r.day, stated);
    const undated = t.qty / f;
    const bought = Math.min(undated, Math.round(((heldOn(p, t.symbol, info, addDays(r.day, -1)) + undated) * r.value) / (1 + r.value)));
    if (bought > 0) out.push({ kind: "rights", day, exDay: r.day, qty: Math.min(t.qty, Math.floor(bought * f + EPS)), bought, price, sure: false, label: `Rights ${ratioText(r.value)} at ₹${price}` });
    break;
  }
  return out;
}

/**
 * The purchase with its real day. The holdings list counts later splits and bonus shares in; they are taken out again,
 * so that the ledger adds them on their own day. When that does not give the same number of shares, only the day changes.
 */
export function datedOn(p: Portfolio, t: Txn, day: string, info: InfoMap): Txn {
  const plain: Txn = { ...t, date: day, dateUnknown: undefined };
  const stated = t.statedOn ?? t.date;
  const f = factor(info.get(t.symbol), day, stated);
  if (f === 1) return plain;
  const qty = Math.ceil(t.qty / f - EPS);
  const bought: Txn = { ...plain, qty, price: (t.qty * t.price) / qty, statedOn: undefined };
  return Math.abs(heldOn({ ...p, txns: [bought] }, t.symbol, info, stated) - t.qty) < EPS ? bought : plain;
}

/** The portfolio after the row `id` got this origin. Rights shares leave the row; what is left still needs a date. */
export function withOrigin(p: Portfolio, id: string, o: Origin, info: InfoMap): Portfolio {
  return {
    ...p,
    txns: p.txns.flatMap((t) => {
      if (t.id !== id || !o.day) return [t];
      if (o.kind === "ipo") return [datedOn(p, { ...t, price: (o.price * o.bought) / o.qty }, o.day, info)];
      const left = t.qty - o.qty;
      // The total cost stays the same.
      const rest = Math.max(0, (t.qty * t.price - o.bought * o.price) / left);
      return [...(left > EPS ? [{ ...t, qty: left, price: rest }] : []), { id: newId(), symbol: t.symbol, side: "BUY" as const, qty: o.bought, price: o.price, date: o.day, charges: 0, stt: 0, source: "rights" }];
    }),
  };
}

/** Every row whose cost is exactly the issue price of its IPO gets the day of the listing. */
export const withSureDates = (p: Portfolio, info: InfoMap): Portfolio =>
  p.txns.reduce((now, t) => {
    const o = originsOf(now, t, info).find((x) => x.sure);
    return o ? withOrigin(now, t.id, o, info) : now;
  }, p);
