/** The major and medium events of the week from Forex Factory's public feed, oldest first. */
const CURRENCY = /^[A-Z]{3}$/;
const NEWS_AHEAD_MS = 2 * 3600_000;
const text = (v) => (typeof v === "string" ? v.slice(0, 120) : "");

export function forexEvents(rows) {
  if (!Array.isArray(rows)) throw new Error("The calendar feed sent an unexpected answer");
  return rows
    .filter((r) => (r?.impact === "High" || r?.impact === "Medium") && CURRENCY.test(r.country) && Number.isFinite(Date.parse(r.date)))
    .map((r) => ({ at: Date.parse(r.date), currency: r.country, impact: r.impact === "High" ? "major" : "medium", title: text(r.title), forecast: text(r.forecast), previous: text(r.previous) }))
    .sort((a, b) => a.at - b.at);
}

/** The playbook stands aside for major US news while an order may fill: the first such event up to its end, or in the next two hours. */
export const newsFor = (events, endsSec, now = Date.now()) =>
  events.find((e) => e.currency === "USD" && e.impact === "major" && e.at > now - 15 * 60_000 && e.at < (endsSec ? endsSec * 1000 : now + NEWS_AHEAD_MS)) ?? null;
