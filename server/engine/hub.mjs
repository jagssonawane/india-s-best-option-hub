/** Notification hub: which messages the engine sends, where, and how often. */
import { EngineInputError } from "./rules.mjs";

/** The two scanners of the NK F&O Screener each have their own messages, start time and update interval. */
const SCAN_MESSAGES = ["list", "signals", "outcomes", "update", "warnings", "summary"];
/** Every message type; a scanner's are named "r1r3_list". Alerts, paper fills, signals and follow-ups are always kept in the log. */
export const NOTIFY_TYPES = [
  "alerts",
  "paper",
  ...["r1r3", "fire"].flatMap((scanner) => SCAN_MESSAGES.map((m) => `${scanner}_${m}`)),
  "health",
  "options",
  "evening",
  "ict_fx",
  "ict_swing",
  "playbook",
  "fvg",
  "portfolio",
];
export const UPDATE_MINUTES = [5, 15, 30, 60];
/** The earliest start: the candle each scanner needs first closes then. */
const EARLIEST = { r1r3: "09:30", fire: "10:15" };
const LATEST = "15:00";

export const DEFAULT_HUB = Object.freeze({
  types: Object.fromEntries(NOTIFY_TYPES.map((t) => [t, { telegram: true, webhook: true }])),
  scans: { r1r3: { startAt: EARLIEST.r1r3, every: 5 }, fire: { startAt: EARLIEST.fire, every: 5 } },
  /** Add the matching option strike to lists and signals. */
  strikes: true,
  /** Chart pictures with signals and follow-ups on Telegram. */
  pictures: false,
  /** What the evening message holds. */
  rotation: true,
  backtests: true,
  eveningAt: "18:30",
});

/** A type saved before the scanners were split, under its old shared name. */
function olderType(saved, type) {
  const name = type.split("_")[1];
  if (name !== "update") return saved?.types?.[name];
  const { watch, trades } = saved?.types ?? {};
  return watch && trades
    ? { telegram: watch.telegram || trades.telegram, webhook: watch.webhook || trades.webhook }
    : undefined;
}

export function mergeHub(saved) {
  return {
    types: Object.fromEntries(
      NOTIFY_TYPES.map((t) => [t, { ...DEFAULT_HUB.types[t], ...(saved?.types?.[t] ?? olderType(saved, t)) }]),
    ),
    scans: Object.fromEntries(Object.entries(DEFAULT_HUB.scans).map(([k, v]) => [k, { ...v, ...saved?.scans?.[k] }])),
    ...Object.fromEntries(
      ["strikes", "pictures", "rotation", "backtests", "eveningAt"].map((k) => [k, saved?.[k] ?? DEFAULT_HUB[k]]),
    ),
  };
}

/** A partial change on top of `current`. Throws on anything that is not a known setting. */
export function validateHub(body, current) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new EngineInputError("body must be a JSON object");
  const next = mergeHub(current);
  if (body.types !== undefined) {
    if (!body.types || typeof body.types !== "object") throw new EngineInputError("types must be an object");
    for (const [type, v] of Object.entries(body.types)) {
      if (!NOTIFY_TYPES.includes(type)) throw new EngineInputError("types holds an unknown message type");
      if (v?.bot !== undefined) {
        // "" is every bot; the engine checks that a named one exists.
        if (typeof v.bot !== "string" || v.bot.length > 20) throw new EngineInputError(`${type}.bot must be a bot id`);
        next.types[type].bot = v.bot;
      }
      for (const channel of ["telegram", "webhook"]) {
        if (v?.[channel] === undefined) continue;
        if (typeof v[channel] !== "boolean") throw new EngineInputError(`${type}.${channel} must be true or false`);
        next.types[type][channel] = v[channel];
      }
    }
  }
  for (const k of ["strikes", "pictures", "rotation", "backtests"]) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== "boolean") throw new EngineInputError(`${k} must be true or false`);
    next[k] = body[k];
  }
  if (body.scans !== undefined) {
    if (!body.scans || typeof body.scans !== "object") throw new EngineInputError("scans must be an object");
    for (const [scanner, v] of Object.entries(body.scans)) {
      if (!Object.hasOwn(EARLIEST, scanner)) throw new EngineInputError("scans holds an unknown scanner");
      if (v?.startAt !== undefined) {
        const ok = typeof v.startAt === "string" && /^\d{2}:[0-5][05]$/.test(v.startAt);
        if (!ok || v.startAt < EARLIEST[scanner] || v.startAt > LATEST)
          throw new EngineInputError(`The start must be from ${EARLIEST[scanner]} to ${LATEST}, in steps of 5 minutes`);
        next.scans[scanner].startAt = v.startAt;
      }
      if (v?.every !== undefined) {
        if (!UPDATE_MINUTES.includes(v.every))
          throw new EngineInputError(`every must be one of ${UPDATE_MINUTES.join(", ")}`);
        next.scans[scanner].every = v.every;
      }
    }
  }
  if (body.eveningAt !== undefined) {
    // From 16:00: the day's candles are final by then.
    if (typeof body.eveningAt !== "string" || !/^(1[6-9]|2[0-3]):[0-5]\d$/.test(body.eveningAt))
      throw new EngineInputError("eveningAt must be a time from 16:00 to 23:59");
    next.eveningAt = body.eveningAt;
  }
  return next;
}
