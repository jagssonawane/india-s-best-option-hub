import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Pause, Play } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { num } from "@/components/stockScan/format";
import { ChartPopup } from "@/components/swing/ChartPopup";
import { PinLine } from "@/components/swing/PinLine";
import { SectorBubbles } from "@/components/swing/SectorBubbles";
import { Move, SectorSide, SectorWeb } from "@/components/swing/SectorInside";
import { StockSide, StockView, type PriceOf } from "@/components/swing/StockUpClose";
import { Crumbs, LabNote, LabSearch, LabState, LabTag, NewsList, Panel, Pct, TextLink } from "@/components/swing/parts";
import "@/components/swing/smart-money.css";
import "@/components/swing/sector-map.css";
import { Segmented } from "@/components/strategy/Segmented";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { useLab, type HorizonData, type MapRange, type SectorData, type StockData, type StockRow, type Tick } from "@/lib/swing/api";
import { clock, mapAt, nextSnap, sectorHref, stockHref } from "@/lib/swing/calc";

const RANGES: { value: MapRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "w1", label: "1 week" },
  { value: "m1", label: "1 month" },
  { value: "m3", label: "3 months" },
];

function Moves({ title, note, rows, up }: { title: string; note?: string; rows: HorizonData["climb"]; up: boolean }) {
  const list = rows
    .map((c) => ({ ...c, by: up ? c.from - c.to : c.to - c.from }))
    .filter((c) => c.by > 0)
    .sort((a, b) => b.by - a.by)
    .slice(0, 4);
  return (
    <>
      <h3>
        {title} {note ? <small>{note}</small> : null}
      </h3>
      {list.map((c) => (
        <p key={c.name} className="kv">
          <TextLink to={sectorHref(c.name)}>{c.name}</TextLink>
          <span>
            #{c.from} → #{c.to}{" "}
            <b className={up ? "up" : "down"}>
              {up ? "▲" : "▼"}
              {c.by}
            </b>
          </span>
        </p>
      ))}
      {list.length ? null : <p className="muted">None</p>}
    </>
  );
}

