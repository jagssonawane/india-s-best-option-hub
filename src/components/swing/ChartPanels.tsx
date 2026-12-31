/** Beside the chart: what the engine reads in it, and the strategy's trades in this stock. */
import { Fragment } from "react";
import type { LabChart, SetupState, Trade, TradesAnswer, Zone } from "@/lib/swing/api";
import { INTRADAY_EXITS } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";
import { namedLevels, zoneName } from "./chartLevels";

const signed = (v: number, unit = "") => `${v > 0 ? "+" : ""}${v}${unit}`;
const tone = (v: number) => (v >= 0 ? "up" : "down");

function Zones({ list, group }: { list: readonly Zone[]; group: "OB" | "FVG" | "SD" }) {
  if (!list.length) return <div className="muted">none open</div>;
  return list.map((z) => (
    <div key={`${z.time}-${z.lo}`}>
      <span className={z.dir > 0 ? "up" : "down"}>{zoneName(z, group, "full")}</span> {z.lo}–{z.hi}{" "}
      <span className="muted">
        · {z.tested ? "tested" : "price hasn't come back yet"} · {z.dist_pct === 0 ? "at price" : `${Math.abs(z.dist_pct)}% ${z.dist_pct < 0 ? "below" : "above"}`}
      </span>
    </div>
  ));
}

export function Levels({ read, signs, daily }: { read: LabChart["read"]; signs?: LabChart["signs"]; daily?: boolean }) {
  if (!read) return <div className="lv muted">Not enough candles to read the structure.</div>;
  const st = read.structure.last;
  const lq = read.liquidity;
  const n = read.structure.breaks_today;
  return (
    <div className="lv">
      {signs ? (
        <>
          <h3>Support and resistance</h3>
          {namedLevels(signs.levels).map((l) => (
            <div key={l.label}>
              <b className={l.side > 0 ? "up" : "down"}>{l.label}</b> {l.lo === l.hi ? l.lo : `${l.lo}–${l.hi}`}{" "}
              <span className="muted">
                · {l.name ? `${l.name}, ` : ""}
                {l.touches} turn{l.touches === 1 ? "" : "s"} · {l.dist_pct === 0 ? "at price" : `${Math.abs(l.dist_pct)}% ${l.dist_pct < 0 ? "below" : "above"}`}
              </span>
            </div>
          ))}
          {signs.levels.length ? null : <div className="muted">none found in a year of daily candles</div>}
        </>
      ) : null}
      <h3>Structure</h3>
      {st ? (
        <>
          <div className={st.dir === "bull" ? "up" : "down"}>
            <b>
              {st.type} {st.dir === "bull" ? "up" : "down"} · {st.time}
            </b>
          </div>
          <div className="muted">
            Closed {st.dir === "bull" ? "above" : "below"} the {st.level} swing {st.dir === "bull" ? "high" : "low"} · {n} break{n === 1 ? "" : "s"} today
          </div>
        </>
      ) : (
        <div className="muted">no break yet</div>
      )}
      <h3>Order blocks</h3>
      <Zones list={read.order_blocks} group="OB" />
      <h3>Fair value gaps</h3>
      <Zones list={read.fvgs} group="FVG" />
      {read.supply_demand?.length ? (
        <>
          <h3>Supply and demand</h3>
          <Zones list={read.supply_demand} group="SD" />
        </>
      ) : null}
      {read.range ? (
        <>
          <h3>Running move</h3>
          <div>
            {read.range.lo}–{read.range.hi}{" "}
            <span className="muted">
              · price at {read.range.pct}%, {read.range.pct > 50 ? "premium (upper half)" : "discount (lower half)"}
            </span>
          </div>
        </>
      ) : null}
      <h3>Liquidity</h3>
      {lq?.pdh !== null && lq?.pdh !== undefined ? (
        <div>
          PDH {lq.pdh} · PDL {lq.pdl}
        </div>
      ) : null}
      <div className="muted">{lq?.swept?.length ? `Swept today: ${lq.swept.join(", ")}` : "Not swept today"}</div>
      {lq?.beyond?.length ? <div className="muted">Price is beyond: {lq.beyond.join(", ")}</div> : null}
      {lq?.or_hi !== null && lq?.or_hi !== undefined ? (
        <div>
          Opening range {lq.or_lo}–{lq.or_hi}
        </div>
      ) : null}
      {daily ? null : <h3>Order flow</h3>}
      {daily ? null : read.buyers_pct === null || read.buyers_pct === undefined ? (
        <div className="muted">no volume for an index</div>
      ) : (
        <div>
          Buyers {read.buyers_pct}% <span className="muted">(volume on up candles today)</span>
        </div>
      )}
      {read.vwap ? (
        <div>
          VWAP {read.vwap} · price {read.price > read.vwap ? "above" : "below"}
        </div>
      ) : null}
    </div>
  );
}

