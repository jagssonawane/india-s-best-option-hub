import { describe, expect, it } from "vitest";
import { forexSession, nextForexChange } from "./forexHours.mjs";

const at = (iso) => Date.parse(iso);
describe("forex hours", () => {
  it("follows New York's 17:00 in winter and in summer", () => {
    expect(forexSession(at("2026-12-18T21:59:00Z"))).toBe("open");
    expect(forexSession(at("2026-12-18T22:00:00Z"))).toBe("weekend");
    expect(forexSession(at("2026-12-20T21:59:00Z"))).toBe("weekend");
    expect(forexSession(at("2026-12-20T22:00:00Z"))).toBe("open");
    expect(forexSession(at("2026-07-12T21:00:00Z"))).toBe("open");
    expect(forexSession(at("2026-07-17T21:00:00Z"))).toBe("weekend");
  });
  it("is shut on Christmas and New Year's Day, and says when it opens again", () => {
    expect(forexSession(at("2026-12-25T08:00:00Z"))).toBe("holiday");
    // Christmas 2026 is a Friday, so the weekend follows it.
    expect(new Date(nextForexChange(at("2026-12-25T08:00:00Z"))).toISOString()).toBe("2026-12-27T22:00:00.000Z");
    expect(forexSession(at("2027-01-01T12:00:00Z"))).toBe("holiday");
    expect(new Date(nextForexChange(at("2026-12-23T12:00:00Z"))).toISOString()).toBe("2026-12-24T22:00:00.000Z");
  });
});
