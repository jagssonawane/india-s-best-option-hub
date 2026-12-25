import { whileTrading } from "@/lib/marketData/policy";
import { Fragment, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { heat, scaleOf } from "@/components/desk/heat";
import { PublishButton } from "@/components/desk/PublishButton";
import { num, pct, sortRows, type Sort } from "@/components/stockScan/format";
import { Disclaimer, SortHead } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, LabTag, Panel, TextLink } from "@/components/swing/parts";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useDesk, type SectorReturns, type SectorTable } from "@/lib/desk/api";
import { formatDateIST } from "@/lib/options";
import { stockHref } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";

type View = "own" | "nifty";
const cell = "whitespace-nowrap px-1.5 text-right font-num tabular-nums";

export default function SectorPerformance() {
  useDocumentTitle("Sector performance");
  const q = useDesk<SectorTable>("sectors", undefined, { every: whileTrading(900_000) });
  const d = q.data;
  const [view, setView] = useState<View>("own");
  const [level, setLevel] = useState<"sector" | "industry">("sector");
  const [weight, setWeight] = useState<"equal" | "cap">("cap");
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<string>>({ key: "d1", desc: true });
  const keys = d?.periods.map((p) => p.key) ?? [];
  /** The figure a cell shows: the return itself, or how far it is ahead of NIFTY's. */
  const of = (r: SectorReturns, k: string) => {
    const [v, n] = [r[k], d?.nifty[k]];
    return view === "own" || k === "high" ? (v ?? null) : typeof v === "number" && typeof n === "number" ? v - n : null;
  };
  const beats = (r: SectorReturns) => keys.filter((k) => (of(r, k) ?? 0) > 0).length;
  const word = text.trim().toLowerCase();
  const groups = (d?.groups ?? []).filter((g) => g.level === level && (!word || `${g.name} ${g.parent}`.toLowerCase().includes(word) || g.members.some((m) => m.toLowerCase().startsWith(word))));
  const rows = sortRows(groups, sort, (g, k) => (k === "name" ? g.name : k === "n" ? g.n : k === "beats" ? beats(g[weight]) : of(g[weight], k)));
  const scale = Object.fromEntries(keys.map((k) => [k, scaleOf(groups.map((g) => of(g[weight], k)))]));
  const head = { sort, onSort: setSort };
  const cells = (r: SectorReturns, tint: boolean) => (
    <>
      <TableCell className={cn(cell, "text-muted-foreground")}>{pct(of(r, "high"), 1)}</TableCell>
      {keys.map((k) => (
        <TableCell key={k} className={cell} style={tint ? heat(of(r, k), scale[k]) : undefined}>
          {pct(of(r, k))}
        </TableCell>
      ))}
      {view === "nifty" ? <TableCell className={cell}>{`${beats(r)}/${keys.length}`}</TableCell> : null}
    </>
  );
  const top = sort.key in scale ? sort.key : "d1";
  const label = d?.periods.find((p) => p.key === top)?.label;
  return (
    <div className="space-y-3 pb-4">
      <PageHeader variant="compact" title="Sector performance" description="Every sector and industry over nine periods, from one day to five years: its own return, or how far it is ahead of or behind NIFTY. Open a row for its companies." source={<LabTag meta={d?.meta} loading={q.isPending} />} />
      <LabState label="Sector performance" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d ? (
        <Tabs value={view} onValueChange={(v) => setView(v as View)}>
          <TabsList>
            <TabsTrigger value="own">Own returns</TabsTrigger>
            <TabsTrigger value="nifty">Against NIFTY</TabsTrigger>
          </TabsList>
          <Panel
            className="mt-3"
            title={view === "own" ? `Returns up to ${formatDateIST(d.day)}` : `Ahead of or behind NIFTY, up to ${formatDateIST(d.day)}`}
            actions={<PublishButton title={`Sectors ${view === "own" ? "" : "against NIFTY "}over ${label}, ${formatDateIST(d.day)}`} text={rows.slice(0, 10).map((g) => `${g.name} ${pct(of(g[weight], top))}`).join("\n")} />}
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <Segmented
                ariaLabel="Size of the groups"
                size="md"
                value={level}
                onChange={(v) => {
                  setLevel(v);
                  setOpen(null);
                }}
                options={[
                  { value: "sector", label: "Sectors" },
                  { value: "industry", label: "Industries" },
                ]}
              />
              <Segmented
                ariaLabel="Weight of each company"
                size="md"
                value={weight}
                onChange={setWeight}
                options={[
                  { value: "cap", label: "Market value", title: "Large companies count more, as in NIFTY" },
                  { value: "equal", label: "Equal", title: "Every company counts the same" },
                ]}
              />
              <div className="relative min-w-0 flex-1 sm:max-w-64">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input type="search" aria-label="Search sectors or companies" placeholder="Sector or company" className="pl-9" value={text} onChange={(e) => setText(e.target.value)} />
              </div>
            </div>
            <ScrollRegion label="Sector performance">
              <Table>
                <TableHeader>
                  <TableRow>
                    <SortHead id="name" align="left" {...head}>
                      {level === "sector" ? "Sector" : "Industry"}
                    </SortHead>
                    <SortHead id="high" title="Distance from the highest close of the last year" {...head}>
                      52W high
                    </SortHead>
                    {d.periods.map((p) => (
                      <SortHead key={p.key} id={p.key} title={p.yearly ? "Return per year" : undefined} {...head}>
                        {p.label}
                        {p.yearly ? "*" : ""}
                      </SortHead>
                    ))}
                    {view === "nifty" ? (
                      <SortHead id="beats" title="Periods in which it did better than NIFTY" {...head}>
                        Beats NIFTY
                      </SortHead>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  <TableRow className="bg-muted/60">
                    <TableCell className="px-3 font-semibold">NIFTY 50</TableCell>
                    {view === "own" ? (
                      cells(d.nifty, false)
                    ) : (
                      <>
                        <TableCell className={cn(cell, "text-muted-foreground")}>{pct(d.nifty.high, 1)}</TableCell>
                        <TableCell colSpan={keys.length + 1} className="px-2.5 text-body-sm text-muted-foreground">
                          The line the others are measured from. Figures below are percentage points.
                        </TableCell>
                      </>
                    )}
                  </TableRow>
                  <TableRow className="bg-muted/60">
                    <TableCell className="px-3 font-semibold sm:whitespace-nowrap">All {d.all.n} companies</TableCell>
                    {cells(d.all[weight], false)}
                  </TableRow>
                  {rows.map((g) => {
                    const on = open === g.name;
                    return (
                      <Fragment key={g.name}>
                        <TableRow>
                          <TableCell className="min-w-36 px-3 max-sm:px-1">
                            <button type="button" aria-expanded={on} onClick={() => setOpen(on ? null : g.name)} className="flex items-center gap-1 rounded-chip max-sm:w-32 max-sm:whitespace-normal sm:whitespace-nowrap text-left font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none">
                              <ChevronRight className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", on && "rotate-90")} aria-hidden="true" />
                              {g.name}
                              <span className="font-normal text-muted-foreground">{g.n}</span>
                            </button>
                          </TableCell>
                          {cells(g[weight], true)}
                        </TableRow>
                        {on
                          ? sortRows(g.members, sort, (m, k) => (k in scale || k === "high" ? of(d.stocks[m] as SectorReturns, k) : d.stocks[m].mcap_cr)).map((m) => (
                              <TableRow key={m} className="text-body-sm">
                                <TableCell className="max-w-36 px-3 pl-8 sm:max-w-64">
                                  <TextLink to={stockHref(m)}>{m}</TextLink>
                                  <span className="block truncate text-muted-foreground">
                                    {d.stocks[m].name}, ₹{num(d.stocks[m].mcap_cr, 0)} cr
                                  </span>
                                </TableCell>
                                {cells(d.stocks[m] as SectorReturns, true)}
                              </TableRow>
                            ))
                          : null}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </ScrollRegion>
            {rows.length ? null : <p className="mt-2 text-body-sm text-muted-foreground">Nothing found for “{text}”.</p>}
            <p className="mt-2 max-w-[95ch] text-body-sm text-muted-foreground">
              * Per year. A basket is bought at the start of the period and held. The {d.all.n} companies are today's NIFTY 500 and F&O list, also for past years: companies that did badly and left it are missing, so long periods look better than they were. NIFTY is without dividends, as are the sectors. Industries need three companies or more.
            </p>
          </Panel>
        </Tabs>
      ) : null}
      <Disclaimer />
    </div>
  );
}
