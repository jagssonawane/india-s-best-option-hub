import { expect, it } from "vitest";
import { forexEvents } from "./forexCalendar.mjs";

it("keeps major and medium events in time order and skips broken rows", () => {
  const row = (o) => ({ title: "CPI m/m", country: "USD", date: "2026-12-22T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.2%", ...o });
  const got = forexEvents([row({}), row({ date: "2026-12-21T08:30:00-05:00", impact: "Medium", country: "EUR" }), row({ impact: "Low" }), row({ impact: "Holiday" }), row({ date: "soon" }), null]);
  expect(got.map((e) => [e.currency, e.impact])).toEqual([["EUR", "medium"], ["USD", "major"]]);
  expect(got[1]).toMatchObject({ at: Date.parse("2026-12-22T13:30:00Z"), forecast: "0.3%" });
  expect(() => forexEvents({ error: "x" })).toThrow();
});
