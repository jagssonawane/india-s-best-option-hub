/** Notification hub: which messages the engine sends, where, and how often. */
import { EngineInputError } from "./rules.mjs";

/** Every message type. Alerts, paper fills, signals and follow-ups are always kept in the log. */
export const NOTIFY_TYPES = [
  "alerts",
  "paper",
  "signals",
  "outcomes",
  "list",
  "watch",
  "trades",
  "summary",
  "warnings",
  "health",
  "options",
  "evening",
];
export const UPDATE_MINUTES = [15, 30, 60];

export const DEFAULT_HUB = Object.freeze({
  types: Object.fromEntries(NOTIFY_TYPES.map((t) => [t, { telegram: true, webhook: true }])),
  watchEvery: 60,
  tradesEvery: 30,
  /** Add the matching option strike to lists and signals. */
  strikes: true,
  /** What the evening message holds. */
  rotation: true,
  backtests: true,
  eveningAt: "18:30",
});

export function mergeHub(saved) {
  return {
    ...DEFAULT_HUB,
    ...saved,
    types: Object.fromEntries(NOTIFY_TYPES.map((t) => [t, { ...DEFAULT_HUB.types[t], ...saved?.types?.[t] }])),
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
      for (const channel of ["telegram", "webhook"]) {
        if (v?.[channel] === undefined) continue;
        if (typeof v[channel] !== "boolean") throw new EngineInputError(`${type}.${channel} must be true or false`);
        next.types[type][channel] = v[channel];
      }
    }
  }
  for (const k of ["strikes", "rotation", "backtests"]) {
    if (body[k] === undefined) continue;
    if (typeof body[k] !== "boolean") throw new EngineInputError(`${k} must be true or false`);
    next[k] = body[k];
  }
  for (const k of ["watchEvery", "tradesEvery"]) {
    if (body[k] === undefined) continue;
    if (!UPDATE_MINUTES.includes(body[k]))
      throw new EngineInputError(`${k} must be one of ${UPDATE_MINUTES.join(", ")}`);
    next[k] = body[k];
  }
  if (body.eveningAt !== undefined) {
    // From 16:00: the day's candles are final by then.
    if (typeof body.eveningAt !== "string" || !/^(1[6-9]|2[0-3]):[0-5]\d$/.test(body.eveningAt))
      throw new EngineInputError("eveningAt must be a time from 16:00 to 23:59");
    next.eveningAt = body.eveningAt;
  }
  return next;
}