function RiskReward({ entry, stop, target }: { entry: number; stop: number; target: number }) {
  const risk = Math.abs(entry - stop);
  const gain = Math.abs(target - entry);
  if (!risk || !gain) return null;
  return (
    <>
      <div className="rr" aria-hidden="true">
        <i style={{ width: `${(risk / (risk + gain)) * 100}%`, background: "var(--ml-down)" }} />
        <i style={{ width: `${(gain / (risk + gain)) * 100}%`, background: "var(--ml-up)" }} />
      </div>
      <div className="rrl">
        <span className="down">
          Risk ₹{risk.toFixed(2)} ({((risk / entry) * 100).toFixed(1)}%)
        </span>
        <b>1 : {(gain / risk).toFixed(1)}</b>
        <span className="up">
          Reward ₹{gain.toFixed(2)} ({((gain / entry) * 100).toFixed(1)}%)
        </span>
      </div>
    </>
  );
}

const Check = ({ ok, children }: { ok: boolean; children: string }) => (
  <span className={ok ? "up" : "down"}>
    {ok ? "✓" : "✗"} {children}
  </span>
);

function Setup({ st }: { st: SetupState }) {
  const { stop, target } = st;
  const entry = st.state === "FORMING" ? st.trigger : st.p_in;
  const market = <div className={st.mkt_up ? "up" : "down"}>{st.mkt_up ? "Market filter ON" : "Market filter OFF (Nifty under its 200-day average): wait"}</div>;
  if (st.state === "NONE" || entry === undefined || stop === undefined || target === undefined)
    return (
      <div className="st none">
        <b>No setup right now</b>
        <div className="chk">
          <Check ok={st.trend}>Uptrend (200/50/20)</Check>
          <Check ok={st.near_high}>{`Near 52-week high (${st.from_high ?? "–"}%)`}</Check>
          <Check ok={st.tight}>Tight 10-day base</Check>
        </div>
        {market}
      </div>
    );
  return (
    <div className={cn("st", st.state === "FORMING" ? "forming" : st.state === "SIGNAL" ? "sig" : "open")}>
      <b>{st.state === "FORMING" ? "Setup ready · waiting for the trigger" : st.state === "SIGNAL" ? "Triggered at the last close · buy at the next open" : "Open trade"}</b>
      {st.state === "FORMING" ? (
        <div>
          Buy above <b>₹{entry}</b> ({st.dist_pct}% away) on volume ≥ 1.3× average
        </div>
      ) : null}
      <div>
        {st.state === "FORMING" ? "" : `Entry ₹${entry} · `}Stop ₹{stop} · Target ₹{target}
      </div>
      <RiskReward entry={entry} stop={stop} target={target} />
      {st.state === "OPEN" ? null : market}
    </div>
  );
}

const when = (t: number, daily?: boolean) =>
  new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", ...(daily ? { year: "2-digit" } : { hour: "2-digit", minute: "2-digit" }) });

