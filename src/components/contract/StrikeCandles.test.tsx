import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { fetchBrokerProxy } from "@/lib/marketApi";
import { StrikeCandles } from "./StrikeCandles";

vi.mock("@/lib/marketApi", () => ({ preferredKite: () => null, fetchBrokerProxy: vi.fn() }));
vi.mock("@/components/swing/SmartChart", () => ({ SmartChart: ({ data }: { data: { candles: unknown[]; tf: string } }) => <p>{`${data.candles.length} candles of ${data.tf}`}</p> }));

const k = { symbol: "NIFTY", expiry: "2027-01-05", strike: 25200, type: "CE" as const };
const list = [{ token: "1", exchange: "NFO", strike: 25200, optionType: "PE" }, { token: "2", exchange: "NFO", strike: 25200, optionType: "CE" }];
const show = () => render(<QueryClientProvider client={new QueryClient()}><StrikeCandles k={k} /></QueryClientProvider>);
const asked = () => vi.mocked(fetchBrokerProxy).mock.calls.filter((c) => c[1] === "historical");

it("asks Zerodha once for the strike that was opened, and again only for another candle size", async () => {
  vi.mocked(fetchBrokerProxy).mockImplementation(async (_b, endpoint) => ({ data: endpoint === "instruments" ? list : [{ time: 1798778400, open: 1, high: 2, low: 1, close: 2, volume: 5 }] }));
  show();
  expect(await screen.findByText("1 candles of 5m")).toBeInTheDocument();
  expect(asked()).toHaveLength(1);
  expect(asked()[0]).toMatchObject([{ brokerId: "kitecli" }, "historical", { token: "2", exchange: "NFO", interval: "5m" }]);
  window.dispatchEvent(new Event("focus"));
  fireEvent.click(screen.getByRole("radio", { name: "1D" }));
  expect(await screen.findByText("1 candles of 1d")).toBeInTheDocument();
  expect(asked()).toHaveLength(2);
});

it("says why there is no chart when the login has ended", async () => {
  vi.mocked(fetchBrokerProxy).mockRejectedValue(new Error("Not signed in, or the session has ended"));
  show();
  await waitFor(() => expect(screen.getByText("Zerodha gave no candles")).toBeInTheDocument());
  expect(screen.getByText(/session has ended.*kite auth login/)).toBeInTheDocument();
});