/** All sectors: the bubbles with the day's replay, NIFTY under them, and the ranks and news beside them. */
function Horizon({ range }: { range: MapRange }) {
  const [at, setAt] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const q = useLab<HorizonData>("horizon", { range }, { every: 30_000, ready: (d) => d.nifty.last !== null, keep: true });
  const tick = useLab<Tick>("tick", undefined, { every: 2000 });
  const label = RANGES.find((r) => r.value === range)?.label ?? "";
  // While another range loads, the old answer stays on screen under its own label.
  const d = q.data;
  const shown = d?.range ?? range;
  const today = shown === "today";
  const snaps = d?.snaps;
  const now = snaps?.at(-1)?.m ?? 0;
  const live = d && today && at === null && tick.data;
  const fresh: HorizonData | undefined =
    d && live
      ? {
          ...d,
          nifty: { ...d.nifty, v: tick.data?.nifty.v ?? d.nifty.v },
          sectors: d.sectors.map((s) => ({ ...s, v: tick.data?.sectors[s.name]?.v ?? s.v })),
        }
      : d;
  const map = fresh ? mapAt(fresh, today ? at : null) : null;
  const list = [...(map?.sectors ?? [])].sort((a, b) => (b.v ?? 0) - (a.v ?? 0));
  const missing = d && map && at !== null ? d.sectors.filter((s) => !map.sectors.some((m) => m.name === s.name)).map((s) => s.name) : [];
  const max = Math.max(1, ...list.map((s) => Math.abs(s.v ?? 0)));
  const under = map?.nifty === null || map?.nifty === undefined ? -1 : list.findIndex((s) => (s.v ?? 0) < (map.nifty ?? 0));

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setAt((m) => nextSnap(snaps ?? [], m ?? -1)), 380);
    return () => clearInterval(t);
  }, [playing, snaps]);
  useEffect(() => {
    if (at !== null && at >= now) {
      setAt(null);
      setPlaying(false);
    }
  }, [at, now]);
  useEffect(() => {
    setAt(null);
    setPlaying(false);
  }, [range]);

  return (
    <>
      <LabState label="Sector map" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d && map ? (
        <div className="map">
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2 px-3.5 pt-3">
              <div>
                <h2 className="text-body font-semibold">Sector horizon · {RANGES.find((r) => r.value === shown)?.label}</h2>
                <p className="muted">Higher is stronger; above the NIFTY line is beating the market. Click a sector to open it.</p>
              </div>
              {today && now > 0 ? (
                <div className="flex items-center gap-2 text-body-sm">
                  <button
                    type="button"
                    className="btn inline-flex items-center gap-1.5"
                    onClick={() => {
                      if (!playing && at === null) setAt(nextSnap(d.snaps, -1));
                      setPlaying(!playing);
                    }}
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                    {playing ? "Pause" : "Replay today"}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={now}
                    step={5}
                    value={at ?? now}
                    onChange={(e) => {
                      setPlaying(false);
                      setAt(Number(e.target.value));
                    }}
                    aria-label="Time of day to replay"
                    aria-valuetext={at === null ? "Now" : clock(at)}
                    className="w-32 sm:w-44"
                    style={{ accentColor: "var(--ml-blue)" }}
                  />
                  <span className="w-10">{at === null ? "Now" : clock(at)}</span>
                </div>
              ) : null}
            </div>
            {missing.length ? <p className="muted px-3.5">No record at {clock(at ?? 0)}: {missing.join(", ")}</p> : null}
            <SectorBubbles sectors={map.sectors} groups={d.groups} nifty={map.nifty} label={`Sectors against NIFTY, ${label}`} />
            <div className="border-t border-[var(--ml-line)] p-3.5">
              <h2 className="mb-1 text-body font-semibold">NIFTY 50 and the latest catalysts</h2>
              <PinLine chart={d.chart} name="NIFTY 50" />
            </div>
          </div>
          <aside className="side" aria-label="All sectors in numbers">
            {d.themes.length ? (
              <>
                <h3>
                  Themes beating NIFTY <small>today, middle stock</small>
                </h3>
                {d.themes.map((t) => (
                  <div key={t.name} className="kv">
                    <span>
                      <b>{t.name}</b>
                      <span className="muted block">{t.parent}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      {t.beat} of {t.n}
                      <span className="block">
                        <Move v={t.pct} />
                      </span>
                    </span>
                  </div>
                ))}
                <p className="muted mt-1">NSE has no index for these groups: half of a group's stocks did better than its middle stock, half worse.</p>
              </>
            ) : null}
            <Moves title="Climbing the ranks" note={today ? "since the open" : "against last week"} rows={d.climb} up />
            <Moves title="Slipping" rows={d.climb} up={false} />
            <h3>
              All 20 sectors <small>{at === null ? "above the line: beating NIFTY" : `at ${clock(at)}`}</small>
            </h3>
            <ol>
              {list.map((s, i) => (
                <li key={s.name}>
                  {i === under ? (
                    <p className="my-1 flex justify-between border-t border-dashed font-semibold" style={{ color: "var(--ml-blue)", borderColor: "currentColor" }}>
                      NIFTY 50 <span>{map.nifty === null ? "–" : <Pct v={map.nifty} className="text-inherit" />}</span>
                    </p>
                  ) : null}
                  <div className="grid grid-cols-[20px_minmax(0,1fr)_80px_62px] items-center gap-1.5 py-0.5">
                    <span className="muted">{i + 1}</span>
                    <TextLink to={sectorHref(s.name)} className="truncate font-normal">
                      {s.name}
                    </TextLink>
                    <span className="h-2 rounded-sm" style={{ width: `${(Math.abs(s.v ?? 0) / max) * 100}%`, background: `var(--ml-${(s.v ?? 0) >= 0 ? "up" : "down"})` }} aria-hidden="true" />
                    <span className="text-right">
                      <Move v={s.v} />
                    </span>
                  </div>
                </li>
              ))}
            </ol>
            <h3>
              News and policy <small>last 30 days</small>
            </h3>
            <NewsList items={d.news} />
          </aside>
        </div>
      ) : null}
    </>
  );
}

