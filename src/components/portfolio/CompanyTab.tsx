/** Is the company strong, and how did its share do? Score, price changes as blocks, and the usual ratios. */
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { CandlestickChart } from "lucide-react";
import { heat, scaleOf } from "@/components/desk/heat";
import { Panel, STICKY_CELL } from "@/components/positions/ui";
import { ScrollRegion } from "@/components/ScrollRegion";
import { sortRows, type Sort } from "@/components/stockScan/format";
import { SortHead } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink } from "@/components/swing/ChartPopup";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DASH, formatDateIST, formatNumberIN, formatPct } from "@/lib/options";
import { fundamentalStrength, gradeOf, levelOf, PERIODS, useFigures, useScores, type Figures, type Level } from "@/lib/portfolio/company";
import type { Holding } from "@/lib/portfolio/reports";
import type { Research } from "@/lib/swing/api";
import { cn } from "@/lib/utils";

const MOVES = [["d1", "1D"], ...PERIODS] as const;
type Move = (typeof MOVES)[number][0];
const pct = (v: number) => formatPct(v, { decimals: 1 });
const grown = (v: number) => formatPct(v, { decimals: 1, signed: true });
const times = (v: number) => `${formatNumberIN(v, 2)}×`;

type Ratio = Exclude<keyof Figures, "symbol" | "change" | "day" | "sectorPe" | "sectorPb" | "sectorRoce">;
const RATIOS: ReadonlyArray<readonly [Ratio, string, string, (v: number) => string]> = [
  ["pe", "P/E", "Price as a multiple of the last 12 months' profit. Green up to the sector's, red above 1.5 times it.", (v) => formatNumberIN(v, 1)],
  ["pb", "P/B", "Price as a multiple of the company's own capital. Green up to the sector's, red above 1.5 times it.", (v) => formatNumberIN(v, 1)],
  ["roce", "ROCE", "Return on capital employed: operating profit of 12 months on own capital plus debt. Calculated here, so other sites can differ. Not for banks and lenders. Green from 15%, red below 10%.", pct],
  ["roe", "ROE", "Return on equity: profit on the company's own capital. Green from 15%, red below 10%.", pct],
  ["de", "Debt/equity", "Debt as a multiple of own capital. Green up to 1, red above 2. No colour for banks and lenders, where it is high by nature.", times],
  ["margin", "Net margin", "Profit left from sales, last 12 months. Green from 10%, red below 5%, no colour for banks and lenders.", pct],
  ["salesGrowth", "Sales growth", "Last 12 months against the 12 before. Green from 10%, red when it shrinks.", grown],
  ["profitGrowth", "Profit growth", "Last 12 months against the 12 before. Green from 10%, red when it shrinks.", grown],
  ["dividend", "Dividend", "Dividends of a year as a share of the price", pct],
  ["marketCap", "Market value", "In crore rupees", (v) => `₹${formatNumberIN(v / 1e7, 0)} cr`],
];

const LEVEL: Record<Level, { cls: string; label: string }> = {
  good: { cls: "bg-wash-profit", label: "Healthy" },
  watch: { cls: "bg-wash-warning", label: "Watch" },
  risk: { cls: "bg-wash-loss text-bearish", label: "Risk" },
};
/** The sector's own value under P/E, P/B and ROCE. */
const BESIDE: Partial<Record<Ratio, "sectorPe" | "sectorPb" | "sectorRoce">> = { pe: "sectorPe", pb: "sectorPb", roce: "sectorRoce" };

const toneOf = (score: number) => (score >= 62 ? "bullish" : score >= 48 ? "warning" : "bearish");

function Score({ value, waiting, title }: { value: number | null; waiting: boolean; title?: string }) {
  if (value === null) return <span className="text-muted-foreground" title={title}>{waiting ? "…" : DASH}</span>;
  return (
    <span className="inline-flex items-center gap-2" title={title}>
      <b className="w-7 text-right font-num tabular-nums">{value}</b>
      <Badge variant={toneOf(value)}>{gradeOf(value)}</Badge>
    </span>
  );
}

const Stock = ({ h, children }: { h: Holding; children?: ReactNode }) => (
  <TableCell className={cn(STICKY_CELL, "whitespace-nowrap")}>
    <ChartLink symbol={h.symbol} tf="1d" className="inline-flex items-center gap-1.5">
      {h.symbol} <CandlestickChart className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
      <span className="sr-only">: open the chart</span>
    </ChartLink>
    <span className="block max-w-44 truncate text-body-sm text-muted-foreground">{h.name || "Not found on NSE"}</span>
    {children}
  </TableCell>
);

type ScoreKey = "symbol" | "total" | "strength" | Move;

