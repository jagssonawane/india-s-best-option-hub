import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import type { SmLive } from "@/lib/swing/api";
import { DEFAULT_PREFERENCES, __resetPreferencesCache, updatePreferences } from "@/lib/preferences";
import { __resetRememberedToggles } from "@/lib/ui/useRememberedToggle";
import { SmartStage } from "./SmartStage";

const OPEN = new Date("2026-12-29T05:30:00Z"); // Tuesday 11:00 IST
const CLOSED = new Date("2026-12-29T14:00:00Z"); // 19:30 IST
const empty = { meta: {}, indices: {}, stocks: [], sectors: [], bull: [], bear: [] } as unknown as SmLive;
const stage = () => render(<SmartStage d={empty} open={() => undefined} paused={false} />);

beforeAll(installResizeObserver);
beforeEach(() => {
  localStorage.clear();
  __resetPreferencesCache();
  __resetRememberedToggles();
  vi.useFakeTimers({ now: OPEN, toFake: ["Date"] });
  // This device asks for less motion.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
});
afterEach(() => {
  updatePreferences(() => DEFAULT_PREFERENCES);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("moves the lights on a device that asks for less motion, and remembers a pause", () => {
  const frames = vi.spyOn(window, "requestAnimationFrame");
  const first = stage();
  expect(frames).toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Pause the lights" }));
  first.unmount();
  frames.mockClear();
  stage();
  expect(screen.getByRole("button", { name: "Play the lights" })).toBeInTheDocument();
  expect(frames).not.toHaveBeenCalled();
});

it("rests the lights while the market is closed, and Play runs them for this visit only", () => {
  vi.setSystemTime(CLOSED);
  const frames = vi.spyOn(window, "requestAnimationFrame");
  frames.mockClear();
  const first = stage();
  expect(screen.getByText("Market closed: the lights rest")).toBeInTheDocument();
  expect(frames).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Play the lights" }));
  expect(frames).toHaveBeenCalled();
  first.unmount();
  const second = stage();
  expect(screen.getByRole("button", { name: "Play the lights" })).toBeInTheDocument();
  second.unmount();
  vi.setSystemTime(OPEN);
  stage();
  expect(screen.getByRole("button", { name: "Pause the lights" })).toBeInTheDocument();
});

it("keeps the lights still when the app itself is set to reduced motion", () => {
  updatePreferences((p) => ({ ...p, appearance: { ...p.appearance, motion: "reduced" } }));
  stage();
  expect(screen.getByRole("button", { name: "Play the lights" })).toBeInTheDocument();
});
