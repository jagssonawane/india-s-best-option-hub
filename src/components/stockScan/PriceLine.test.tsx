import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { PriceLine, labelRows } from "./PriceLine";

it("puts a label a row down only when it would cover another one", () => {
  expect(labelRows([0, 65, 196], [53, 53, 53])).toEqual([0, 0, 0]);
  expect(labelRows([0, 90, 100, 196], [53, 53, 53, 53])).toEqual([0, 0, 1, 0]);
  expect(labelRows([90, 95, 100], [53, 53, 53])).toEqual([0, 1, 2]);
});

it("names the price, its change since the signal and the levels in order", () => {
  render(<PriceLine price={106} zero={100} move={6} marks={[{ name: "Entry", price: 100 }, { name: "Target", price: 110 }, { name: "Stop", price: 95 }]} />);
  expect(screen.getByRole("img", { name: "Price 106.00, +6.00%. Stop 95.00, Entry 100.00, Target 110.00" })).toHaveTextContent("106.00+6.00%95.00100.00110.00");
});
