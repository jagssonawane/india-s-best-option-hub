import { expect, it } from "vitest";
import { forexEvents, newsFor } from "./forexCalendar.mjs";

it("keeps major and medium events in time order and skips broken rows", () => {
  const row = (o) => ({ title: "CPI m/m", country: "USD", date: "2026-12-22T08:30:00-05:00", impact: "High", forecast: "0.3%", previous: "0.2%", ...o });
  const got = forexEvents([row({}), row({ date: "2026-12-21T08:30:00-05:00", impact: "Medium", country: "EUR" }), row({ impact: "Low" }), row({ impact: "Holiday" }), row({ date: "soon" }), null]);
  expect(got.map((e) => [e.currency, e.impact])).toEqual([["EUR", "medium"], ["USD", "major"]]);
  expect(got[1]).toMatchObject({ at: Date.parse("2026-12-22T13:30:00Z"), forecast: "0.3%" });
  expect(() => forexEvents({ error: "x" })).toThrow();
});

it("warns only of major US news that falls while the order waits", () => {
  const now = Date.parse("2026-12-22T13:00:00Z");
  const e = (min, o) => ({ at: now + min * 60_000, currency: "USD", impact: "major", title: `in ${min}`, ...o });
  const until = now / 1000 + 3600;
  expect(newsFor([e(10, { currency: "EUR" }), e(20, { impact: "medium" }), e(30)], until, now)?.title).toBe("in 30");
  expect(newsFor([e(90)], until, now)).toBeNull();
  expect(newsFor([e(90)], null, now)?.title).toBe("in 90");
  expect(newsFor([e(-10)], until, now)?.title).toBe("in -10");
  expect(newsFor([e(-30)], until, now)).toBeNull();
});
