import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NotificationHub } from "./NotificationHub";
import { engineStore } from "@/lib/alerts/serverEngine";
// @ts-expect-error plain JavaScript without types
import { DEFAULT_HUB, mergeHub, validateHub } from "../../../server/engine/hub.mjs";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

describe("NotificationHub", () => {
  let hub = mergeHub(DEFAULT_HUB);
  const scanners = {
    r1r3: true,
    fire: false,
    level: "r2",
    require: false,
    symbols: 204,
    lastScanAt: null,
    lastError: null,
  };
  const posts: Array<[string, Record<string, unknown>]> = [];

  beforeEach(() => {
    hub = mergeHub(DEFAULT_HUB);
    posts.length = 0;
    engineStore.resetForTests();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        const route = url.split("/engine/")[1];
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          posts.push([route, body]);
          if (route === "hub") hub = validateHub(body, hub); // the proxy's own check
        }
        const data = {
          enabled: true,
          scanners,
          hub,
          telegram: { configured: false },
          webhook: { configured: false, enabled: false, host: null },
        };
        return new Response(JSON.stringify({ data }));
      }),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it("gives each scanner its own start, interval and messages", async () => {
    render(<NotificationHub onSetUp={() => undefined} />);
    const fire = await screen.findByRole("region", { name: "Fire and Forget" });
    const start = within(fire).getByLabelText("Fire and Forget: start time");
    expect(start).toHaveValue("10:15");
    expect(
      within(screen.getByRole("region", { name: "R1 to R3 breakout" })).getByLabelText("R1 to R3 breakout: start time"),
    ).toHaveValue("09:30");

    fireEvent.change(start, { target: { value: "10:45" } });
    fireEvent.blur(start);
    await waitFor(() => expect(posts).toContainEqual(["hub", { scans: { fire: { startAt: "10:45" } } }]));
    await waitFor(() => expect(screen.getByLabelText("Fire and Forget: start time")).toHaveValue("10:45"));

    fireEvent.click(screen.getByLabelText("R1 to R3 breakout, New signals on Telegram"));
    await waitFor(() => expect(hub.types.r1r3_signals.telegram).toBe(false));
    expect(hub.types.fire_signals.telegram).toBe(true);

    await waitFor(() => expect(screen.getByLabelText("Chart pictures")).toBeEnabled());
    fireEvent.click(screen.getByLabelText("Chart pictures"));
    await waitFor(() => expect(hub.pictures).toBe(true));

    await waitFor(() => expect(within(fire).getByLabelText("Off")).toBeEnabled());
    fireEvent.click(within(fire).getByLabelText("Off"));
    await waitFor(() => expect(posts.at(-1)).toMatchObject(["scanners", { r1r3: true, fire: true }]));
  });
});
