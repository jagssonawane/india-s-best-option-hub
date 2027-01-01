/** Tax on this year's gains and dividends, and what can still be done about it before 31 March. */
import type { ReactNode } from "react";
import { BellPlus } from "lucide-react";
import { signedClass, signedINR } from "@/components/positions/helpers";
import { EmptyState, Panel, Stat, STAT_GROUP } from "@/components/positions/ui";
import { Segmented } from "@/components/strategy/Segmented";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { financialYear } from "@/lib/journal/turnover";
import { formatDateIST, formatINR, formatNumberIN } from "@/lib/options";
import { isEquity } from "@/lib/portfolio/ledger";
import { DEFAULT_SLAB, exemptionOf, harvestPlan, SLABS, taxByYear } from "@/lib/portfolio/tax";
import { cn } from "@/lib/utils";
import type { PortfolioView } from "./usePortfolio";

const rs = (v: number) => formatINR(v, { decimals: 0 });
const shares = (v: number) => formatNumberIN(v, 2, { minDecimals: 0 });

function Rows({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty: string }) {
  if (!rows.length) return <EmptyState title={empty} />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {head.map((h, i) => (
            <TableHead key={h} className={cn("whitespace-nowrap", i > 0 && "text-right")}>
              {h}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r, i) => (
          <TableRow key={i}>
            {r.map((c, k) => (
              <TableCell key={k} className={cn("whitespace-nowrap", k === 0 ? "font-semibold" : "text-right tabular-nums")}>
                {c}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** The reader's income tax slab, which dividends are taxed at. */
export function SlabSelect({ view }: { view: PortfolioView }) {
  return (
    <Select value={String(view.state.slab ?? DEFAULT_SLAB)} onValueChange={(v) => view.save({ ...view.state, slab: Number(v) })}>
      <SelectTrigger className="w-40" aria-label="Your tax slab for dividends">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SLABS.map((s) => (
          <SelectItem key={s} value={String(s)}>
            {s}% tax slab
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function TaxTab({ view, onDateAlert }: { view: PortfolioView; onDateAlert: (symbol: string, day: string) => void }) {
  const { ledger, info, today } = view;
  const slab = view.state.slab ?? DEFAULT_SLAB;
  const fy = financialYear(today);
  const now = taxByYear(ledger.gains, fy, ledger.dividends, slab).at(-1);
  const plan = harvestPlan(ledger.lots, ledger.gains, info, (s) => isEquity(info.get(s)), today);
  const left = ledger.gains.filter((g) => financialYear(g.sellDate) === fy && (!g.equity || g.term === "intraday" || g.term === "unknown"));
  const bonus = [...new Map(ledger.events.filter((e) => !e.known).map((e) => [e.key, e])).values()].sort((a, b) => b.day.localeCompare(a.day));
  const carried = (now?.carryShort ?? 0) + (now?.carryLong ?? 0);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <SlabSelect view={view} />
      </div>
      <div className={cn(STAT_GROUP, "grid-cols-2 lg:grid-cols-5")}>
        <Stat label={`Short-term, ${fy}`} value={signedINR(now?.short ?? 0)} sub="taxed at 20%" help="Shares and equity funds sold within 12 months." />
        <Stat label={`Long-term, ${fy}`} value={signedINR(now?.long ?? 0)} sub="12.5% above the exemption" help="Shares and equity funds held for more than 12 months." />
        <Stat label="Exemption left" value={rs(now ? now.exemptLeft : exemptionOf(fy))} sub={`of ${rs(exemptionOf(fy))} until 31 March`} />
        <Stat label={`Dividends, ${fy}`} value={rs(now?.dividends ?? 0)} sub={`${rs(now?.dividendTax ?? 0)} tax at ${slab}%`} help="Dividends are taxed at your income tax slab, whatever you gain or lose on shares. TDS already taken by the company is not deducted here." />
        <Stat label="Estimated tax" value={rs((now?.tax ?? 0) + (now?.dividendTax ?? 0))} sub={carried ? `${rs(carried)} loss goes to next year` : "with 4% cess"} />
      </div>
      {left.length ? (
        <p className="text-body-sm text-muted-foreground">
          Not in the estimate: {signedINR(left.reduce((a, g) => a + g.net, 0))} from {left.length} intraday sales, other funds or shares without a purchase date. They follow other rules.
        </p>
      ) : null}

      <Panel title="Losses you could use" subtitle="Each row is looked at alone. The oldest shares are always sold first, so the row counts every share up to the one at a loss. Buy the stock back on the next trading day at the earliest: on the same day it counts as an intraday trade." bodyClassName="p-0">
        <Rows
          empty="No lot is at a loss"
          head={["Stock", "Sell shares", "Bought", "Cost", "Price", "Result", "Term", "Saves"]}
          rows={plan.losses.slice(0, 30).map((h) => [h.lot.symbol, shares(h.sell), formatDateIST(h.lot.date), formatINR(h.lot.price, { decimals: 2 }), formatINR(h.price, { decimals: 2 }), <span className={signedClass(h.result)}>{signedINR(h.result)}</span>, h.term === "long" ? "Long" : "Short", h.saves >= 1 ? rs(h.saves) : "Carried on"])}
        />
      </Panel>
      <Panel title="Gains you could take without tax" subtitle="They fit into the rest of this year's exemption. Sell and buy back on a later day, and your cost for the coming years is higher. Brokerage and STT are not counted here." bodyClassName="p-0">
        <Rows
          empty={carried ? "None: open losses would be used up first" : "No long-term gain, or the exemption is used up"}
          head={["Stock", "Sell shares", "Gain without tax"]}
          rows={plan.free.map((h) => [h.symbol, shares(h.sell), rs(h.takes)])}
        />
      </Panel>
      <Panel title="Soon long-term" subtitle="Lots with a gain that are long-term within 90 days. Waiting saves about the amount shown at today's price." bodyClassName="p-0">
        <Rows
          empty="No lot with a gain turns long-term in the next 90 days"
          head={["Stock", "Shares", "Bought", "Long-term from", "Gain", "Waiting saves", "Alert"]}
          rows={plan.waiting.map((h) => [
            h.lot.symbol, shares(h.lot.qty), formatDateIST(h.lot.date), formatDateIST(h.longOn), signedINR(h.gain), rs(h.saves),
            <Button size="icon" variant="ghost" aria-label={`Tell me when ${h.lot.symbol} is long-term`} title="Tell me on that day" onClick={() => onDateAlert(h.lot.symbol, h.longOn)}>
              <BellPlus aria-hidden="true" />
            </Button>,
          ])}
        />
      </Panel>
      {bonus.length ? (
        <Panel title="Splits and bonus shares" subtitle="The data source does not say which it was, so the choice here is a guess: please check it. After a split your shares keep their date. Bonus shares cost nothing and are held from the day they came." bodyClassName="p-0">
          <Rows
            empty=""
            head={["Stock", "Day", "Shares became", "It was"]}
            rows={bonus.map((e) => [
              e.symbol, formatDateIST(e.day), `${formatNumberIN(e.ratio, 2, { minDecimals: 0 })} for 1`,
              <Segmented
                value={e.as}
                options={[{ value: "bonus", label: "Bonus" }, { value: "split", label: "Split" }]}
                ariaLabel={`${e.symbol}, ${formatDateIST(e.day)}`}
                onChange={(as) => view.save({ ...view.state, portfolios: view.state.portfolios.map((p) => ({ ...p, events: { ...p.events, [e.key]: as } })) })}
              />,
            ])}
          />
        </Panel>
      ) : null}
    </div>
  );
}
