import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { IntradayRow } from "../../../server/engine/shared/intradayScan.mjs";
import { ScanLine } from "./ScanLine";

const row = (over: Partial<IntradayRow>) =>
  ({ scanner: "r1r3", symbol: "MCX", levels: { p: 100, r1: 102, r2: 104, r3: 108, s1: 98, s2: 96, s3: 92 }, entry: null, stop: null, exit: null, endedAt: null, last: 103, resultPct: null, ...over }) as IntradayRow;
const name = (over: Partial<IntradayRow>) => {
  const { unmount } = render(<ScanLine row={row(over)} />);
  const label = screen.getByRole("img").getAttribute("aria-label");
  unmount();
  return label;
};

it("tells how far a waiting stock is from its trigger, and a signal's change since the entry", () => {
  expect(name({})).toBe("Price 103.00, −0.96% from R2. R2 104.00, R3 108.00");
  expect(name({ entry: 105, stop: 103.5, last: 106, resultPct: 0.95 })).toBe("Price 106.00, +0.95%. Stop 103.50, R2 104.00, Entry 105.00, R3 108.00");
});

it("shows the exit of a finished trade, and a fall as the gain it is", () => {
  expect(name({ entry: 105, stop: 103.5, exit: 103.5, endedAt: 640, last: 107, resultPct: -1.43 })).toMatch(/^Exit 103.50, −1.43%/);
  expect(name({ scanner: "fire", entry: 97.5, last: 96.5, resultPct: 1.03 })).toBe("Price 96.50, +1.03%. S2 96.00, Entry 97.50, S1 98.00");
});
