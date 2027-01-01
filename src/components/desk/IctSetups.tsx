import { whileTrading } from "@/lib/marketData/policy";
import { PublishButton } from "@/components/desk/PublishButton";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { Panel, TextLink } from "@/components/swing/parts";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDesk, type IctAnswer, type RuleMarket } from "@/lib/desk/api";

const cell = "whitespace-nowrap px-3 text-right font-num tabular-nums";

/** Buy setups by ICT / smart-money rules on the last closed candle; the background engine alerts on the same list. */
export function IctSetups({ market, onOpen }: { market: RuleMarket; onOpen: (sym: string) => void }) {
  const q = useDesk<IctAnswer>("ict", { market }, { every: market === "fx" ? 300_000 : whileTrading(300_000) });
  const rows = q.data?.setups ?? [];
  const what = market === "fx" ? "pairs" : "stocks";
  const line = (r: IctAnswer["setups"][number]) => `${r.concepts.join(" + ")}\nBuy ${r.entry.toFixed(r.digits)}, stop ${r.stop.toFixed(r.digits)}, target ${r.target.toFixed(r.digits)}`;
  return (
    <Panel title="ICT/SMC buy setups" note={market === "fx" ? `${q.data?.favourites ? "Your favourites only. " : ""}Last closed 1-hour candle, daily trend up` : "Last daily close, uptrend"}>
      {q.isPending ? (
        <p role="status" className="text-body-sm text-muted-foreground">
          Checking every one of the {what}. This takes about half a minute after new candles.
        </p>
      ) : q.error ? (
        <p className="text-body-sm text-warning">Not available: {q.error.message}</p>
      ) : rows.length ? (
        <ScrollRegion label="ICT and SMC buy setups">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="px-3">{market === "fx" ? "Pair" : "Stock"}</TableHead>
                <TableHead className="px-3">Concept</TableHead>
                <TableHead className="px-3 text-right">Entry</TableHead>
                <TableHead className="px-3 text-right">Stop</TableHead>
                <TableHead className="px-3 text-right">Target 2R</TableHead>
                <TableHead className="px-3 text-right" title="From entry to stop">Risk</TableHead>
                <TableHead className="px-3">
                  <span className="sr-only">Publish</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.sym}>
                  <TableCell className="px-3">
                    <button type="button" onClick={() => onOpen(r.sym)} className="rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                      {r.sym}
                    </button>
                  </TableCell>
                  <TableCell className="px-3 text-body-sm">{r.concepts.join(", ")}</TableCell>
                  <TableCell className={cell}>{r.entry.toFixed(r.digits)}</TableCell>
                  <TableCell className={`${cell} text-bearish`}>{r.stop.toFixed(r.digits)}</TableCell>
                  <TableCell className={`${cell} text-bullish`}>{r.target.toFixed(r.digits)}</TableCell>
                  <TableCell className={cell}>{num(Math.abs(1 - r.stop / r.entry) * 100, market === "fx" ? 2 : 1)}%</TableCell>
                  <TableCell className="px-3 text-right">
                    <PublishButton compact title={`${r.sym}: ICT/SMC buy setup`} text={line(r)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
      ) : (
        <p className="text-body-sm text-muted-foreground">
          None of {q.data?.favourites ? "your" : "the"} {q.data?.checked} {q.data?.favourites ? "favourite " : ""}{what} has one on the last candle.
        </p>
      )}
      <p className="mt-2 text-body-sm text-muted-foreground">
        Liquidity sweep, order block, fair value gap, break of structure and its 50% pullback.{market === "fx" ? (q.data && !q.data.favourites ? " No pair is a favourite yet, so all are checked: star yours and only they are listed and sent." : " Only pairs with a star are listed and sent.") : ""} New ones go to Telegram while the proxy runs; <TextLink to="/alerts?tab=notifications">choose the bot in Alerts</TextLink>.
      </p>
    </Panel>
  );
}
