/** One sector inside the map's frame, as in Market Lab: its stocks as a web around the index, and its numbers in the side panel. */
import { useMemo, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { num, pct } from "@/components/stockScan/format";
import { formatDateIST } from "@/lib/options";
import type { NewsItem, SectorData, StockRow, Tick } from "@/lib/swing/api";
import { sectorHref, sectorWeb, stockHref } from "@/lib/swing/calc";
import { TextLink } from "./parts";
import { ink, useWidth } from "./useCanvas";

const H = 690;
/** Below this the web scrolls sideways inside its frame. */
const MIN_W = 760;
/** From here the headlines fit beside the web, as in Market Lab; below, they go under it. */
const NEWS_W = 1060;
const fill = (v: number | null) => `color-mix(in srgb,${ink(v)} ${Math.round(22 + 38 * Math.min(1, Math.max(0.4, Math.abs(v ?? 0)) / 3))}%,var(--ml-card))`;

export const Move = ({ v }: { v: number | null | undefined }) => <b className={!v ? undefined : v > 0 ? "up" : "down"}>{pct(v)}</b>;

export function Cell({ label, children, foot }: { label: ReactNode; children: ReactNode; foot?: ReactNode }) {
  return (
    <div>
      {label}
      {children}
      {foot}
    </div>
  );
}

export function Headlines({ title, note, items, subject }: { title: string; note?: string; items: readonly NewsItem[]; subject?: string }) {
  return (
    <section className="fcard">
      <h3>
        {title} {note ? <small>{note}</small> : null}
      </h3>
      {items.map((h) => (
        <div key={h.link} className="fn">
          <p>
            <span>
              {h.tag[0] + h.tag.slice(1).toLowerCase()} · {formatDateIST(new Date(h.time))}
            </span>
          </p>
          <a href={h.link} target="_blank" rel="noopener noreferrer">
            {h.title}
          </a>
          <p>
            <span className="truncate">{h.source}</span>
            {subject && h.since !== null && h.since !== undefined ? (
              <span className="shrink-0">
                {subject} since <Move v={h.since} />
              </span>
            ) : null}
          </p>
        </div>
      ))}
      {items.length ? null : <p className="muted">No headlines in 60 days.</p>}
    </section>
  );
}

const tip = (s: StockRow) =>
  [`${s.sym} · ${s.basic ?? s.group}`, `Price ₹${num(s.ltp)}`, `Today ${pct(s.pct)}`, `Week ${pct(s.w1)}`, `Month ${pct(s.m1)}`, `Shares traded ${s.vol_ratio === null ? "–" : `${num(s.vol_ratio)}× normal`}`, `50-day average: ${s.above50 === null ? "–" : s.above50 ? "above" : "below"}`].join("\n");

export function SectorWeb({ d, now, live }: { d: SectorData; now: number | null; live: (s: StockRow) => StockRow }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const navigate = useNavigate();
  const w = Math.max(MIN_W, width);
  const beside = w >= NEWS_W && d.news.length > 0;
  // Placed by the sector's own answer, not by every tick: the dots hold still while the prices move.
  const web = useMemo(() => sectorWeb(d.groups, w, H, beside ? 270 : 0), [d.groups, w, beside]);
  const news = (
    <>
      <Headlines title="News and results" items={d.news.filter((h) => h.tag !== "POLICY").slice(0, 3)} subject={d.name} />
      {d.news.some((h) => h.tag === "POLICY") ? <Headlines title="Government and policy" items={d.news.filter((h) => h.tag === "POLICY").slice(0, 2)} subject={d.name} /> : null}
    </>
  );
  return (
    <>
      <div ref={box} className="overflow-x-auto" role="region" aria-label={`Stocks inside ${d.name}`} tabIndex={0}>
        <div key={d.name} className="view fin" style={{ width: w }}>
          <div className="vt">
            <h2>
              Inside {d.name} · {d.n} stocks in {d.groups.length} groups
            </h2>
            <p>
              Centre: {d.index} <Move v={now} /> · middle stock <Move v={d.middle} /> · click a stock
            </p>
          </div>
          <svg width={w} height={H} role="group" aria-label={`${d.name} and its stocks`}>
            {[0.55, 0.9, 1.25].map((k) => (
              <circle key={k} cx={web.cx} cy={web.cy} r={web.ring * k} fill="none" stroke="var(--ml-line)" />
            ))}
            {web.groups.map(({ g, x, y, nodes }) => {
              const busy = 4 - g.stocks.reduce((a, s) => a + (s.vol_ratio ?? 1), 0) / g.stocks.length;
              return (
                <g key={g.name}>
                  <line x1={web.cx} y1={web.cy} x2={x} y2={y} stroke={ink(g.mid)} strokeWidth={3 + Math.min(5, g.n / 8)} strokeOpacity={0.75} />
                  <line x1={web.cx} y1={web.cy} x2={x} y2={y} stroke="var(--ml-card)" strokeWidth={2.4} className="flow" style={{ animationDuration: `${Math.max(0.6, busy)}s` }} />
                  {nodes.map((n) => {
                    const s = live(n.s);
                    const often = s.vol_ratio ?? 0;
                    return (
                      <g key={s.sym} stroke={ink(s.pct)}>
                        <line x1={x} y1={y} x2={n.x} y2={n.y} strokeOpacity={0.35} />
                        {often > 1.2 ? <line x1={x} y1={y} x2={n.x} y2={n.y} strokeWidth={2} className="flow" style={{ animationDuration: `${Math.max(0.5, 3 - often)}s` }} /> : null}
                      </g>
                    );
                  })}
                </g>
              );
            })}
            {web.groups.map(({ g, x, y, nodes }) => {
              const color = ink(g.mid);
              const ring = 2 * Math.PI * 21;
              return (
                <g key={g.name}>
                  <g textAnchor="middle">
                    <title>{`${g.name}\n${g.n} stocks, middle stock ${pct(g.mid)}\n${g.above50} of ${g.n} above their 50-day average`}</title>
                    <circle cx={x} cy={y} r={17} fill="var(--ml-card)" stroke={color} strokeWidth={2} />
                    <circle cx={x} cy={y} r={21} fill="none" stroke={color} strokeWidth={3} strokeDasharray={`${ring * (g.n ? g.above50 / g.n : 0)} ${ring}`} transform={`rotate(-90 ${x} ${y})`} opacity={0.8} />
                    <text x={x} y={y + 4} fontSize={11} fontWeight={600} fill={color}>
                      {pct(g.mid, 1).replace("%", "")}
                    </text>
                    <text className="halo" x={x} y={y + 35} fontSize={11.5} fontWeight={600} fill="var(--ml-ink)">
                      {g.name}
                    </text>
                    <text className="halo" x={x} y={y + 48} fontSize={10} fill="var(--ml-muted)">
                      {g.n} stocks{g.n > nodes.length ? `, ${nodes.length} drawn` : ""} · {g.above50} above 50-day
                    </text>
                  </g>
                  {nodes.map((n) => {
                    const s = live(n.s);
                    const color = ink(s.pct);
                    return (
                      <a
                        key={s.sym}
                        href={stockHref(s.sym)}
                        className="node"
                        aria-label={`${s.sym} ${pct(s.pct)}`}
                        style={{ transform: `translate(${n.x}px,${n.y}px)` }}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                          e.preventDefault();
                          navigate(stockHref(s.sym));
                        }}
                      >
                        <title>{tip(s)}</title>
                        <circle r={n.r} fill={fill(s.pct)} stroke={color} strokeWidth={1.2} strokeDasharray={s.above50 ? undefined : "3 2"} />
                        <g textAnchor={n.side > 0 ? "start" : "end"} fontWeight={600} className="halo">
                          <text x={n.side * (n.r + 4)} y={-1} fontSize={10.5} fill="var(--ml-ink)">
                            {s.sym}
                          </text>
                          <text x={n.side * (n.r + 4)} y={10} fontSize={10} fill={color}>
                            {pct(s.pct)}
                          </text>
                        </g>
                      </a>
                    );
                  })}
                </g>
              );
            })}
            <g textAnchor="middle" fontWeight={600} fill="var(--ml-on)">
              <circle cx={web.cx} cy={web.cy} r={48} fill={ink(now)} stroke="var(--ml-card)" strokeWidth={4} />
              <circle cx={web.cx} cy={web.cy} r={54} fill="none" stroke={ink(now)} strokeOpacity={0.3} strokeDasharray="3 4" />
              <text x={web.cx} y={web.cy - 6} fontSize={d.name.length > 10 ? 13 : 18}>
                {d.name}
              </text>
              <text x={web.cx} y={web.cy + 12} fontSize={13}>
                {pct(now)}
              </text>
              <text x={web.cx} y={web.cy + 26} fontSize={9}>
                Index today
              </text>
            </g>
          </svg>
          {beside ? <div className="webnews space-y-2">{news}</div> : null}
          <p className="legend">Bigger dot: bigger move today · Solid ring: above its 50-day average, dashed: below · Moving dots: more shares traded than normal</p>
        </div>
      </div>
      {!beside && d.news.length ? <div className="grid gap-2 border-b border-[var(--ml-line)] p-3 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">{news}</div> : null}
    </>
  );
}

