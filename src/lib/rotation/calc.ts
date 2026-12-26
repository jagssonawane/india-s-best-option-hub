/** Sector rotation maths, shared with the background engine's evening message. */
import { quadrant, type Quadrant, type SectorRow } from "../../../server/engine/shared/rotation.mjs";

export * from "../../../server/engine/shared/rotation.mjs";

/** Points over which a sector's direction is measured. */
export const HEADING = 5;

export interface SectorReading {
  quadrant: Quadrant;
  /** First day of the unbroken stay in this quadrant; null when it is longer than the trail. */
  since: string | null;
  from: Quadrant | null;
  /** Change of RS-Ratio over the last points: above zero, it is stronger against NIFTY than then. */
  dRatio: number;
}

/** Where a sector stands `back` points before the newest one, how it came there and where it is heading. */
export function readSector(s: SectorRow, back = 0): SectorReading {
  const path = s.trail.slice(0, s.trail.length - back);
  const last = path[path.length - 1];
  const at = quadrant(last.ratio, last.momentum);
  let i = path.length - 1;
  while (i > 0 && quadrant(path[i - 1].ratio, path[i - 1].momentum) === at) i--;
  const then = path[Math.max(0, path.length - 1 - HEADING)];
  return {
    quadrant: at,
    since: i > 0 ? path[i].day : null,
    from: i > 0 ? quadrant(path[i - 1].ratio, path[i - 1].momentum) : null,
    dRatio: last.ratio - then.ratio,
  };
}
