/**
 * How an alert reads, on the site and on Telegram. The saved message stays plain text, because performance.mjs finds the
 * trades in it; here each line becomes a stock with its action, its numbers and a note. A line nobody knows stays as it is.
 */
const P = "\\d[\\d,]*(?:\\.\\d+)?";
const SYM = "((?=[0-9]*[A-Z])[A-Z0-9][A-Z0-9&-]*)";
const PCT = "[+−-][\\d.]+%";
const re = (s) => new RegExp(`^${s}$`);
const SIGNAL = re(`${SYM} (${P}) at (\\d\\d:\\d\\d), (.+)`);
const ICT = re(`${SYM}: (.+)`);
const ORDER = re(`Buy (${P}), stop (${P}), target (${P})`);
const OPTION = re(`${SYM} (${P} [CP]E) above its (R\\d) (${P}), last (${P})`);
const NOTE = re(`([A-Z0-9][A-Za-z0-9 %]*): ${SYM} (${P})((?:, .+?)?)(?:\\. (.+))?`);
const SKIPPED = re(`Skipped: ${SYM} (.+)`);
const PRICED = re(`${SYM} (${P})(?: \\((${PCT})\\))?, (.+)`);
const RESULT = re(`${SYM} (${PCT}), (.+)`);
const SECTOR = re("(.+?): (.+?)(?: \\((daily|weekly)\\))?");
const LABELS = { stop: "Stop", target: "Target", last: "Last", now: "Now", R3: "Target", S2: "Goal S2", S3: "Goal S3" };
const GOOD = /reached|Half way/;
const BAD = /^(Stop|Trailed stop) hit|^Back |^Invalid/;

const num = (s) => Number(s.replaceAll(",", ""));
const toneOf = (pct) => (!pct || /^.0\.0+%$/.test(pct) ? null : pct[0] === "+" ? "up" : "down");

/** "stop 27,985.00" → ["Stop", "27,985.00"]. With `entry`, a price also says how far away it is. */
function fact(part, entry) {
  let m = re(`(stop|target|last|now|[RS]\\d) (${P})`).exec(part);
  if (m) {
    const away = entry ? (num(m[2]) / num(entry) - 1) * 100 : null;
    return [LABELS[m[1]] ?? m[1], away === null ? m[2] : `${m[2]} (${away < 0 ? "−" : "+"}${Math.abs(away).toFixed(1)}%)`];
  }
  if ((m = re("checks (\\d of \\d)").exec(part))) return ["Checks", m[1]];
  if (re(`${P} [CP]E`).test(part)) return ["Option", part];
  if ((m = re(`(${PCT}) since the signal at (${P})`).exec(part))) return ["Signal", m[2], "Move since", m[1]];
  return ["", part];
}
const facts = (text, entry) =>
  text.split(", ").filter(Boolean).flatMap((part) => {
    const f = fact(part, entry);
    return f.length === 4 ? [[f[0], f[1]], [f[2], f[3]]] : [f];
  });

/** One trade idea of the forex playbook: the title names the pair, so the action leads. */
function idea(lines, side) {
  const item = { symbol: null, lead: "", tone: side, facts: [], notes: [] };
  const first = [];
  for (const line of lines) {
    let m;
    if ((m = re(`(Buy|Sell) (limit|now, near) (${P})(?:, (.+))?`).exec(line))) {
      item.lead = `${m[1]} ${m[2] === "limit" ? "limit" : "now, near"} ${m[3]}`;
      if (m[4]) item.facts.unshift(["", m[4]]);
    } else if ((m = re(`Stop (${P}) \\((.+)\\)`).exec(line))) item.facts.push(["Stop", `${m[1]} (${m[2]})`]);
    else if ((m = re(`Half out at (${P}), the rest at (${P}) \\((.+)\\)`).exec(line))) item.facts.push(["Half out", m[1]], ["Rest out", `${m[2]} (${m[3]})`]);
    else if ((m = re("(\\w+) signal: (.+?)\\. ([\\d.]+ lots)(?: risk (.+))?").exec(line))) {
      item.facts.push(["Strength", m[1]], ["Trend", m[2]], ...(m[4] ? [["Risk", `${m[4]} at ${m[3]}`]] : []));
    } else if (/^(Entry reached|Good to enter|Stand aside)/.test(line)) first.push({ text: line });
    else item.notes.push(line);
  }
  return item.lead ? [...first, { item }] : lines.map((text) => ({ text }));
}