const Bar = ({ label, v, of, note }: { label: string; v: number; of: number; note?: string }) => (
  <>
    <p className="kv">
      {label}
      <b>
        {v} of {of}
      </b>
    </p>
    <div className="prog" role="img" aria-label={`${label}: ${v} of ${of}`}>
      <i style={{ width: `${of ? (v / of) * 100 : 0}%` }} />
    </div>
    {note ? <p className="muted -mt-1.5 text-micro">{note}</p> : null}
  </>
);

const Week = ({ title, rows }: { title: string; rows: readonly StockRow[] }) => (
  <>
    <h3>{title}</h3>
    {rows.map((m) => (
      <p key={m.sym} className="kv">
        <TextLink to={stockHref(m.sym)}>{m.sym}</TextLink>
        <Move v={m.w1} />
      </p>
    ))}
  </>
);

export function SectorSide({ d, now, tick }: { d: SectorData; now: number | null; tick?: Tick }) {
  const up = d.rank && d.rank_open ? d.rank_open - d.rank : 0;
  const hist = d.rank_hist;
  const at = (i: number) => (i / Math.max(1, hist.length - 1)) * 100;
  const line = hist.map((p, i) => `${at(i)},${4 + ((p.rank - 1) / 19) * 46}`).join(" ");
  return (
    <aside className="side" aria-label={`${d.name} in numbers`}>
      <div className="scard">
        <h3>
          {d.name}
          <span className="badge">
            #{d.rank ?? "–"} of 20{up ? ` · ${up > 0 ? "▲" : "▼"}${Math.abs(up)} since the open` : ""}
          </span>
        </h3>
        <p>
          <span className="muted">{d.index}</span> <b>{num(tick?.sectors[d.name]?.last ?? d.ix.last)}</b> <Move v={now} />
        </p>
        <div className="cells three">
          {(
            [
              ["Week", d.ix.w1, d.nifty.w1],
              ["1 month", d.ix.m1, d.nifty.m1],
              ["3 months", d.ix.m3, d.nifty.m3],
            ] as const
          ).map(([k, a, b]) => (
            <Cell key={k} label={k} foot={`NIFTY ${pct(b)}`}>
              <Move v={a} />
            </Cell>
          ))}
        </div>
      </div>
      <h3>
        Index against its stocks <small>today</small>
      </h3>
      <div className="cells">
        <Cell label={d.index}>
          <Move v={now} />
        </Cell>
        <Cell label={`Middle of ${d.n} stocks`}>
          <Move v={d.middle} />
        </Cell>
      </div>
      {d.others.length ? (
        <>
          <h3>
            Also in the index <small>under other sectors here</small>
          </h3>
          {d.others.map((o) => (
            <p key={o.sym} className="kv">
              <span>
                <TextLink to={stockHref(o.sym)}>{o.sym}</TextLink>{" "}
                <TextLink to={sectorHref(o.sector)} className="muted font-normal">
                  {o.sector}
                </TextLink>
              </span>
              <span>
                ₹{num(o.ltp)} <Move v={o.pct} />
              </span>
            </p>
          ))}
        </>
      ) : null}
      <h3>
        Rank among 20 sectors <small>by 1-month move, 10 weeks</small>
      </h3>
      {hist.length > 1 ? (
        <>
          <svg viewBox="0 0 100 54" preserveAspectRatio="none" className="h-14 w-full rounded-md" style={{ background: "var(--ml-soft)" }} aria-hidden="true">
            <polygon points={`0,54 ${line} 100,54`} fill="var(--ml-bluebg)" />
            <polyline points={line} fill="none" stroke="var(--ml-blue)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
          </svg>
          <p className="muted">
            From <b>#{hist[0].rank}</b> on {formatDateIST(hist[0].date)} to <b>#{hist[hist.length - 1].rank}</b> on {formatDateIST(hist[hist.length - 1].date)}
          </p>
        </>
      ) : (
        <p className="muted">Appears once the price history has loaded.</p>
      )}
      <h3>
        Inside the sector <small>{d.inside.n} stocks</small>
      </h3>
      <Bar label="Above their 50-day average" v={d.inside.above50} of={d.inside.n} note={`A week ago: ${d.inside.above50_wk} of ${d.inside.n}`} />
      <Bar label="Rose this week" v={d.inside.rose_week} of={d.inside.n} />
      <Bar label="Within 5% of a 52-week high" v={d.inside.near_high} of={d.inside.n} />
      <Bar label="Trading 1.5× their normal volume" v={d.inside.busy} of={d.inside.n} />
      {d.ix.pe && d.nifty.pe ? (
        <>
          <h3>
            Valuation <small>price ÷ earnings</small>
          </h3>
          <p className="kv">
            {d.index} <b>{d.ix.pe}</b>
          </p>
          <p className="kv">
            NIFTY 50 <b>{d.nifty.pe}</b>
          </p>
          <p className="muted">
            Priced {num(Math.abs(d.ix.pe / d.nifty.pe - 1) * 100, 0)}% {d.ix.pe > d.nifty.pe ? "above" : "below"} the market
          </p>
        </>
      ) : null}
      <Week title="Moved most this week" rows={d.movers} />
      <Week title="Slowed lately" rows={d.laggards} />
    </aside>
  );
}
