/** When spot forex trades: Sunday to Friday 17:00 New York, without Christmas Day and New Year's Day. */
const HOUR = 3_600_000;
const NY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
const SHUT_DAYS = new Set(["12-25", "01-01"]);

/** A forex day starts at 17:00 New York on the evening before. shortcut: early closes around holidays are not known; use the broker's calendar if that matters. */
export function forexSession(ms) {
  const p = Object.fromEntries(NY.formatToParts(ms).map((x) => [x.type, x.value]));
  const day = new Date(Date.UTC(+p.year, p.month - 1, +p.day + (+p.hour >= 17 ? 1 : 0)));
  if (day.getUTCDay() === 0 || day.getUTCDay() === 6) return "weekend";
  return SHUT_DAYS.has(day.toISOString().slice(5, 10)) ? "holiday" : "open";
}

/** The next full hour at which it opens or closes. */
export function nextForexChange(ms) {
  const open = forexSession(ms) === "open";
  let t = Math.floor(ms / HOUR) * HOUR + HOUR;
  while ((forexSession(t) === "open") === open) t += HOUR;
  return t;
}
