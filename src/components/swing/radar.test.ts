import { expect, it } from "vitest";
import type { Forming } from "@/lib/swing/api";
import { kindEnds, waiting } from "./radar";

const x = { sym: "LTTS", close: 98, trigger: 100, dist_pct: 2.04, stop: 92, target: 124, risk_pct: 8, rs63: 31 } as Forming;
const crossed = Date.parse("2026-12-24T10:42:00+05:30") / 1000;

it("calls a stock above its trigger unconfirmed until the close", () => {
  expect(waiting(x).tag).toEqual(["Ready", "info"]);
  const up = waiting({ ...x, now: 101, crossed });
  expect(up.tag[0]).toBe("Above trigger");
  expect(up.note).toContain("needs the close");
  expect(up.dist).toBeLessThan(0);
  expect(up.reward).toBe(3);
  expect(waiting({ ...x, now: 99, crossed }).tag[0]).toBe("Fell back");
});

it("names the best and worst of each kind, and skips a group that knows nothing", () => {
  const row = (k: string, avg: number) => ({ k, avg, n: 50, win: 50 });
  expect(kindEnds({ Sector: [row("Other", 9), row("IT", 1), row("Realty", 7)], "Company size": [row("Unknown", 4)] })).toEqual([{ title: "Sector", best: row("Realty", 7), worst: row("IT", 1) }]);
});
