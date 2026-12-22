/** Settings of the engine's intraday stock scanners. The rules are in shared/intradayScan.mjs. */
import { EngineInputError } from "./rules.mjs";

export const MAX_SCAN_SYMBOLS = 250;
export const DEFAULT_SCANNERS = Object.freeze({
  r1r3: false,
  fire: false,
  level: "r2",
  require: false,
  symbols: [],
  sectors: {},
  sent: { day: null, keys: [] },
});

const SYMBOL = /^[A-Z0-9&-]{1,20}$/;

export function validateScanners(body) {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new EngineInputError("body must be a JSON object");
  for (const k of ["r1r3", "fire", "require"])
    if (typeof body[k] !== "boolean") throw new EngineInputError(`${k} must be true or false`);
  if (body.level !== "r1" && body.level !== "r2") throw new EngineInputError("level must be r1 or r2");
  if (!Array.isArray(body.symbols) || body.symbols.length > MAX_SCAN_SYMBOLS)
    throw new EngineInputError(`symbols must be a list of at most ${MAX_SCAN_SYMBOLS}`);
  if (!body.symbols.every((s) => typeof s === "string" && SYMBOL.test(s)))
    throw new EngineInputError("symbols holds a value that is not an NSE symbol");
  const symbols = [...new Set(body.symbols)];
  const given = body.sectors && typeof body.sectors === "object" ? body.sectors : {};
  const sectors = Object.fromEntries(
    symbols
      .filter((s) => Object.hasOwn(given, s) && typeof given[s] === "string")
      .map((s) => [s, given[s].slice(0, 40)]),
  );
  return { r1r3: body.r1r3, fire: body.fire, require: body.require, level: body.level, symbols, sectors };
}