/** Everything that happened to one sector on one line. */
function sectors(lines) {
  const by = new Map();
  const rest = [];
  for (const line of lines) {
    const m = SECTOR.exec(line);
    const own = m && (m[3] || /^weekly \w+, daily /.test(m[2]));
    if (!own) {
      rest.push(line);
      continue;
    }
    const what = m[2].replace(/^(\w+) to (\w+)$/, "$1 → $2").replace(/^score (below|above) (\d+), now (\d+)$/, "score $3, $1 $2");
    by.set(m[1], [...(by.get(m[1]) ?? []), m[3] === "weekly" ? `${what} (weekly)` : what]);
  }
  return [...[...by].map(([name, all]) => ({ item: { symbol: null, name, lead: all.join("; "), tone: null, facts: [], notes: [] } })), ...rest.map((text) => ({ text }))];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** TradingView's chart of an NSE option, in the scanners' 15-minute candles: NSE:BAJAJ_AUTO270125C10000. */
export function optionChartUrl({ symbol, strike, type, expiry }) {
  const name = `NSE:${symbol.replaceAll("-", "_")}${expiry.slice(2).replaceAll("-", "")}${type[0]}${strike}`;
  return `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(name)}&interval=15`;
}

/** The option picked for the stock, in place of the strike in the text, with its expiry and chart. */
function withOption(item, options) {
  const o = options.find((x) => x.symbol === item.symbol);
  if (!o) return item;
  const own = ["Option", `${o.strike} ${o.type} ${Number(o.expiry.slice(8))} ${MONTHS[Number(o.expiry.slice(5, 7)) - 1]}`, optionChartUrl(o)];
  return { ...item, facts: [...item.facts.filter(([k]) => k !== "Option"), own] };
}

/**
 * `options`: the contracts the scanner picked for the stocks of this message.
 * @returns {{ title: string, rows: Array<{ heading: string } | { text: string } | { item: object }> }}
 */
export function alertView({ type = "", title, message, options = [] }) {
  const lines = String(message ?? "").split("\n");
  const plain = (list) => list.filter(Boolean).map((text) => (/^[^:]+:$/.test(text) ? { heading: text.slice(0, -1) } : { text }));
  // Words of a person, or one sentence: as they are, empty lines too.
  if (!type.startsWith("scan_")) return { title, rows: [{ text: lines.join("\n") }] };
  if (type === "scan_playbook" || type === "scan_fvg") return { title, rows: idea(lines.filter(Boolean), / sell,/.test(title) ? "down" : "up") };
  if (type === "scan_evening") {
    const at = lines.indexOf("Sector rotation:");
    if (at < 0) return { title, rows: plain(lines) };
    const end = lines.indexOf("", at);
    const own = lines.slice(at + 1, end < 0 ? undefined : end);
    return { title, rows: [...plain(lines.slice(0, at)), { heading: "Sector rotation" }, ...sectors(own), ...plain(end < 0 ? [] : lines.slice(end))] };
  }
  const list = /_?list$/.test(type);
  const rows = [];
  const add = (symbol, lead, tone, own = [], notes = []) => rows.push({ item: { symbol, lead, tone, facts: own, notes } });
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    let order;
    if (!line) continue;
    if (/^[^:]+:$/.test(line)) rows.push({ heading: line.slice(0, -1) });
    else if ((m = SIGNAL.exec(line))) {
      const sell = m[4].startsWith("S2 ");
      add(m[1], `${sell ? "Sell" : "Buy"} ${m[2]} at ${m[3]}`, sell ? "down" : "up", facts(m[4], m[2]));
    } else if ((m = ICT.exec(line)) && (order = ORDER.exec(lines[i + 1] ?? ""))) {
      add(m[1], `Buy ${order[1]}`, "up", facts(`stop ${order[2]}, target ${order[3]}`, order[1]), [m[2]]);
      i++;
    } else if ((m = OPTION.exec(line))) add(m[1], `Option above its ${m[3]}`, "up", [["Last", m[5]], [m[3], m[4]], ["Option", m[2]]]);
    else if ((m = SKIPPED.exec(line))) add(m[1], "Skipped", null, [], [m[2]]);
    else if ((m = NOTE.exec(line))) add(m[2], m[1], BAD.test(m[1]) ? "down" : GOOD.test(m[1]) ? "up" : null, [["Price", m[3]], ...facts(m[4].slice(2))], m[5] ? [m[5]] : []);
    else if ((m = RESULT.exec(line))) add(m[1], `${m[2]}, ${m[3]}`, toneOf(m[2]));
    else if ((m = PRICED.exec(line))) add(m[1], `${m[2]}${m[3] ? ` (${m[3]})` : ""}`, list ? null : toneOf(m[3]), facts(m[4]));
    else rows.push({ text: line });
  }
  return { title, rows: rows.map((r) => ("item" in r ? { item: withOption(r.item, options) } : r)) };
}