export function Trades({ answer, from, onHover, onPick }: { answer: TradesAnswer; from: number; onHover: (t: Trade | null) => void; onPick: (t: Trade) => void }) {
  const s = answer.summary;
  const held = answer.days_held ?? [];
  const fast = answer.tf === "15m";
  const facts: [string, string, string?][] = s
    ? [
        ["Trades", String(s.n)],
        ["Win rate", s.win === null ? "–" : `${s.win}%`],
        ["Net", signed(s.totR, "R"), tone(s.totR)],
        ...(answer.swing
          ? ([
              ["Sum of trades", signed(s.pct ?? 0, "%"), tone(s.pct ?? 0)],
              ["Avg / trade", s.avgR === null ? "–" : signed(s.avgR, "R"), tone(s.avgR ?? 0)],
              ["Avg hold", held.length ? `${Math.round(held.reduce((a, b) => a + b, 0) / held.length)}d` : "–"],
            ] as [string, string, string?][])
          : []),
      ]
    : [];
  return (
    <>
      <div className="tt">
        <span>{fast ? "15-minute candles" : answer.swing ? "Swing system" : "Nifty intraday"}</span>
        <span>{answer.cost_pct ? `after ${answer.cost_pct}% costs` : ""}</span>
      </div>
      {answer.note ? (
        <div className="muted">{answer.note}</div>
      ) : (
        <>
          <div className="tn">
            {answer.candidate ? "★ " : ""}
            {answer.strat} <span className="muted">· {answer.swing ? `exit ${answer.exit_name}` : (INTRADAY_EXITS[answer.exit ?? ""] ?? answer.exit)}</span>
          </div>
          {answer.state ? <Setup st={answer.state} /> : null}
          <div className="ts">
            {facts.map(([k, v, c]) => (
              <div key={k}>
                {k}
                <b className={c}>{v}</b>
              </div>
            ))}
          </div>
          <div className="tl" role="group" aria-label="Trades, newest first" onMouseLeave={() => onHover(null)}>
            {[...answer.trades].reverse().map((t) => (
              <button
                key={`${t.t_in}-${t.status}`}
                type="button"
                className={cn("tr", t.status !== "CLOSED" && "live")}
                disabled={t.t_in < from}
                title={t.t_in < from ? "Older than this chart's history" : "Show on the chart"}
                onMouseEnter={() => onHover(t)}
                onFocus={() => onHover(t)}
                onBlur={() => onHover(null)}
                onClick={() => onPick(t)}
              >
                <span>
                  {when(t.t_in, answer.swing && !fast)} <b className={t.side > 0 ? "up" : "down"}>{t.side > 0 ? "Long" : "Short"}</b>
                </span>
                <span>
                  {t.status === "CLOSED" ? (
                    <Fragment>
                      {t.p_in} → {t.p_out}{" "}
                      <b className={(t.R ?? 0) > 0 ? "up" : "down"}>
                        {signed(t.R ?? 0, "R")}
                        {t.pct === undefined ? "" : ` ${signed(t.pct, "%")}`}
                      </b>
                    </Fragment>
                  ) : (
                    <Fragment>
                      <b style={{ color: "var(--ml-blue)" }}>{t.status}</b> {t.p_in} · SL {t.stop}
                    </Fragment>
                  )}
                </span>
              </button>
            ))}
            {answer.trades.length ? null : <div className="muted">No trades for this strategy in the history.</div>}
          </div>
          {answer.swing ? (
            <div className="warn" style={{ background: "var(--ml-upbg)", color: "var(--ml-up)" }}>
              Backtest of fixed rules on {fast ? "the last 60 days, after futures costs" : "your own data, after delivery costs"}. Past results do not predict future returns. Not a recommendation: decide for yourself.
            </div>
          ) : (
            <div className="warn">Nifty intraday: paper trading only. It was about break-even over 3 years after costs.</div>
          )}
        </>
      )}
    </>
  );
}
