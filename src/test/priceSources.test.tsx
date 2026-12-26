import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PriceSourcesCard } from "@/components/broker-settings/PriceSourcesCard";
import { fetchHistorical } from "@/hooks/useChartData";
import { fetchKiteIndices, fetchLiveOptionChain } from "@/lib/marketApi";
import { kiteCliHelp } from "@/lib/marketData/sourceStatus";
import { getPreferences, updatePreferences, type SourcePrefs } from "@/lib/preferences";

const choose = (s: Partial<SourcePrefs>) => updatePreferences((p) => ({ ...p, sources: { live: "auto", delayed: "yahoo", ...s } }));
Element.prototype.scrollIntoView ??= () => undefined; // jsdom has none; the opened list calls it
let asked: string[] = [];
let answer: (url: string) => unknown = () => null;
beforeEach(() => {
  asked = [];
  answer = () => null;
  choose({});
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
    const url = decodeURIComponent(String(input)).replace(/^https?:\/\/[^/]+/, "");
    asked.push(url);
    const body = answer(url);
    return body ? Response.json(body) : Response.json({ error: "none" }, { status: 502 });
  }));
});
const order = () => asked.map((u) => /source=(\w+)/.exec(u)?.[1] ?? /\/api\/(\w+)/.exec(u)?.[1]);

describe("the chosen price sources", () => {
  it("asks chart sources in the chosen order", async () => {
    await fetchHistorical("NIFTY", "1M");
    expect(order()).toEqual(["zerodha", "dhan", "yahoo", "tradingview"]);
    asked = [];
    choose({ live: "kitecli", delayed: "tradingview" });
    await fetchHistorical("NIFTY", "1M");
    expect(order()).toEqual(["kitecli", "zerodha", "dhan", "tradingview", "yahoo"]);
    asked = [];
    await fetchHistorical("NIFTY", "3M"); // daily candles
    expect(order()).not.toContain("kitecli");
    asked = [];
    choose({ live: "dhan" });
    await fetchHistorical("NIFTY", "1M");
    expect(order()).toEqual(["dhan", "zerodha", "yahoo", "tradingview"]);
  });

  it("takes the option chain from the Kite CLI service and names it", async () => {
    choose({ live: "kitecli" });
    answer = (u) =>
      u.includes("endpoint=option-chain") ? { status: "success", data: { last_price: 100, oc: { 100: { ce: { last_price: 5, oi: 1 }, pe: { last_price: 4, oi: 2 } } } } }
      : u.includes("endpoint=expiry-list") ? { status: "success", data: ["2030-01-03"] } : null;
    expect(await fetchLiveOptionChain("NIFTY")).toMatchObject({ source: "kitecli", stale: false, spotPrice: 100, expiry: "2030-01-03" });
    expect(asked.every((u) => u.includes("broker=kitecli"))).toBe(true);
  });

  it("reads index prices with the change from yesterday's close", async () => {
    expect(await fetchKiteIndices()).toBeNull();
    expect(asked).toEqual([]);
    choose({ live: "kitecli" });
    answer = () => ({ data: [{ token: "NSE:NIFTY 50", ltp: 101, open: 100, high: 102, low: 99, close: 100 }, { token: "NSE:INDIA VIX", ltp: 12, open: 12, high: 12, low: 12, close: 10 }] });
    expect(await fetchKiteIndices()).toMatchObject({ source: "kitecli", data: [{ symbol: "NIFTY", change: 1, changePercent: 1 }], vix: { value: 12, changePercent: 20 } });
  });
});

describe("the settings card", () => {
  it("says what to do when Kite is not ready", () => {
    const s = (running: boolean, state: "ready" | "signed-out") => kiteCliHelp({ running, version: null, session: { state, reason: null } })?.command;
    expect(s(false, "ready")).toBe("npm run kite");
    expect(s(true, "signed-out")).toBe("kite auth login");
    expect(s(true, "ready")).toBeUndefined();
  });

  it("saves the choice, tells the engine and shows the sign-in state", async () => {
    answer = (u) => (u.includes("kitecli/status") ? { running: true, version: "0.2.11", session: { state: "signed-out", reason: null } } : u.includes("engine/source") ? { data: {} } : null);
    render(<QueryClientProvider client={new QueryClient()}><PriceSourcesCard /></QueryClientProvider>);
    fireEvent.keyDown(screen.getByRole("combobox", { name: /Live prices/ }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("option", { name: "Zerodha Kite CLI" }));
    await waitFor(() => expect(getPreferences().sources.live).toBe("kitecli"));
    expect(await screen.findByText("kite auth login")).toBeInTheDocument();
    await waitFor(() => expect(asked.some((u) => u.includes("/api/x/engine/source"))).toBe(true));
  });
});