export function CompanyTab({ holdings }: { holdings: Holding[] }) {
  const symbols = useMemo(() => [...holdings].sort((a, b) => (b.value ?? 0) - (a.value ?? 0)).map((h) => h.symbol), [holdings]);
  const figures = useFigures(symbols);
  const scores = useScores(symbols);
  const [byScore, setByScore] = useState<Sort<ScoreKey>>({ key: "total", desc: true });
  const [byRatio, setByRatio] = useState<Sort<"symbol" | "sector" | Ratio>>({ key: "marketCap", desc: true });
  const [find, setFind] = useState("");
  const [picked, setSector] = useState("all");
  const [grouped, setGrouped] = useState<"stock" | "sector">("stock");

  const rows = holdings.map((h) => {
    const q = scores[symbols.indexOf(h.symbol)];
    const note: Research | undefined = q?.data;
    const f = figures.data?.get(h.symbol) ?? null;
    const before = h.value !== null && h.day !== null ? h.value - h.day : 0;
    const moves: Record<Move, number | null> = { d1: h.day !== null && before > 0 ? (h.day / before) * 100 : null, w1: null, m1: null, m3: null, m6: null, y1: null, ...f?.change };
    const strength = note ? fundamentalStrength(note) : null;
    // A fund has no results: its score would rest on the share price and the sector alone.
    return { h, f, moves, note, total: strength === null ? null : (note?.total ?? null), strength, waiting: !!q?.isFetching, error: q?.error ? (q.error as Error).message : null };
  });
  const scale = Object.fromEntries(MOVES.map(([k]) => [k, scaleOf(rows.map((r) => r.moves[k]))])) as Record<Move, number>;
  const waiting = rows.filter((r) => r.waiting).length;
  const failed = rows.filter((r) => r.error);
  const day = rows.map((r) => r.f?.day ?? "").sort().at(-1);
  // Holdings come largest first, so the sectors do about the same.
  const sectors = [...new Set(holdings.map((h) => h.sector))];
  const sector = sectors.includes(picked) ? picked : "all";
  const word = find.trim().toLowerCase();
  const shown = rows.filter(({ h }) => (sector === "all" || h.sector === sector) && `${h.symbol} ${h.name}`.toLowerCase().includes(word));
  const groupsOf = (list: typeof rows) => (grouped === "stock" ? [["", list] as const] : sectors.map((s) => [s, list.filter((r) => r.h.sector === s)] as const).filter(([, l]) => l.length));
  const whole = holdings.reduce((a, h) => a + (h.value ?? 0), 0);
  const groupRow = (name: string, list: typeof rows, span: number) => {
    const f = list.find((r) => r.f?.sectorPe)?.f;
    const facts = [`${list.length} stock${list.length === 1 ? "" : "s"}`, whole ? `${pct((list.reduce((a, r) => a + (r.h.value ?? 0), 0) / whole) * 100)} of the portfolio` : "", f?.sectorPe ? `sector P/E ${formatNumberIN(f.sectorPe, 1)}` : "", f?.sectorRoce ? `sector ROCE ${pct(f.sectorRoce)}` : ""];
    return (
      <TableRow className="bg-muted/50 hover:bg-muted/50">
        <th scope="colgroup" colSpan={span} className="px-4 py-2 text-left text-body-sm font-normal text-muted-foreground">
          <span className="sticky left-4 inline-block"><b className="text-foreground">{name}</b> · {facts.filter(Boolean).join(" · ")}</span>
        </th>
      </TableRow>
    );
  };
  const scored = sortRows(shown, byScore, (r, k) => (k === "symbol" ? r.h.symbol : k === "total" || k === "strength" ? r[k] : r.moves[k]));
  const rated = sortRows(shown, byRatio, (r, k) => (k === "symbol" ? r.h.symbol : k === "sector" ? r.h.sector : (r.f?.[k] ?? null)));

  return (
    <div className="space-y-4">
      {figures.error ? (
        <p role="alert" className="text-body-sm text-warning">
          {(figures.error as Error).message}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Input type="search" className="w-full sm:w-56" placeholder="Find a stock" aria-label="Find a stock" value={find} onChange={(e) => setFind(e.target.value)} />
        <Select value={sector} onValueChange={setSector}>
          <SelectTrigger className="w-56" aria-label="Sector">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All sectors</SelectItem>
            {[...sectors].sort().map((s) => (
              <SelectItem key={s} value={s}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Segmented value={grouped} onChange={setGrouped} ariaLabel="Arrange by" size="md" options={[{ value: "stock", label: "By stock" }, { value: "sector", label: "By sector" }]} />
        <p role="status" className="text-body-sm text-muted-foreground">{shown.length === rows.length ? `${rows.length} stocks` : `${shown.length} of ${rows.length} stocks`}</p>
      </div>
      <Panel title="Strength and price change" subtitle="Choose a stock to open its chart with levels, results and the full research note." bodyClassName="p-0">
        <p role="status" className="px-4 py-2 text-body-sm text-muted-foreground">
          {waiting
            ? `Reading the scores: ${rows.length - waiting} of ${rows.length}. A company's first score of the week takes up to 20 seconds.`
            : failed.length
              ? `No score for ${failed.slice(0, 6).map((r) => r.h.symbol).join(", ")}${failed.length > 6 ? ` and ${failed.length - 6} more` : ""}: ${failed[0].error === "swing-engine-off" ? "the swing engine is not running" : failed[0].error}.`
              : "Scores are out of 100 and at most a week old. Funds, and companies with too few results, have none."}
        </p>
        <ScrollRegion label="Strength and price change">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead id="symbol" sort={byScore} onSort={setByScore} align="left">Stock</SortHead>
                <SortHead id="total" sort={byScore} onSort={setByScore} align="left" title="The score of the Smart money page's research note: business, growth, profit, debt, valuation, industry and a tenth for the share price">Company score</SortHead>
                <SortHead id="strength" sort={byScore} onSort={setByScore} align="left" title="Only the four parts about the company itself: business, growth, profitability and financial health">Fundamental strength</SortHead>
                {MOVES.map(([k, label]) => (
                  <SortHead key={k} id={k} sort={byScore} onSort={setByScore}>{label}</SortHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupsOf(scored).map(([name, list]) => (
                <Fragment key={name}>
                  {name ? groupRow(name, list, 3 + MOVES.length) : null}
                  {list.map(({ h, note, total, strength, moves, waiting: w, error }) => {
                    const parts = note ? Object.entries(note.scores).filter(([, v]) => v !== null).map(([k, v]) => `${k} ${v}/10`).join(", ") : (error ?? undefined);
                    return (
                      <TableRow key={h.symbol}>
                        <Stock h={h} />
                        <TableCell className="px-3"><Score value={total} waiting={w} title={parts} /></TableCell>
                        <TableCell className="px-3"><Score value={strength} waiting={w} title={parts} /></TableCell>
                        {MOVES.map(([k]) => (
                          <TableCell key={k} className="p-0.5">
                            <span className="block min-w-[4.5rem] rounded-md px-2 py-2 text-center font-num text-body-sm tabular-nums" style={heat(moves[k], scale[k])}>
                              {moves[k] === null ? DASH : grown(moves[k])}
                            </span>
                          </TableCell>
                        ))}
                      </TableRow>
                    );
                  })}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
      </Panel>
      <Panel title="Company figures" subtitle={day ? `As of ${formatDateIST(day)}. They are renewed once a month.` : "Not loaded yet."} bodyClassName="p-0">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-body-sm text-muted-foreground">
          {Object.values(LEVEL).map((l) => (
            <span key={l.label} className={cn("rounded-md px-2 py-0.5 text-foreground", l.cls)}>{l.label}</span>
          ))}
          <span>Common rules of thumb: point at a column's name for its limits. “Sector” is the middle value of the sector's companies worth ₹1,000 crore or more.</span>
        </p>
        <ScrollRegion label="Company figures">
          <Table>
            <TableHeader>
              <TableRow>
                <SortHead id="symbol" sort={byRatio} onSort={setByRatio} align="left">Stock</SortHead>
                <SortHead id="sector" sort={byRatio} onSort={setByRatio} align="left">Sector</SortHead>
                {RATIOS.map(([k, label, title]) => (
                  <SortHead key={k} id={k} sort={byRatio} onSort={setByRatio} title={title}>{label}</SortHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groupsOf(rated).map(([name, list]) => (
                <Fragment key={name}>
                  {name ? groupRow(name, list, 2 + RATIOS.length) : null}
                  {list.map(({ h, f }) => (
                    <TableRow key={h.symbol}>
                      <Stock h={h} />
                      <TableCell className="whitespace-nowrap px-3 text-body-sm text-muted-foreground">{h.sector}</TableCell>
                      {RATIOS.map(([k, , , show]) => {
                        const v = f?.[k] ?? null;
                        const level = f ? levelOf(k, f, h.sector) : null;
                        const beside = BESIDE[k] ? (f?.[BESIDE[k]] ?? null) : null;
                        return (
                          <TableCell key={k} className="whitespace-nowrap p-0.5 text-right font-num tabular-nums">
                            <span className={cn("block rounded-md px-2.5 py-1.5", level && LEVEL[level].cls)} title={level ? LEVEL[level].label : undefined}>
                              {v !== null ? show(v) : level ? "Loss" : DASH}
                              {level ? <span className="sr-only">, {LEVEL[level].label}</span> : null}
                              {beside !== null ? <span className="block text-label text-muted-foreground">sector {show(beside)}</span> : null}
                            </span>
                          </TableCell>
                        );
                      })}
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </ScrollRegion>
      </Panel>
    </div>
  );
}
