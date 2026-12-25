/** One stock inside the map's frame, as in Market Lab: its cards wired to it, its peers under it, its numbers in the side panel. */
import { useEffect, useState } from "react";
import { ChartCandlestick, Star, X } from "lucide-react";
import { Link } from "react-router-dom";
import { MAX_SYMBOLS, activeList, loadWatchlists, saveWatchlists, updateActive } from "@/components/dashboard/watchlistModel";
import { num, pct } from "@/components/stockScan/format";
import { formatCrore } from "@/lib/options";
import type { StockData } from "@/lib/swing/api";
import { sectorHref, stockHref } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";
import { TextLink } from "./parts";
import { Cell, Headlines, Move } from "./SectorInside";
import { useOpenChart } from "./useOpenChart";
import { ink, useWidth } from "./useCanvas";

const H = 690;
const PAD = 56;
export type PriceOf = (s: { sym: string; ltp: number | null; pct: number | null }) => { ltp: number | null; pct: number | null };

const belowHigh = (d: StockData, ltp: number | null) => (d.row.high52 && ltp ? Math.max(0, (1 - ltp / d.row.high52) * 100) : null);

const Bar = ({ v, label }: { v: number; label: string }) => (
  <div className="prog blue" role="img" aria-label={label}>
    <i style={{ width: `${Math.max(0, Math.min(100, v))}%` }} />
  </div>
);

