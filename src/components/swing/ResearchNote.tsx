/** The engine's research note, laid out as in Market Lab: score, plain words, results, value, industry, economy, SWOT. */
import { Fragment, type CSSProperties, type ReactNode } from "react";
import type { Research } from "@/lib/swing/api";
import "./smart-money.css";

const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }));
const signed = (v: number | null | undefined, d = 0, unit = "%") => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : ""}${num(v, d)}${unit}`);
const crore = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `₹${num(v)} cr`);
const times = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "–" : `${num(v, d)}×`);
const tone = (v: number | null | undefined) => (v === null || v === undefined ? undefined : v >= 0 ? "up" : "down");

function effect(e: Research["economy"][number]): string {
  if (e.factor === "inr") return e.effect > 0 ? "helps when the rupee weakens" : e.effect < 0 ? "hurts when the rupee weakens" : "matters both ways";
  if (e.factor === "rates") return e.effect > 0 ? "helps when rates fall" : "matters both ways";
  return e.effect > 0 ? "helps when it rises" : e.effect < 0 ? "hurts when it rises" : "matters both ways";
}

function Ring({ score, grade }: { score: number | null; grade: string | null }) {
  const c = 2 * Math.PI * 34;
  const col = (score ?? 0) >= 75 ? "var(--ml-up)" : (score ?? 0) >= 35 ? "var(--ml-gold)" : "var(--ml-down)";
  return (
    <div className="rp-score">
      <svg viewBox="0 0 84 84" className="rp-ring" role="img" aria-label={`Company score ${score ?? "not known"} out of 100`}>
        <circle cx="42" cy="42" r="34" fill="none" stroke="var(--ml-line)" strokeWidth="8" />
        <circle
          cx="42"
          cy="42"
          r="34"
          fill="none"
          stroke={col}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c}
          transform="rotate(-90 42 42)"
          className="rp-arc"
          style={{ "--to": c * (1 - (score ?? 0) / 100) } as CSSProperties}
        />
        <text x="42" y="44" textAnchor="middle" fontSize="22" fontWeight="600" fill={col}>
          {score ?? "–"}
        </text>
        <text x="42" y="58" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="var(--ml-muted)">
          out of 100
        </text>
      </svg>
      <div className="rp-grade" style={{ color: col }}>
        {grade}
      </div>
      <div className="muted" title="Sales, profit, debt, valuation and industry; the share price counts for only a tenth. Sector rotation's strength score is about the share price only.">
        Company score
      </div>
    </div>
  );
}

/** Income as bars and profit as a line, each on its own scale. */
function Quarters({ rows }: { rows: Research["results"] }) {
  if (!rows.length) return <div className="muted">No quarterly results filed with NSE.</div>;
  const [W, H] = [320, 120];
  const bw = W / rows.length;
  const income = Math.max(...rows.map((r) => r.income ?? 0), 1);
  const profit = Math.max(...rows.map((r) => Math.abs(r.profit ?? 0)), 1);
  const dots = rows.flatMap((r, i) => (r.profit === null ? [] : [{ r, x: i * bw + bw / 2, y: H - 22 - (Math.max(0, r.profit) / profit) * (H - 46), up: r.profit >= 0 }]));
  return (
    <>
      <svg viewBox={`0 0 ${W} ${H}`} className="rp-q" role="img" aria-label={`In ₹ crore: ${rows.map((r) => `${r.label} income ${num(r.income)}, profit ${num(r.profit)}`).join("; ")}`}>
        {rows.map((r, i) => {
          const h = ((r.income ?? 0) / income) * (H - 38);
          return (
            <rect key={r.label} x={i * bw + bw * 0.16} y={H - 18 - h} width={bw * 0.68} height={h} rx="2" fill="var(--ml-bluebg)" className="rp-bar" style={{ animationDelay: `${i * 0.05}s` }}>
              <title>{`${r.label}: income ₹${num(r.income)} cr`}</title>
            </rect>
          );
        })}
        <polyline points={dots.map((d) => `${d.x},${d.y}`).join(" ")} fill="none" stroke="var(--ml-up)" strokeWidth="2" className="rp-line" />
        {dots.map((d) => (
          <circle key={d.r.label} cx={d.x} cy={d.y} r="3.2" fill={d.up ? "var(--ml-up)" : "var(--ml-down)"}>
            <title>{`${d.r.label}: profit ₹${num(d.r.profit)} cr`}</title>
          </circle>
        ))}
        {rows.map((r, i) => (
          <text key={r.label} x={i * bw + bw / 2} y={H - 5} textAnchor="middle" fontSize="9" fill="var(--ml-muted)">
            {r.label}
          </text>
        ))}
      </svg>
      <div className="rp-leg">
        <i style={{ background: "var(--ml-bluebg)" }} />
        Income (bars) <i style={{ background: "var(--ml-up)", height: 3 }} />
        Profit (line) · ₹ crore, from NSE filings
      </div>
    </>
  );
}

const Fact = ({ k, v, hint, c }: { k: string; v: ReactNode; hint?: string; c?: string }) => (
  <div>
    {k}
    <b className={c}>{v}</b>
    {hint ? <span>{hint}</span> : null}
  </div>
);

const SWOT = [
  ["Strengths", "s"],
  ["Weaknesses", "w"],
  ["Opportunities", "o"],
  ["Threats", "t"],
] as const;

export function ResearchNote({ r, onPeer }: { r: Research; onPeer: (symbol: string) => void }) {
  const t = r.ttm;
  const sec = r.sector_strength;
  const place = r.low52 && r.high52 && r.ltp ? Math.max(0, Math.min(100, ((r.ltp - r.low52) / (r.high52 - r.low52)) * 100)) : null;
  const value = r.pe && r.sector_pe ? r.pe / r.sector_pe : null;
  const tags = [r.macro, r.sector, r.industry, r.basic].filter(Boolean);
  return (
    <div className="rp">
      <div className="rp-top">
        <div className="rp-id">
          <div className="h">Research note · {new Date(r.built * 1000).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}</div>
          <h2 className="rp-name">{r.name || r.sym}</h2>
          <div className="rp-tags">
            {tags.map((x, i) => (
              <Fragment key={`${i} ${x}`}>
                {i ? <em aria-hidden="true">›</em> : null}
                <span>{x}</span>
              </Fragment>
            ))}
            {r.index ? <span className="b">{r.index}</span> : null}
          </div>
        </div>
        <Ring score={r.total} grade={r.grade} />
        <div className="rp-sc">
          {Object.entries(r.scores).map(([k, v]) =>
            v === null ? null : (
              <div key={k} className="rp-sr">
                <span>{k}</span>
                <div className="rp-sb">
                  <i style={{ width: `${v * 10}%`, background: `var(--ml-${v >= 7 ? "up" : v >= 5 ? "gold" : "down"})` }} />
                </div>
                <b>{v.toFixed(1)}</b>
              </div>
            ),
          )}
        </div>
      </div>

      <div className="rp-sec">
        <h3 className="h">In simple words</h3>
        {r.summary.map((l) => (
          <p key={l}>{l}</p>
        ))}
        {r.wiki ? (
          <p className="rp-wiki">
            {r.wiki.text}{" "}
            {r.wiki.url ? (
              <a href={r.wiki.url} target="_blank" rel="noopener noreferrer">
                Wikipedia ↗
              </a>
            ) : null}
          </p>
        ) : null}
      </div>

      <div className="rp-grid">
        <div className="rp-card">
          <h3 className="h">Results · last {r.results.length} quarters</h3>
          <Quarters rows={r.results} />
          <div className="rp-kv">
            <Fact k="12-month income" v={crore(t.income)} />
            <Fact k="12-month profit" v={crore(t.profit)} c={tone(t.profit)} />
            <Fact k="Profit on ₹100 sales" v={t.margin === null || t.margin === undefined ? "–" : `₹${num(t.margin, 1)}`} hint={t.norm ? `typical ~₹${t.norm}` : undefined} />
            <Fact k="Income growth" v={signed(t.g_inc)} c={tone(t.g_inc)} hint="vs a year ago" />
            <Fact k="Profit growth" v={signed(t.g_pat)} c={tone(t.g_pat)} hint="vs a year ago" />
            <Fact k="Profitable quarters" v={`${t.profit_q ?? "–"} of ${t.n_q ?? "–"}`} />
          </div>
        </div>

        <div className="rp-card">
          <h3 className="h">Finances and valuation</h3>
          <div className="rp-kv">
            <Fact k="Market value" v={crore(r.mcap_cr)} />
            <Fact k="Price ÷ yearly profit (P/E)" v={times(r.pe)} hint={`sector ~${times(r.sector_pe)}`} />
            {r.financial ? (
              <Fact k="Debt check" v="n/a" hint="banks & lenders borrow by design" />
            ) : (
              <Fact k="Debt ÷ own capital" v={times(r.balance.de, 2)} c={r.balance.de === null ? undefined : r.balance.de < 1 ? "up" : "down"} hint={`last detailed filing ${r.balance.as_of || "–"} · own business`} />
            )}
            <Fact k="Delivery today" v={r.delivery === null ? "–" : `${num(r.delivery, 1)}%`} hint="shares actually taken home" />
          </div>
          {value !== null ? (
            <>
              <div className="rp-gl">
                <span>Cheaper than sector</span>
                <span>Same</span>
                <span>Costlier</span>
              </div>
              <div className="rp-g">
                <i style={{ left: `${Math.max(2, Math.min(98, ((value - 0.4) / 1.6) * 100))}%` }} />
              </div>
            </>
          ) : null}
          {place !== null ? (
            <>
              <div className="h" style={{ marginTop: 10 }}>
                52-week range
              </div>
              <div className="rp-rg">
                <span>₹{num(r.low52, 1)}</span>
                <div>
                  <i style={{ left: `${place}%` }} />
                </div>
                <span>₹{num(r.high52, 1)}</span>
              </div>
            </>
          ) : null}
          <div className="rp-kv" style={{ marginTop: 6 }}>
            <Fact k="1-year return" v={signed(r.tech.ret1y, 1)} c={tone(r.tech.ret1y)} />
            <Fact k="vs Nifty (3 months)" v={signed(r.tech.rs63, 1, "")} c={tone(r.tech.rs63)} />
          </div>
        </div>

        <div className="rp-card">
          <h3 className="h">Industry · {r.basic || r.industry}</h3>
          <p className="rp-p">{r.what}</p>
          <div className="rp-kv">
            <Fact k={`${sec.sector ?? "Sector"} · 3 months`} v={signed(sec.sector_3m, 1)} c={tone(sec.sector_3m)} />
            <Fact k="Nifty · 3 months" v={signed(sec.nifty_3m, 1)} c={tone(sec.nifty_3m)} />
          </div>
          {r.peers.length ? (
            <table className="rp-t">
              <thead>
                <tr>
                  <th>Peers</th>
                  <th>Value ₹ cr</th>
                  <th>P/E</th>
                </tr>
              </thead>
              <tbody>
                {r.peers.map((p) => (
                  <tr key={p.sym}>
                    <td>
                      <button type="button" className="swap" onClick={() => onPeer(p.sym)}>
                        {p.sym}
                      </button>{" "}
                      <span className="muted">{p.name}</span>
                    </td>
                    <td>{num(p.mcap_cr)}</td>
                    <td>{num(p.pe, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </div>

        <div className="rp-card">
          <h3 className="h">Economy · what moves this business</h3>
          {r.economy.map((e) => (
            <div key={e.name} className="rp-ec">
              <div>
                <b>{e.name}</b> <span className="muted">· {effect(e)}</span>
                <div className="muted">{e.why}</div>
              </div>
              <div className="rp-ecr">
                {e.reading ? (
                  <div>
                    {signed(e.reading.chg3m, 1)} <span className="muted">3 mo</span>
                  </div>
                ) : null}
                {e.push === 1 ? (
                  <b className="up">▲ helping now</b>
                ) : e.push === -1 ? (
                  <b className="down">▼ hurting now</b>
                ) : e.push === 0 ? (
                  <b style={{ color: "var(--ml-gold)" }}>⚠ big swing</b>
                ) : (
                  <span className="muted">steady</span>
                )}
              </div>
            </div>
          ))}
          {r.economy.length ? null : <div className="muted">No specific drivers.</div>}
        </div>
      </div>

      <div className="rp-swot">
        {SWOT.map(([k, c]) => (
          <div key={k} className={`rp-sw ${c}`}>
            <h3 className="h">{k}</h3>
            <ul>
              {(r.swot[k] ?? []).map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="rp-foot">
        Rules-based note built from {r.sources.join(" · ")}. The score weighs{" "}
        {Object.entries(r.weights)
          .map(([k, v]) => `${k.toLowerCase()} ${v}`)
          .join(", ")}
        . Debt figures come from NSE's older detailed filing (date shown). Not investment advice.
      </div>
    </div>
  );
}
