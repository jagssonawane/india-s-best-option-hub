import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useLab } from "@/lib/swing/api";
import { ChartView, type ChartViewProps } from "./ChartView";

vi.mock("@/lib/swing/api", async (original) => ({ ...(await original<object>()), useLab: vi.fn() }));
vi.mock("@/components/chart/useAverages", () => ({ useAverages: () => [] }));
const shown: { tf: string; live: number | null }[] = [];
vi.mock("./SmartChart", () => ({
  SmartChart: ({ data, live }: { data: { tf: string }; live: { time: number } | null }) => {
    shown.push({ tf: data.tf, live: live && live.time });
    return null;
  },
}));

const T = Date.parse("2026-12-30T12:15:00+05:30") / 1000;
const chart = (tf: string, time: number) => ({ sym: "TCS", tf, ltp: 10, prev: 9, read: null, candles: [{ time, open: 10, high: 10, low: 10, close: 10, volume: 1 }] });
const charts: Record<string, unknown> = { "1m": chart("1m", T + 300), "15m": chart("15m", T) };

it("never puts the forming candle of one length on the chart of another", () => {
  const quote = { ltp: 11, prev: 9, time: T + 370 }; // 12:21
  vi.mocked(useLab).mockImplementation(((route: string, params?: { tf?: string }) => ({ data: route === "sm/chart" ? charts[params?.tf ?? ""] : route === "sm/quote" ? quote : undefined, error: null, refetch: vi.fn() })) as never);
  const props: Omit<ChartViewProps, "view"> = { symbol: "TCS", onSymbol: vi.fn(), onView: vi.fn(), title: null, full: false, onFull: vi.fn() };
  const view = (tf: string) => <MemoryRouter><ChartView {...props} view={{ tf }} /></MemoryRouter>;
  const { rerender } = render(view("1m"));
  expect(shown.at(-1)).toEqual({ tf: "1m", live: T + 360 });
  act(() => rerender(view("15m"))); // its candles are in memory already
  const later = shown.filter((s) => s.tf === "15m");
  expect(later.at(-1)?.live).toBe(T);
  expect(later.every((s) => s.live === null || s.live === T)).toBe(true);
});

it("offers the 15-minute cross for a stock, and moves the chart to its candles and back", () => {
  vi.mocked(useLab).mockImplementation(((route: string) => ({ data: route === "lab/swing" ? { list: ["Golden cross"], exits: { time5: "5 days" } } : undefined, error: null, refetch: vi.fn() })) as never);
  const onView = vi.fn();
  const view = (strat?: string) => <MemoryRouter><ChartView symbol="TCS" onSymbol={vi.fn()} onView={onView} title={null} full={false} onFull={vi.fn()} view={{ trades: true, strat }} /></MemoryRouter>;
  const { rerender } = render(view());
  const list = screen.getByLabelText("Strategy whose trades are drawn");
  fireEvent.change(list, { target: { value: "EMA 40/75 cross" } });
  expect(onView).toHaveBeenLastCalledWith({ strat: "EMA 40/75 cross", tf: "15m", exit: undefined });
  rerender(view("EMA 40/75 cross"));
  expect(screen.getByRole("option", { name: "6-ATR trailing stop" })).toBeInTheDocument();
  fireEvent.change(list, { target: { value: "Golden cross" } });
  expect(onView).toHaveBeenLastCalledWith({ strat: "Golden cross", tf: "1d", exit: undefined });
});
