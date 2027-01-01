import type { EngineLogEntry } from "@/lib/alerts/serverEngine";

export const FX_ALERTS = ["scan_ict_fx", "scan_playbook", "scan_fvg"];
export const SWING_ALERTS = ["scan_ict_swing", "stock_above", "stock_below", "stock_move", "stock_date"];
const scan = (...names: string[]) => names.flatMap((n) => [`scan_r1r3_${n}`, `scan_fire_${n}`]);
export const NK_ALERTS = [...scan("signals", "outcomes", "list", "warnings", "summary"), "scan_options"];
export const NK_UPDATES = scan("update");

export const linksFx = (e: Pick<EngineLogEntry, "type">) => FX_ALERTS.includes(e.type ?? "");

/** A name in an alert that opens a chart. */
export const LINK = "rounded-chip font-semibold text-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:shadow-focus focus-visible:outline-none";

/** Messages whose lines name stocks or pairs. Others hold words in capitals that are none, like the sector "IT". */
const NAMES = /^(scan_(ict_|playbook|r1r3_|fire_|options|signals|outcomes|list|warnings|watch|trades)|stock_)/;
/** "TCS: Order block", "TCS 3,100.00 at 09:45", "Stop hit: TCS 3,050.00". A name is followed by a colon, a comma, a space or nothing. */
const LINE = /^(?:[A-Z0-9][A-Za-z0-9 %,]*: )?((?=[0-9]*[A-Z])[A-Z0-9][A-Z0-9&-]+)(?=[:, ]|$)/;

/** The stock or pair a line of this message is about. */
export function linkOf(e: Pick<EngineLogEntry, "type" | "title" | "symbol">, line: string): string | null {
  if (!NAMES.test(e.type ?? "")) return null;
  if (e.symbol && line === e.title) return e.symbol;
  const sym = LINE.exec(line)?.[1] ?? null;
  return sym && (!linksFx(e) || /^[A-Z]{6}$/.test(sym)) ? sym : null;
}
