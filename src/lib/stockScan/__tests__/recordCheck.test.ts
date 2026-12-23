import { describe, expect, it } from "vitest";
import type { IntradayRow } from "../../../../server/engine/shared/intradayScan.mjs";
import { checkAgainstRecord } from "../recordCheck";

const row = (symbol: string, entry: number | null, net = 0, day = "2026-12-21", signalAt = 600) =>
  ({ symbol, day, entry, signalAt: entry === null ? null : signalAt, money: { net } }) as unknown as IntradayRow;
const seen = (r: IntradayRow, latest = r) => ({
  row: latest,
  first: r,
  seenAt: Date.parse("2026-12-21T10:16:00+05:30"),
});

describe("checkAgainstRecord", () => {
  it("compares the first live signal with the replay, on complete days only", () => {
    const records = {
      days: [
        { day: "2026-12-21", complete: true },
        { day: "2026-12-22", complete: false },
      ],
      rows: [
        seen(row("SAME", 100, 50)),
        seen(row("MOVED", 100, 10)),
        seen(row("GONE", 100), row("GONE", null)),
        seen(row("PARTDAY", 100, 999, "2026-12-22")),
        { row: row("QUIET", null), first: null, seenAt: null },
      ],
    };
    const replay = [
      row("SAME", 100.05, 48),
      row("MOVED", 103, -5),
      row("NEW", 100, 7),
      row("PARTDAY", 90, 9, "2026-12-22"),
      row("QUIET", null),
    ];
    const c = checkAgainstRecord(records, replay);
    expect(c).toMatchObject({ days: 1, same: 1, liveNet: 60, replayNet: 50, delay: 16 });
    expect([c.changed, c.onlyLive, c.onlyReplay].map((l) => l.map((r) => r.symbol))).toEqual([
      ["MOVED"],
      ["GONE"],
      ["NEW"],
    ]);
  });
});
