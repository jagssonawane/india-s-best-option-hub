import { useMemo, useState } from "react";
import { ChartCandlestick, Download, Pencil, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { PublishButton } from "@/components/desk/PublishButton";
import { StockChart } from "@/components/StockChart";
import { SourceBadge } from "@/components/option-chain/SourceBadge";
import { RowActions } from "@/components/screener/RowActions";
import { ScanBacktestPanel } from "@/components/stockScan/ScanBacktestPanel";
import { ScannerEditor } from "@/components/stockScan/ScannerEditor";
import { PANEL, num, pct, sortRows, toCsv, toneOf, type Sort } from "@/components/stockScan/format";
import { Disclaimer, LoadError, LoadProgress, MissingNote, SortHead } from "@/components/stockScan/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { downloadText } from "@/lib/download";
import { formatDateIST, getMarketSession } from "@/lib/options";
import { STATIC_FNO_STOCKS, STATIC_SECTOR_OF } from "@/lib/screener/universe";
import { adjustGaps, lastFinishedDay } from "@/lib/stockScan/candles";
import { MIN_BARS_FOR_LEVELS, macdLevels, nearestLevels } from "@/lib/stockScan/macdLevels";
import {
  BUILT_IN_SCANNERS,
  MAX_SAVED,
  loadScanners,
  matches,
  saveScanners,
  select,
  type StockScanner,
} from "@/lib/stockScan/scanners";
import { snapshot, type NumberKey, type StockSnapshot } from "@/lib/stockScan/snapshot";
import { useDailySeries } from "@/lib/stockScan/useSeries";
import { cn } from "@/lib/utils";

interface Row extends StockSnapshot {
  support: number | null;
  resistance: number | null;
}
type Key = NumberKey | "symbol";

const COLUMNS: ReadonlyArray<{
  key: NumberKey;
  label: string;
  title: string;
  show: (v: number | null) => string;
  toned?: boolean;
}> = [
  { key: "price", label: "Price", title: "Last close (₹)", show: (v) => num(v) },
  { key: "change_pct", label: "Chg %", title: "Change from the previous close", show: (v) => pct(v), toned: true },
  { key: "gap_pct", label: "Gap", title: "Opening gap from the previous close", show: (v) => pct(v), toned: true },
  {
    key: "rel_volume",
    label: "Rel vol",
    title: "Volume ÷ its 10-day average",
    show: (v) => (v === null ? num(null) : `${num(v, 1)}×`),
  },
  {
    key: "range_atr",
    label: "Range",
    title: "Day's range ÷ the 14-day ATR before it",
    show: (v) => (v === null ? num(null) : `${num(v, 1)}×`),
  },
  { key: "rsi14", label: "RSI", title: "Wilder's RSI 14", show: (v) => num(v, 0) },
  {
    key: "strength",
    label: "Strength",
    title: "0–100: close in the day's range, relative volume, gain and trend",
    show: (v) => num(v, 0),
  },
  {
    key: "rating",
    label: "Rating",
    title: "0–100: averages, RSI and nearness to the 52-week high",
    show: (v) => num(v, 0),
  },
  { key: "below_52w_pct", label: "52W high", title: "Distance from the 52-week high", show: (v) => pct(v, 1) },
];

export default function StockScanner() {
  useDocumentTitle("Stock scanner");
  const daily = useDailySeries(STATIC_FNO_STOCKS, undefined, getMarketSession() !== "open"); // its backtest uses the same candles
  const [saved, setSaved] = useState<StockScanner[]>(loadScanners);
  const [activeId, setActiveId] = useState(BUILT_IN_SCANNERS[0].id);
  const [sort, setSort] = useState<Sort<Key> | null>(null);
  const [editing, setEditing] = useState<StockScanner | "new" | null>(null);
  const [chart, setChart] = useState<string | null>(null);

  const scanners = [...BUILT_IN_SCANNERS, ...saved];
  const active = scanners.find((s) => s.id === activeId) ?? BUILT_IN_SCANNERS[0];
  const prices = useMemo(() => (daily.data ? adjustGaps(daily.data.series) : null), [daily.data]);
  const series = prices?.series;
  const sample = daily.data?.source === "sample";

  const all = useMemo<Row[]>(() => {
    if (!series) return [];
    const snaps = [...series].flatMap(([symbol, bars]) => {
      const s = snapshot(symbol, bars);
      return s ? [{ s, bars }] : [];
    });
    // A halted stock's old candle is not today's scan.
    const day = snaps.reduce((d, { s }) => (s.day > d ? s.day : d), "");
    return snaps
      .filter(({ s }) => s.day === day)
      .map(({ s, bars }) => ({
        ...s,
        ...(bars.length >= MIN_BARS_FOR_LEVELS
          ? nearestLevels(macdLevels(bars), s.values.price ?? 0)
          : { support: null, resistance: null }),
      }));
  }, [series]);
  const day = all[0]?.day;
  const running = !!day && day > lastFinishedDay();

  const current = sort ?? { key: active.sort, desc: active.desc };
  const picked = select(active, all) as Row[];
  const rows = sort ? sortRows(picked, sort, (r, k) => (k === "symbol" ? r.symbol : r.values[k])) : picked;

  const pick = (id: string) => {
    setActiveId(id);
    setSort(null);
  };
  const store = (list: StockScanner[]) => {
    if (saveScanners(list)) setSaved(list);
    else toast.error("Not saved", { description: "This browser refused to store the scanner." });
  };
  const exportCsv = () =>
    downloadText(
      `scan_${active.id}_${day}${sample ? "_SAMPLE" : ""}.csv`,
      toCsv(
        ["symbol", "sector", "day", ...COLUMNS.map((c) => c.key), "trend", "support", "resistance", "note"],
        rows.map((r) => [
          r.symbol,
          STATIC_SECTOR_OF[r.symbol],
          r.day,
          ...COLUMNS.map((c) => r.values[c.key]?.toFixed(2)),
          r.trend,
          r.support?.toFixed(2),
          r.resistance?.toFixed(2),
          r.note,
        ]),
      ),
    );

  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Stock scanner"
        description="Daily price and volume scans of the F&O stocks: breakouts, gaps, momentum and quiet set-ups. Test any scan on past days, then open the stock's option chain."
        source={<SourceBadge source={daily.data?.source ?? "none"} asOf={daily.data?.asOf} loading={daily.isPending} />}
        actions={
          <Button
            size="pill"
            variant="secondary"
            disabled={saved.length >= MAX_SAVED}
            onClick={() => setEditing("new")}
          >
            <Plus aria-hidden="true" /> New scanner
          </Button>
        }
      />

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Scanners">
        {scanners.map((s) => (
          <Chip
            key={s.id}
            selected={s.id === active.id}
            title={s.description || undefined}
            meta={all.length ? all.filter((r) => matches(s, r)).length : undefined}
            onClick={() => pick(s.id)}
            onRemove={
              saved.includes(s)
                ? () => {
                    store(saved.filter((x) => x.id !== s.id));
                    toast.success(`${s.name} deleted`, { action: { label: "Undo", onClick: () => store(saved) } });
                  }
                : undefined
            }
            removeLabel={`Delete ${s.name}`}
          >
            {s.name}
          </Chip>
        ))}
      </div>

      {daily.isPending ? <LoadProgress {...daily.progress} label="Loading two years of daily candles" /> : null}
      {daily.isError ? <LoadError error={daily.error} onRetry={() => void daily.refetch()} /> : null}

      {series ? (
        <Tabs defaultValue="results">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <TabsList>
              <TabsTrigger value="results">Results ({rows.length})</TabsTrigger>
              <TabsTrigger value="backtest">Backtest</TabsTrigger>
            </TabsList>
            <p className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
              <span>
                {active.description ||
                  `Your scanner, ${active.conditions.length} filter${active.conditions.length === 1 ? "" : "s"}`}
                {day ? ` · ${formatDateIST(day)}` : ""}
              </span>
              {running ? <Badge variant="info">Day in progress</Badge> : null}
              {saved.includes(active) ? (
                <Button size="sm" variant="ghost" onClick={() => setEditing(active)}>
                  <Pencil aria-hidden="true" /> Edit
                </Button>
              ) : null}
            </p>
          </div>
          <TabsContent value="results" className="mt-3 space-y-2">
            <div className={PANEL}>
              <div className="flex items-center justify-end gap-2 px-3 py-2">
                <Button size="sm" variant="ghost" onClick={() => void daily.refetch()} disabled={daily.isFetching}>
                  <RefreshCw
                    className={cn(daily.isFetching && "animate-spin motion-reduce:animate-none")}
                    aria-hidden="true"
                  />{" "}
                  Refresh
                </Button>
                <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!rows.length}>
                  <Download aria-hidden="true" /> Export CSV
                </Button>
                {rows.length ? (
                  <PublishButton
                    title={`${active.name}, ${formatDateIST(day!)}${sample ? " (sample data)" : ""}`}
                    text={rows.slice(0, 20).map((r) => `${r.symbol}: ${num(r.values.price)}${r.note ? `, ${r.note}` : ""}`).join("\n") + (rows.length > 20 ? `\nand ${rows.length - 20} more` : "")}
                  />
                ) : null}
              </div>
              {rows.length === 0 ? (
                <p className="px-4 pb-4 text-body-sm text-muted-foreground">
                  No F&amp;O stock matches this scan{day ? ` on ${formatDateIST(day)}` : ""}.
                </p>
              ) : (
                <Table>
                  <caption className="sr-only">{active.name} results</caption>
                  <TableHeader>
                    <TableRow>
                      <SortHead<Key> id="symbol" sort={current} onSort={setSort} align="left">
                        Symbol
                      </SortHead>
                      {COLUMNS.map((c) => (
                        <SortHead<Key> key={c.key} id={c.key} sort={current} onSort={setSort} title={c.title}>
                          {c.label}
                        </SortHead>
                      ))}
                      <TableHead className="px-3 text-right" title="Nearest level from MACD crosses">
                        Support
                      </TableHead>
                      <TableHead className="px-3 text-right" title="Nearest level from MACD crosses">
                        Resistance
                      </TableHead>
                      <TableHead className="px-3">Note</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.symbol}>
                        <TableCell className="px-3 py-2">
                          <span className="flex items-center gap-1.5">
                            <RowActions symbol={r.symbol} />
                            <button
                              type="button"
                              onClick={() => setChart(r.symbol)}
                              className="inline-flex items-center gap-1 rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                              aria-label={`Open ${r.symbol} chart`}
                            >
                              {r.symbol}
                              <ChartCandlestick className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                            </button>
                          </span>
                          <span className="block pl-7 text-body-sm text-muted-foreground">
                            {STATIC_SECTOR_OF[r.symbol]}
                          </span>
                        </TableCell>
                        {COLUMNS.map((c) => (
                          <TableCell
                            key={c.key}
                            className={cn("px-3 py-2 text-right", c.toned && toneOf(r.values[c.key]))}
                          >
                            {c.show(r.values[c.key])}
                          </TableCell>
                        ))}
                        <TableCell className="px-3 py-2 text-right">{num(r.support)}</TableCell>
                        <TableCell className="px-3 py-2 text-right">{num(r.resistance)}</TableCell>
                        <TableCell className="min-w-[220px] px-3 py-2 font-sans text-body-sm text-muted-foreground">
                          {r.note}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
            <MissingNote symbols={daily.data?.failed ?? []} adjusted={prices?.adjusted} />
          </TabsContent>
          <TabsContent value="backtest" className="mt-3">
            <ScanBacktestPanel key={JSON.stringify(active)} scanner={active} series={series} sample={sample} />
          </TabsContent>
        </Tabs>
      ) : null}

      <Disclaimer />
      {editing ? (
        <ScannerEditor
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(s) => {
            store(saved.some((x) => x.id === s.id) ? saved.map((x) => (x.id === s.id ? s : x)) : [...saved, s]);
            pick(s.id);
            setEditing(null);
          }}
        />
      ) : null}
      {chart ? <StockChart asSheet open symbol={chart} onOpenChange={(o) => !o && setChart(null)} /> : null}
    </div>
  );
}
