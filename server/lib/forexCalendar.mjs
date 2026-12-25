/** The major and medium events of the week from Forex Factory's public feed, oldest first. */
const CURRENCY = /^[A-Z]{3}$/;
const text = (v) => (typeof v === "string" ? v.slice(0, 120) : "");

export function forexEvents(rows) {
  if (!Array.isArray(rows)) throw new Error("The calendar feed sent an unexpected answer");
  return rows
    .filter((r) => (r?.impact === "High" || r?.impact === "Medium") && CURRENCY.test(r.country) && Number.isFinite(Date.parse(r.date)))
    .map((r) => ({ at: Date.parse(r.date), currency: r.country, impact: r.impact === "High" ? "major" : "medium", title: text(r.title), forecast: text(r.forecast), previous: text(r.previous) }))
    .sort((a, b) => a.at - b.at);
}
