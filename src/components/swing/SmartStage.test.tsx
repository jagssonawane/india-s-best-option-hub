import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { installResizeObserver } from "@/components/positions/testUtils";
import type { SmLive } from "@/lib/swing/api";
import { DEFAULT_PREFERENCES, __resetPreferencesCache, updatePreferences } from "@/lib/preferences";
import { __resetRememberedToggles } from "@/lib/ui/useRememberedToggle";
import { SmartStage } from "./SmartStage";

const empty = { meta: {}, indices: {}, stocks: [], sectors: [], bull: [], bear: [] } as unknown as SmLive;
const stage = () => render(<SmartStage d={empty} open={() => undefined} paused={false} />);

beforeAll(installResizeObserver);
beforeEach(() => {
  localStorage.clear();
  __resetPreferencesCache();
  __resetRememberedToggles();
  // This device asks for less motion.
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
});
afterEach(() => {
  updatePreferences(() => DEFAULT_PREFERENCES);
  vi.unstubAllGlobals();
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

it("keeps the lights still when the app itself is set to reduced motion", () => {
  updatePreferences((p) => ({ ...p, appearance: { ...p.appearance, motion: "reduced" } }));
  stage();
  expect(screen.getByRole("button", { name: "Play the lights" })).toBeInTheDocument();
});