function Compare({ d }: { d: StockData }) {
  if (!d.lines) return <p className="muted">The price history is still loading.</p>;
  const series = [
    { name: "NIFTY 50", v: d.lines.nifty, m: d.lines.m3.nifty, color: "var(--ml-muted)" },
    { name: d.sector?.name ?? "Sector", v: d.lines.sector, m: d.lines.m3.sector, color: "var(--ml-gold)" },
    { name: d.sym, v: d.lines.stock, m: d.lines.m3.stock, color: "var(--ml-blue)" },
  ].filter((s) => s.v?.length);
  const all = series.flatMap((s) => (s.v ?? []).filter((v): v is number => v !== null));
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  return (
    <>
      <svg viewBox="0 0 100 60" preserveAspectRatio="none" className="h-16 w-full" aria-hidden="true">
        {series.map((s) => (
          <polyline
            key={s.name}
            points={(s.v ?? []).flatMap((v, i, a) => (v === null ? [] : [`${(i / (a.length - 1)) * 100},${57 - ((v - lo) / (hi - lo || 1)) * 54}`])).join(" ")}
            fill="none"
            stroke={s.color}
            strokeWidth={s.name === d.sym ? 2 : 1.4}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {[...series].reverse().map((s) => (
        <p key={s.name} className="flex justify-between" style={{ color: s.color }}>
          {s.name} <b>{pct(s.m)}</b>
        </p>
      ))}
    </>
  );
}

export function StockView({ d, priceOf }: { d: StockData; priceOf: PriceOf }) {
  const [box, w] = useWidth<HTMLDivElement>();
  const r = d.row;
  const now = priceOf(r);
  const below = belowHigh(d, now.ltp);
  const volume = d.volume.ratio;
  const peers = d.peers.filter((p) => p.sym !== d.sym);
  const cx = 14 + 236 + (w - 28 - 236 - 246) / 2;
  const cy = 210;
  const row = (H - PAD - 12) / 3;
  const color = ink(now.pct);
  const ring = 2 * Math.PI * 66;
  return (
    <div ref={box} key={d.sym} className="view stock fin">
      <div className="vt">
        <h2>{d.cls.name ?? r.name} up close</h2>
        <p>
          {d.cls.basic ?? r.group}
          {d.sector ? ` · ${d.sector.name}` : null}
        </p>
      </div>
      <Link className="close" to={d.sector ? sectorHref(d.sector.name) : "/sector-map"} aria-label={`Close, back to ${d.sector?.name ?? "all sectors"}`}>
        <X className="h-4 w-4" aria-hidden="true" />
      </Link>
      <div className="up3">
        {w > 700 ? (
          <svg className="wires absolute inset-0" width={w} height={H} aria-hidden="true">
            {[90, 140, 200].map((k) => (
              <circle key={k} cx={cx} cy={cy} r={k} fill="none" stroke="var(--ml-line)" />
            ))}
            {[0, 1, 2].flatMap((i) =>
              [14 + 236, w - 14 - 246].map((x) => {
                const y = PAD + row * (i + 0.5);
                const path = `M${cx} ${cy} C ${(cx + x) / 2} ${cy}, ${(cx + x) / 2} ${y}, ${x} ${y}`;
                return (
                  <g key={`${i}-${x}`} fill="none">
                    <path d={path} stroke="var(--ml-line)" />
                    <path d={path} stroke="var(--ml-blue)" strokeWidth={2} className="flow" opacity={0.7} />
                  </g>
                );
              }),
            )}
          </svg>
        ) : null}
        <div className="colm">
          <Headlines title="News and policy" note={`naming ${d.sym}`} items={d.news.slice(0, 2)} />
          <section className="fcard">
            <h3>
              Last 3 months <small>all start at 100</small>
            </h3>
            <Compare d={d} />
          </section>
          <section className="fcard">
            <h3>Where the price sits</h3>
            <p className="kv">
              52-week high <b>{below === null ? "–" : `${num(below, 1)}% below`}</b>
            </p>
            {below === null ? null : <Bar v={100 - below} label={`Price is ${num(100 - below, 1)}% of its 52-week high`} />}
            <p className="kv">
              50-day average <b className={r.above50 === null ? undefined : r.above50 ? "up" : "down"}>{r.above50 === null ? "–" : r.above50 ? "Price above it" : "Price below it"}</b>
            </p>
            <p className="kv">
              Today <Move v={now.pct} />
            </p>
          </section>
        </div>
        <div className="mid relative">
          <svg width="100%" height={274} className="mx-auto" role="img" aria-label={`${d.sym} ₹${num(now.ltp)}, ${pct(now.pct)} today`}>
            <svg x="50%" y={cy - PAD} overflow="visible">
              <g textAnchor="middle" fontWeight={600} fill="var(--ml-on)">
                <circle r={58} fill={color} stroke="var(--ml-card)" strokeWidth={5} />
                {below === null ? null : <circle r={66} fill="none" stroke="var(--ml-blue)" strokeWidth={3} strokeDasharray={`${ring * Math.max(0.02, 1 - below / 100)} ${ring}`} transform="rotate(-90)" />}
                <text y={-10} fontSize={d.sym.length > 9 ? 12 : 17}>
                  {d.sym}
                </text>
                <text y={9} fontSize={13}>
                  ₹{num(now.ltp)}
                </text>
                <text y={26} fontSize={11.5}>
                  {pct(now.pct)} today
                </text>
                {below === null ? null : (
                  <text className="halo" y={88} fontSize={11} fill="var(--ml-blue)">
                    Ring: {num(below, 1)}% below its 52-week high
                  </text>
                )}
                <text className="halo" y={112} fontSize={11.5} fill="var(--ml-ink)">
                  Peers: {r.group}
                </text>
              </g>
            </svg>
          </svg>
          <nav className="peers" aria-label={`Peers of ${d.sym}`}>
            {peers.slice(0, 11).map((p) => {
              const t = priceOf(p);
              return (
                <Link key={p.sym} className="peer" to={stockHref(p.sym)}>
                  {p.sym}
                  <span className={!t.pct ? undefined : t.pct > 0 ? "up" : "down"}>{pct(t.pct)}</span>
                </Link>
              );
            })}
            {peers.length > 11 ? <span className="peer muted">+{peers.length - 11} in the panel</span> : null}
          </nav>
        </div>
        <div className="colm">
          <section className="fcard">
            <h3>
              Against its sector <small>{d.sector?.index}</small>
            </h3>
            {d.against.length ? (
              <table>
                <thead>
                  <tr>
                    <th>Move</th>
                    <th>Stock</th>
                    <th>Sector</th>
                    <th>Gap</th>
                  </tr>
                </thead>
                <tbody>
                  {d.against.map((a) => (
                    <tr key={a.label}>
                      <th>{a.label}</th>
                      {(["stock", "sector", "gap"] as const).map((k) => (
                        <td key={k}>
                          <Move v={a[k]} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="muted">Not in one of the 20 sectors.</p>
            )}
            {d.rank?.pos ? (
              <p className="muted">
                #{d.rank.pos} of {d.rank.of} {d.sector?.name} stocks this week
              </p>
            ) : null}
          </section>
          <section className="fcard">
            <h3>
              Delivery <small>shares taken home</small>
            </h3>
            <p className="big">{d.delivery === null ? "–" : `${num(d.delivery, 1)}%`}</p>
            {d.delivery === null ? null : <Bar v={d.delivery} label={`${num(d.delivery, 1)}% delivered`} />}
          </section>
          <section className="fcard">
            <h3>
              Shares traded <small>against the 60-day normal</small>
            </h3>
            <p className="big">{volume === null ? "–" : `${num(volume)}×`}</p>
            {volume === null ? null : <Bar v={(volume / 3) * 100} label={`${num(volume)} times normal, on a scale to 3`} />}
          </section>
        </div>
      </div>
    </div>
  );
}

function WatchButton({ symbol }: { symbol: string }) {
  const [state, setState] = useState(loadWatchlists);
  useEffect(() => setState(loadWatchlists()), [symbol]);
  const [failed, setFailed] = useState(false);
  const list = activeList(state);
  const on = list.symbols.includes(symbol);
  const label = failed ? "Not saved: this browser refused" : on ? `Remove from “${list.name}”` : `Add to “${list.name}”`;
  return (
    <button
      type="button"
      className="go"
      aria-pressed={on}
      aria-label={label}
      title={label}
      disabled={!on && list.symbols.length >= MAX_SYMBOLS}
      onClick={() => {
        // Read again: another tab may have changed the lists.
        const next = updateActive(loadWatchlists(), (s) => (on ? s.filter((x) => x !== symbol) : [...s, symbol]));
        const saved = saveWatchlists(next);
        setFailed(!saved);
        if (saved) setState(next);
      }}
    >
      <Star aria-hidden="true" className={cn("h-4 w-4", on && "fill-current")} />
    </button>
  );
}

export function StockSide({ d, priceOf }: { d: StockData; priceOf: PriceOf }) {
  const openChart = useOpenChart();
  const r = d.row;
  const now = priceOf(r);
  const below = belowHigh(d, now.ltp);
  const peers = d.peers.filter((p) => p.sym !== d.sym);
  return (
    <aside className="side" aria-label={`${d.sym} in numbers`}>
      <div className="scard">
        <h3>{d.sym}</h3>
        <p className="muted">
          {d.cls.basic ?? r.group}
          {d.sector ? (
            <>
              {" · "}
              <TextLink to={sectorHref(d.sector.name)}>{d.sector.name}</TextLink>
            </>
          ) : null}
        </p>
        <p className="mt-1.5 text-headline">
          ₹{num(now.ltp)} <Move v={now.pct} />
        </p>
        <div className="cells">
          <Cell label="This week">
            <Move v={r.w1} />
          </Cell>
          <Cell label="1 month">
            <Move v={r.m1} />
          </Cell>
          <Cell label="3 months">
            <Move v={r.m3} />
          </Cell>
          <Cell label="Below 52-week high">
            <b>{below === null ? "–" : `${num(below, 1)}%`}</b>
          </Cell>
          <Cell label="50-day average">
            <b>{r.above50 === null ? "–" : r.above50 ? "Above" : "Below"}</b>
          </Cell>
          <Cell label="Delivery">
            <b>{d.delivery === null ? "–" : `${num(d.delivery, 1)}%`}</b>
          </Cell>
          <Cell label="Shares traded" foot="60-day normal">
            <b>{d.volume.ratio === null ? "–" : `${num(d.volume.ratio)}×`}</b>
          </Cell>
          <Cell label="In the sector" foot="this week">
            <b>{d.rank?.pos ? `#${d.rank.pos} of ${d.rank.of}` : "–"}</b>
          </Cell>
          <Cell label="P/E">
            <b>{d.cls.pe ?? "–"}</b>
          </Cell>
          <Cell label="Market value">
            <b>{d.cls.mcap ? formatCrore(d.cls.mcap / 1e7, { decimals: 0 }) : "–"}</b>
          </Cell>
        </div>
        <div className="mt-2 flex gap-2">
          <button type="button" className="go main" onClick={() => openChart(d.sym)}>
            <ChartCandlestick className="h-4 w-4" aria-hidden="true" /> Open chart
          </button>
          <WatchButton symbol={d.sym} />
        </div>
      </div>
      <h3>
        Peers · {peers.length} <small>{r.group}, best first</small>
      </h3>
      {peers.map((p) => {
        const t = priceOf(p);
        return (
          <p key={p.sym} className="kv">
            <TextLink to={stockHref(p.sym)}>{p.sym}</TextLink>
            <span>
              ₹{num(t.ltp)} <Move v={t.pct} />
            </span>
          </p>
        );
      })}
      {peers.length ? null : <p className="muted">No peers in this group.</p>}
    </aside>
  );
}
