import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { SESSIONS, sessionHours, sessionSpans } from "./sessions";

const sec = (iso: string) => Date.parse(iso) / 1000;
const candles = (from: string, to: string, step: number) => Array.from({ length: (sec(to) - sec(from)) / step }, (_, i) => ({ time: sec(from) + i * step }));
const seen = (c: { time: number }[]) => sessionSpans(c).map((s) => [s.short, new Date(c[s.from].time * 1000).toISOString().slice(5, 16), new Date(c[s.to].time * 1000).toISOString().slice(5, 16)]);

describe("forex session windows", () => {
  it("covers exactly the candles inside each window, in New York's winter and summer time", () => {
    expect(seen(candles("2026-12-23T00:00:00Z", "2026-12-24T00:00:00Z", 900))).toEqual([
      ["A", "12-23T01:00", "12-23T04:45"],
      ["L", "12-23T07:00", "12-23T09:45"],
      ["NY", "12-23T12:00", "12-23T14:45"],
      ["SB", "12-23T15:00", "12-23T15:45"],
      ["SB", "12-23T19:00", "12-23T19:45"],
    ]);
    expect(seen(candles("2026-07-22T05:00:00Z", "2026-07-22T09:00:00Z", 3600))).toEqual([["L", "07-22T06:00", "07-22T08:00"]]);
  });
  it("leaves out windows without candles and shows a running one up to now", () => {
    expect(seen([...candles("2026-12-18T20:00:00Z", "2026-12-18T22:00:00Z", 900), ...candles("2026-12-20T22:00:00Z", "2026-12-21T02:00:00Z", 900)])).toEqual([["A", "12-21T01:00", "12-21T01:45"]]);
    expect(sessionSpans([])).toEqual([]);
  });
  it("names the hours in Indian time", () => {
    expect(sessionHours(sec("2026-12-23T12:00:00Z"))).toContain("London 12:30–15:30, New York 17:30–20:30");
    expect(sessionHours(sec("2026-07-22T12:00:00Z"))).toContain("London 11:30–14:30");
  });
  it("uses the windows of the playbook's signals", () => {
    const line = /^WINDOWS = \{.*\}/m.exec(readFileSync("services/market-lab/lab/playbook.py", "utf8"))![0];
    const theirs = [...line.matchAll(/\((\d+), (\d+)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(SESSIONS.filter((s) => s.name !== "Asia").map((s) => [s.from, s.to])).toEqual(theirs);
  });
});
