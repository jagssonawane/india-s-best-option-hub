/** Texts of the scanner notifications, from the rows of scanDay(). Pure. Times are minutes since IST midnight. */
import { clock, pivotLevels } from "./shared/intradayScan.mjs";

const NEAR = 0.003; // of the level
const MOVE = 0.01;
const SHOWN = 8;
const LISTED = 25;
export const SCAN_NAMES = { r1r3: "R1 to R3 breakout", fire: "Fire and Forget" };

export const price = (x) => x.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (x) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}%`;
const capped = (lines, max) =>
  lines.length > max ? [...lines.slice(0, max), `and ${lines.length - max} more`] : lines;

export const optionName = (o) => `${o.symbol} ${o.strike} ${o.type}`;
const strike = (options, r) => {
  const o = options.get(`${r.scanner}:${r.symbol}`);
  return o ? `, ${o.strike} ${o.type}` : "";
};

/** The first listed strike at or above the price, nearest expiry after today: a call for a buy, a put for a sell. */
export function pickOption(rows, { symbol, side, price: at, day }) {
  const type = side === "BUY" ? "CE" : "PE";
  const mine = rows.filter((r) => r.type === type && r.expiry > day && r.strike >= at);
  if (!mine.length) return null;
  const expiry = mine.reduce((a, r) => (r.expiry < a ? r.expiry : a), mine[0].expiry);
  const best = mine.filter((r) => r.expiry === expiry).reduce((a, r) => (r.strike < a.strike ? r : a));
  const traded = best.volume > 0 && best.high > 0 && best.low > 0 && best.close > 0;
  return { symbol, type, strike: best.strike, expiry, levels: traded ? pivotLevels(best) : null };
}

export function signalText(rows, options) {
  return capped(
    rows.map((r) =>
      r.scanner === "r1r3"
        ? `${r.symbol} ${price(r.entry)} at ${clock(r.signalAt)}, stop ${price(r.stop)}, R3 ${price(r.levels.r3)}, checks ${Object.values(r.checks).filter((c) => c[0] === true).length} of 3${strike(options, r)}`
        : `${r.symbol} ${price(r.entry)} at ${clock(r.signalAt)}, S2 ${price(r.levels.s2)}, S3 ${price(r.levels.s3)}${strike(options, r)}`,
    ),
    10,
  ).join("\n");
}

/**
 * What happened to a stock, each told once a day: { key, type: "outcomes" | "warnings", at, text }.
 * `at` is null when the row does not say when.
 */
export function scanNotes(r) {
  const out = [];
  const add = (type, what, at, text) => out.push({ key: `${what}:${r.scanner}:${r.symbol}`, type, at, text });
  const { levels: L, last, vwap } = r;
  const since = (x) => (r.entry ? `, ${pct((x / r.entry - 1) * 100)} since the signal at ${price(r.entry)}` : "");
  if (r.status === "invalid") add("outcomes", "invalid", r.endedAt, `Invalid: ${r.symbol} ${price(last)}. ${r.note}`);
  if (r.scanner === "r1r3") {
    if (r.partial !== null)
      add(
        "outcomes",
        "half",
        r.partialAt,
        `R3 reached: ${r.symbol} ${price(r.partial)}${since(r.partial)}. Half booked, stop moved to the entry`,
      );
    if (r.status === "target" && r.partial === null)
      add("outcomes", "target", r.endedAt, `R3 reached: ${r.symbol} ${price(r.exit)}${since(r.exit)}`);
    if (r.status === "stopped")
      add("outcomes", "stop", r.endedAt, `Stop hit: ${r.symbol} ${price(r.exit)}${since(r.exit)}`);
    if (r.status === "target" && r.partial !== null && !r.note.endsWith("15:15"))
      add(
        "outcomes",
        "rest",
        r.endedAt,
        `Trailed stop hit: ${r.symbol} ${price(r.exit)}, the rest closed${since(r.exit)}`,
      );
    if (r.status === "skipped")
      add("warnings", "skipped", r.endedAt, `Skipped: ${r.symbol} closed at or above R3 already`);
    if (vwap === null) return out;
    if (r.status === "watching" && last >= L.r2 * (1 - NEAR) && last <= L.r2 && last > vwap)
      add("warnings", "near", null, `Near R2: ${r.symbol} ${price(last)}, R2 ${price(L.r2)}`);
    if (r.status === "signal" && last < L.r2 && last < vwap)
      add("warnings", "weak", null, `Back below R2 and the VWAP: ${r.symbol} ${price(last)}, stop ${price(r.stop)}`);
    if (r.status === "signal" && r.partial === null && L.r3 > r.entry && last >= (r.entry + L.r3) / 2)
      add("warnings", "halfway", null, `Half way to R3: ${r.symbol} ${price(last)}, R3 ${price(L.r3)}`);
    return out;
  }
  if (r.entry !== null && r.status !== "invalid") {
    if (r.entry > L.s2 && r.best <= L.s2)
      add("outcomes", "s2", null, `S2 reached: ${r.symbol} ${price(L.s2)}, now ${price(last)}${since(last)}`);
    if (r.entry > L.s3 && r.best <= L.s3)
      add("outcomes", "s3", null, `S3 reached: ${r.symbol} ${price(L.s3)}, now ${price(last)}${since(last)}`);
  }
  if (vwap === null) return out;
  if (r.status === "watching" && last >= L.s1 && last <= L.s1 * (1 + NEAR) && last < vwap)
    add("warnings", "near", null, `Near S1: ${r.symbol} ${price(last)}, S1 ${price(L.s1)}`);
  if (r.status === "signal" && last > L.s1 && last > vwap)
    add("warnings", "weak", null, `Back above S1 and the VWAP: ${r.symbol} ${price(last)}`);
  if (r.status === "signal" && last <= r.entry * (1 - MOVE))
    add("warnings", "halfway", null, `1% below its signal: ${r.symbol} ${price(last)}`);
  return out;
}

const fromStart = (r) => (r.last / r.prevClose - 1) * 100;

/** The order of the list, and of its pictures. */
export const byMove = (rows) => [...rows].sort((a, b) => fromStart(b) - fromStart(a));

export function listText(scanner, rows, options) {
  if (!rows.length) return "No stock fits today.";
  return capped(
    byMove(rows).map(
      (r) =>
        `${r.symbol} ${price(r.last)} (${pct(fromStart(r))}), ${scanner === "r1r3" ? `R2 ${price(r.levels.r2)}` : `S1 ${price(r.levels.s1)}${r.status === "candidate" ? ", still up" : ""}`}${strike(options, r)}`,
    ),
    LISTED,
  ).join("\n");
}

const count = (rows, ...statuses) => rows.filter((r) => statuses.includes(r.status)).length;

function watchText(scanner, rows) {
  const waiting = rows.filter((r) => r.status === "watching");
  const gap = (r) => (scanner === "r1r3" ? r.levels.r2 / r.last : r.last / r.levels.s1);
  const near = waiting.filter((r) => gap(r) >= 1).sort((a, b) => gap(a) - gap(b));
  return [
    ...(near.length ? [`Nearest to ${scanner === "r1r3" ? "R2" : "S1"}:`] : []),
    ...near
      .slice(0, SHOWN)
      .map(
        (r) =>
          `${r.symbol} ${price(r.last)}, ${scanner === "r1r3" ? `R2 ${price(r.levels.r2)}` : `S1 ${price(r.levels.s1)}`}`,
      ),
  ].join("\n");
}

/** The regular update of one scanner; "" when nothing is on its list. */
export function updateText(scanner, rows) {
  if (!count(rows, "watching", "candidate", "signal")) return "";
  return [
    `${count(rows, "signal")} running, ${count(rows, "watching", "candidate")} watching`,
    tradesText(scanner, rows),
    watchText(scanner, rows),
  ]
    .filter(Boolean)
    .join("\n");
}

/** "" when no trade is running. */
function tradesText(scanner, rows) {
  const running = rows.filter((r) => r.status === "signal").sort((a, b) => b.resultPct - a.resultPct);
  if (!running.length) return "";
  return [
    "Running:",
    ...capped(
      running.map(
        (r) =>
          `${r.symbol} ${price(r.last)} (${pct(r.resultPct)}), ${scanner === "r1r3" ? `R3 ${price(r.levels.r3)}, stop ${price(r.stop)}` : `S2 ${price(r.levels.s2)}`}`,
      ),
      SHOWN,
    ),
  ].join("\n");
}

export function summaryText(rows) {
  const signals = rows.filter((r) => r.entry !== null);
  if (!signals.length) return `${rows.length} on the list, no signal today.`;
  const paid = signals.filter((r) => r.money?.net !== null && r.money?.net !== undefined);
  const net = paid.reduce((a, r) => a + r.money.net, 0);
  const label = { target: "target", stopped: "stopped", closed: "closed 15:15", invalid: "invalid" };
  return [
    `${rows.length} on the list, ${signals.length} signal${signals.length === 1 ? "" : "s"}: ${count(signals, "target")} at target, ${count(signals, "stopped")} stopped, ${count(signals, "closed", "invalid")} other`,
    ...(paid.length
      ? [
          `Net ${net < 0 ? "−" : "+"}₹${Math.round(Math.abs(net)).toLocaleString("en-IN")} on ₹10,000 in each signal, after charges`,
        ]
      : []),
    ...capped(
      [...signals]
        .sort((a, b) => b.resultPct - a.resultPct)
        .map((r) => `${r.symbol} ${pct(r.resultPct)}, ${label[r.status] ?? r.status}`),
      LISTED,
    ),
  ].join("\n");
}

export function rotationText(r) {
  const scored = r.sectors.filter((s) => s.score !== null);
  const show = (list) => list.map((s) => `${s.sector} ${Math.round(s.score)}`).join(", ");
  return [
    ...(r.changes.length ? capped(r.changes, LISTED) : ["No sector changed today."]),
    ...(scored.length
      ? [`Strongest: ${show(scored.slice(0, 3))}`, `Weakest: ${show(scored.slice(-3).reverse())}`]
      : []),
  ].join("\n");
}

/** The size a suggestion is priced for, the smallest a broker takes. The pages start with the same (DEFAULT_LOTS in src/lib/desk/lots.ts). */
const LOTS = 0.01;

/** One trade idea of the forex playbook: the order, both exits, the 1H and 4H direction, its dollars, and how the setup did so far. */
export function playbookText(s, entered = false) {
  const p = (x) => x.toFixed(s.digits);
  const time = (ms) => new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: false });
  const side = s.side > 0 ? "Buy" : "Sell";
  const { past, strength } = s;
  const way = (v) => (v > 0 ? "up" : v < 0 ? "down" : "no trend");
  const usd = s.pip_usd ? ` risk $${(s.pips * s.pip_usd * LOTS).toFixed(2)}` : "";
  return [
    ...(entered ? [s.status === "OPEN" ? `Entry reached at ${time(s.filled * 1000)}: the trade is active` : "Good to enter now"] : []),
    `${side} ${s.order === "limit" ? `limit ${p(s.entry)}${s.ends ? `, cancel at ${time(s.ends * 1000)}` : ", filled already"}` : `now, near ${p(s.entry)}`}`,
    `Stop ${p(s.stop)} (${s.pips} pips)`,
    `Half out at ${p(s.tp1)}, the rest at ${p(s.tp2)} (${s.rr}R)`,
    `${strength.word} signal: 1H ${way(strength.h1)}, 4H ${way(strength.h4)}. ${LOTS} lots${usd}`,
    `Why: ${s.why}`,
    ...(past ? [past.avgR === null ? `Record: only ${past.n} past trades, too few to judge` : `Record: ${past.n} past trades, ${past.win}% won, average ${past.avgR > 0 ? "+" : ""}${past.avgR}R`] : []),
    ...(s.news ? [`Stand aside: US news at ${time(s.news.at)} (${s.news.title})`] : []),
  ].join("\n");
}