const esc = (s) => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const MARK = { up: "🟢 ", down: "🔴 " };
/** Keeps a label with its number where a phone breaks the line. */
const NBSP = "\u00a0";
/** Letters in one line of a phone's chat bubble, about. */
const LINE = 42;
/** Up to this many stocks of three lines or more get an empty line between them; shorter ones stand apart by their bold names. */
const AIRY_MAX = 6;
/** Telegram takes 4096 letters, tags not counted. */
const TEXT_MAX = 4000;

/** What Telegram counts and shows of a formatted text. */
export const visible = (html) => html.replace(/<[^>]+>/g, "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

function itemHtml({ symbol, name, lead, tone, facts: own, notes }) {
  const who = symbol ?? name;
  const head = `${MARK[tone] ?? ""}${who ? `<b>${esc(who)}</b> ${esc(lead)}` : `<b>${esc(lead)}</b>`}`;
  const numbers = own.map(([k, v, url]) => {
    const value = esc(v).replaceAll(" ", NBSP);
    return `${k ? `${k.replaceAll(" ", NBSP)}${NBSP}` : ""}${url ? `<a href="${esc(url)}">${value}</a>` : value}`;
  });
  const whole = [head, ...numbers].join(" · ");
  if (visible(whole).length <= LINE) return [whole, ...notes.map((n) => `<i>${esc(n)}</i>`)].join("\n");
  const lines = [];
  for (const n of numbers) {
    const last = lines[lines.length - 1];
    if (last !== undefined && visible(`${last} · ${n}`).length <= LINE + 2) lines[lines.length - 1] = `${last} · ${n}`;
    else lines.push(n);
  }
  return [head, ...lines, ...notes.map((n) => `<i>${esc(n)}</i>`)].join("\n");
}

/** The alert as Telegram's HTML, `time` being "12:02". Too long a message ends after a whole stock. */
export function telegramHtml(e, time = "") {
  const { type = "" } = e;
  const { title, rows } = alertView(e);
  // "update 13:00" says its time already.
  let out = `<b>${esc(title)}</b>${time && !/\d\d:\d\d$/.test(title) ? ` · ${time}` : ""}`;
  const parts = rows.map((r) => ("item" in r ? itemHtml(r.item) : "heading" in r ? `<b>${esc(r.heading)}</b>` : esc(r.text.slice(0, TEXT_MAX - 200))));
  const airy = rows.filter((r) => "item" in r).length <= AIRY_MAX && rows.some((r, i) => "item" in r && parts[i].split("\n").length > 2);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const before = rows[i - 1];
    // A count right under the title stays with it; everything else starts after an empty line.
    const gap = !before ? !("text" in r && type.startsWith("scan_")) : "heading" in r || ("item" in r && airy && !("heading" in before)) || ("item" in r && "text" in before) || ("text" in r && "item" in before);
    const next = `${gap ? "\n\n" : "\n"}${parts[i]}`;
    if (visible(out + next).length > TEXT_MAX) return `${out}\n\nand ${rows.length - i} more`;
    out += next;
  }
  return out;
}
