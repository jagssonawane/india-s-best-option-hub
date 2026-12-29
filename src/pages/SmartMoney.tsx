import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { PANEL, num, pct, sortRows, toneOf, type Sort } from "@/components/stockScan/format";
import { SortHead } from "@/components/stockScan/parts";
import { ChartLink, ChartPopup } from "@/components/swing/ChartPopup";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { SWING_ALERTS } from "@/components/alerts/alertLinks";
import { SmartStage } from "@/components/swing/SmartStage";
import { LabState, LabTag, TextLink } from "@/components/swing/parts";
import { useOpenChart } from "@/components/swing/useOpenChart";
import { crore } from "@/components/swing/stage";
import { useSmartMoney } from "@/components/swing/useSmartMoney";
import { useVolumeFlow } from "@/components/swing/useVolumeFlow";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { formatDateIST } from "@/lib/options";
import type { SmStock } from "@/lib/swing/api";
import { stockHref } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";

type Key = "sym" | "sector" | "ltp" | "pct" | "from_open" | "disp" | "rel" | "net";
const value = (r: SmStock, k: Key) => (k === "rel" || k === "net" ? (r.flow?.[k] ?? null) : r[k]);

export default function SmartMoney() {
  useDocumentTitle("Smart money");
  const q = useSmartMoney();
  const volume = useVolumeFlow(q.data);
  const d = volume.data;
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort<Key>>({ key: "disp", desc: true });
  const open = useOpenChart();
  const paused = new URLSearchParams(useLocation().search).has("chart");
  const rows = useMemo(() => {
    const f = filter.trim().toUpperCase();
    const list = (d?.stocks ?? []).filter((s) => !f || s.sym.includes(f) || s.name.toUpperCase().includes(f) || s.sector.toUpperCase().includes(f));
    return sortRows<SmStock, Key>(list, sort, value);
  }, [d, filter, sort]);
  // The first seconds after the engine starts have no stocks yet.
  const ready = !!d?.stocks.length;
  const head = { sort, onSort: setSort };

  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Smart money"
        description="Every F&O stock and NIFTY, BANKNIFTY and SENSEX, live: how far each has moved since the open, which broke structure, and where its order blocks, gaps and liquidity are. Displacement is the move since the open divided by a normal day's range."
        source={<LabTag meta={d?.meta} loading={q.isPending} />}
      />
      <LabState label="Smart money" error={q.error} loading={!ready && !q.error} onRetry={() => void q.refetch()} />
      {ready ? (
        <>
          <div className="ml screen">
            <SmartStage d={d} open={open} paused={paused} />
            <div className="note">
              Prices run 2 to 3 seconds behind NSE and are asked for every 12 seconds; SENSEX is 15 minutes late. Point at anything to follow one stock or sector, click a stock to open its chart.{" "}
              {d.stocks.some((s) => s.flow)
                ? `Volume is from 5-minute candles of ${formatDateIST(volume.day)}: a thicker thread means more money traded, more lights mean more volume than normal for that stock. A light swells where much was traded, green in a rising candle and red in a falling one. It shows where money moved with the price, not who bought.`
                : volume.loading
                  ? `Volume is loading: ${volume.progress.done} of ${volume.progress.total || "about 200"} stocks.`
                  : "Volume is missing: no 5-minute candles could be loaded."}
            </div>
          </div>
          <section className={cn(PANEL, "min-w-0")}>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              <h2 className="text-headline">
                All stocks <span className="text-muted-foreground">{rows.length}</span>
              </h2>
              <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter by stock or sector" aria-label="Filter by stock or sector" className="w-full sm:w-60" />
            </div>
            <ScrollRegion label="All F&O stocks" className="max-h-[560px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead id="sym" align="left" {...head}>
                      Stock
                    </SortHead>
                    <SortHead id="sector" align="left" {...head}>
                      Sector
                    </SortHead>
                    <SortHead id="ltp" {...head}>
                      Price
                    </SortHead>
                    <SortHead id="pct" {...head}>
                      Today
                    </SortHead>
                    <SortHead id="from_open" {...head}>
                      From open
                    </SortHead>
                    <SortHead id="disp" title="Move since the open ÷ a normal day's range" {...head}>
                      Displacement
                    </SortHead>
                    <SortHead id="rel" title="Volume so far ÷ the average whole day of the last 20" {...head}>
                      Volume × normal
                    </SortHead>
                    <SortHead id="net" title="Money traded in rising 5-minute candles minus that in falling ones" {...head}>
                      Net flow
                    </SortHead>
                    <TableHead className="px-3">Structure</TableHead>
                    <TableHead className="px-3">Order block</TableHead>
                    <TableHead className="px-3">Liquidity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((s) => (
                    <TableRow key={s.sym}>
                      <TableCell className="px-3">
                        <ChartLink symbol={s.sym} />
                      </TableCell>
                      <TableCell className="px-3 text-body-sm">
                        <TextLink to={stockHref(s.sym)} className="font-normal text-muted-foreground">
                          {s.sector}
                        </TextLink>
                      </TableCell>
                      <TableCell className="px-3 text-right font-num tabular-nums">{num(s.ltp)}</TableCell>
                      {(["pct", "from_open"] as const).map((k) => (
                        <TableCell key={k} className={cn("px-3 text-right font-num tabular-nums", toneOf(s[k]))}>
                          {pct(s[k])}
                        </TableCell>
                      ))}
                      <TableCell className={cn("px-3 text-right font-num tabular-nums", toneOf(s.disp))}>{num(s.disp)}</TableCell>
                      <TableCell className="px-3 text-right font-num tabular-nums">{s.flow && s.flow.rel !== null ? `${num(s.flow.rel, 1)}×` : num(null)}</TableCell>
                      <TableCell className={cn("whitespace-nowrap px-3 text-right font-num tabular-nums", toneOf(s.flow?.net))}>{s.flow ? `${s.flow.net < 0 ? "-" : "+"}${crore(Math.abs(s.flow.net))}` : num(null)}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 text-body-sm">
                        {s.read?.struct ? (
                          <>
                            <span className={s.read.struct.dir === "bull" ? "text-bullish" : "text-bearish"}>
                              {s.read.struct.type} {s.read.struct.dir === "bull" ? "↑" : "↓"}
                            </span>{" "}
                            {s.read.struct.time}
                          </>
                        ) : (
                          "–"
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-3 text-body-sm">{s.read?.ob ? `${Math.abs(s.read.ob.dist_pct)}% ${s.read.ob.dist_pct < 0 ? "below" : "above"}` : "–"}</TableCell>
                      <TableCell className="whitespace-nowrap px-3 text-body-sm">{s.liq?.length ? `${s.liq.join(" + ")} swept` : "–"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ScrollRegion>
          </section>
        </>
      ) : null}
      <SentAlerts types={SWING_ALERTS} />
      <ChartPopup board={d} />
    </div>
  );
}
