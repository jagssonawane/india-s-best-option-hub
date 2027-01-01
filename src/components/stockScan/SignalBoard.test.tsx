import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { IntradayRow } from "../../../server/engine/shared/intradayScan.mjs";
import { SignalBoard, levelsOf, spread } from "./SignalBoard";

const row = (symbol: string, over: Partial<IntradayRow> = {}): IntradayRow => ({
  scanner: "r1r3", symbol, day: "2027-01-01", side: "BUY", status: "watching", note: `${symbol} note`, prevClose: 100,
  levels: { p: 100, r1: 102, r2: 104, r3: 108, s1: 98, s2: 96, s3: 92 }, firstClose: 103, triggeredAt: null, triggeredPrice: null,
  signalAt: null, entry: null, stop: null, exit: null, endedAt: null, partial: null, partialAt: null, best: null, checks: null,
  last: 103, vwap: 102, resultPct: null, money: null, ...over,
});
const open = row("MCX", { status: "signal", signalAt: 615, entry: 105, stop: 103.5, last: 106, resultPct: 0.95, checks: { sector: [true, "Up 2%"], trend: [null, "Fewer than 20 daily candles"], room: [false, "A 10-day high of 107.00 is under R3"] } });

function show() {
  const onReview = vi.fn();
  render(
    <MemoryRouter>
      <SignalBoard rows={[row("DMART"), row("UPL", { status: "stopped", entry: 104.5, signalAt: 600, endedAt: 640, exit: 101.25 }), open]} barsOf={() => []} onChart={vi.fn()} onReview={onReview} />
    </MemoryRouter>,
  );
  return onReview;
}

describe("SignalBoard", () => {
  it("puts open signals first and shows the first one's numbers and check reasons", () => {
    show();
    expect(screen.getAllByRole("list")[0]).toHaveTextContent("MCX");
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Open signals 1", "Waiting for a signal 1", "Finished 1", "MCX Signal"]);
    const detail = screen.getByRole("region", { name: "MCX in detail" });
    expect(detail).toHaveTextContent("105.00");
    expect(within(detail).getByRole("list", { name: "Checks" })).toHaveTextContent("Failed: Room to R3. A 10-day high of 107.00 is under R3");
  });

  it("shows another stock when it is picked, and reviews that one", () => {
    const onReview = show();
    fireEvent.click(screen.getByRole("button", { name: /DMART/ }));
    expect(screen.getByRole("region", { name: "DMART in detail" })).toHaveTextContent("DMART note");
    fireEvent.click(screen.getByRole("button", { name: "Review with AI" }));
    expect(onReview).toHaveBeenCalledWith("DMART");
  });

  it("gives a finished trade its exit price, not the last one", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /UPL/ }));
    expect(screen.getByRole("region", { name: "UPL in detail" })).toHaveTextContent("Exit price101.25");
  });

  it("orders the levels by price and keeps their labels apart inside the chart", () => {
    expect(levelsOf(open).map((l) => l.label)).toEqual(["R3", "Entry", "R2", "Stop"]);
    expect(spread([10, 12, 50], 14, 100)).toEqual([10, 24, 50]);
    expect(spread([90, 95, 99], 14, 100)).toEqual([72, 86, 100]);
  });
});