/** Every stock of the sector in numbers, also the ones the web has no room for. */
function StockTable({ d, live }: { d: SectorData; live: (s: StockRow) => StockRow }) {
  return (
    <Panel title={`Every stock of ${d.name}`} note={`${d.n} stocks`}>
      <ScrollRegion label={`Stocks of ${d.name}`} className="max-h-[480px] overflow-y-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Stock</TableHead>
              {["Price", "Today", "Week", "Month", "3 months", "Volume"].map((h) => (
                <TableHead key={h} className="text-right">
                  {h}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {d.groups
              .flatMap((g) => g.stocks)
              .map(live)
              .sort((a, b) => (b.pct ?? -99) - (a.pct ?? -99))
              .map((s) => (
                <TableRow key={s.sym}>
                  <TableCell>
                    <TextLink to={stockHref(s.sym)}>{s.sym}</TextLink> <span className="text-body-sm text-muted-foreground">{s.basic ?? s.group}</span>
                  </TableCell>
                  <TableCell className="text-right font-num tabular-nums">{num(s.ltp)}</TableCell>
                  {(["pct", "w1", "m1", "m3"] as const).map((k) => (
                    <TableCell key={k} className="text-right">
                      <Pct v={s[k]} />
                    </TableCell>
                  ))}
                  <TableCell className="text-right font-num tabular-nums">{s.vol_ratio === null ? "–" : `${num(s.vol_ratio)}×`}</TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      </ScrollRegion>
    </Panel>
  );
}

function Sector({ name }: { name: string }) {
  const q = useLab<SectorData>("sector", { name }, { every: 30_000 });
  const d = q.data;
  const syms = d?.groups.flatMap((g) => g.stocks.map((s) => s.sym)).slice(0, 150);
  const tick = useLab<Tick>("tick", { syms: syms?.join(",") }, { every: 2000, enabled: !!syms?.length, keep: true });
  const live = (s: StockRow): StockRow => {
    const t = tick.data?.stocks[s.sym];
    return t?.pct === null || t?.pct === undefined ? s : { ...s, pct: t.pct, ltp: t.ltp ?? s.ltp };
  };
  const now = tick.data?.sectors[name]?.v ?? d?.ix.pct ?? null;
  return (
    <>
      <LabState label="Sector" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d ? (
        <>
          <div className="map">
            <div>
              <SectorWeb d={d} now={now} live={live} />
              <div className="p-3.5">
                <h2 className="mb-1 text-body font-semibold">{d.name} against NIFTY 50</h2>
                <PinLine chart={d.chart} name={d.index} />
              </div>
            </div>
            <SectorSide d={d} now={now} tick={tick.data} />
          </div>
          <StockTable d={d} live={live} />
        </>
      ) : null}
    </>
  );
}

function Stock({ q }: { q: ReturnType<typeof useLab<StockData>> }) {
  const d = q.data;
  const syms = d ? [d.sym, ...d.peers.map((p) => p.sym)].slice(0, 150).join(",") : undefined;
  const tick = useLab<Tick>("tick", { syms }, { every: 2000, enabled: !!syms, keep: true });
  const priceOf: PriceOf = (s) => {
    const t = tick.data?.stocks[s.sym];
    return { ltp: t?.ltp ?? s.ltp, pct: t?.pct ?? s.pct };
  };
  return (
    <>
      <LabState label="Stock" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d && !d.row?.ltp ? <Panel>No prices for {d.sym}. The map covers the Nifty 500; use the search to pick a stock.</Panel> : null}
      {d?.row?.ltp ? (
        <div className="map">
          <div>
            <StockView d={d} priceOf={priceOf} />
            <div className="p-3.5">
              <h2 className="mb-1 text-body font-semibold">{d.sym} against NIFTY 50</h2>
              <PinLine chart={d.chart} name={d.sym} />
            </div>
          </div>
          <StockSide d={d} priceOf={priceOf} />
        </div>
      ) : null}
    </>
  );
}

/** One page, three views: a click on a sector or stock changes the map and its side panel in place. The view is in the address, so Back works. */
export default function SectorMap() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const symbol = params.get("symbol")?.toUpperCase();
  const name = symbol ? undefined : (params.get("name") ?? undefined);
  useDocumentTitle(symbol ? `${symbol} in the sector map` : name ? `${name} sector` : "Sector map");
  const [range, setRange] = useState<MapRange>("today");
  const status = useLab<{ classified: number; progress: string }>("status", undefined, { every: 30_000, ready: (d) => d.classified > 0 });
  const tick = useLab<Tick>("tick", undefined, { every: 2000 });
  const stock = useLab<StockData>("stock", { sym: symbol }, { every: 30_000, enabled: !!symbol });
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        tour={symbol ? "/sector-map?symbol" : name ? "/sector-map?name" : undefined}
        variant="compact"
        title="Sector map"
        description="20 NSE sectors against NIFTY: higher is stronger, a bigger bubble is a bigger sector, and the light trail shows where it was 30 minutes ago. Click a sector for its stocks, a stock for its own view. Sectors are NSE's own indices."
        source={<LabTag meta={tick.data?.meta} loading={tick.isPending} />}
        actions={
          <>
            {symbol || name ? null : <Segmented<MapRange> ariaLabel="Period" value={range} onChange={setRange} options={RANGES} size="md" />}
            <LabSearch onStock={(s) => navigate(stockHref(s))} onSector={(s) => navigate(sectorHref(s))} />
          </>
        }
      />
      {symbol || name ? <Crumbs sector={name ?? stock.data?.sector?.name} stock={symbol} /> : null}
      {status.data && !status.data.classified ? <LabState label={`the map (${status.data.progress || "sorting stocks into sectors"})`} loading /> : null}
      <div className="ml screen space-y-3">{symbol ? <Stock q={stock} /> : name ? <Sector key={name} name={name} /> : <Horizon range={range} />}</div>
      <LabNote>Prices from NSE and Yahoo.</LabNote>
      <ChartPopup />
    </div>
  );
}
