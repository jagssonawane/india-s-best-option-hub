import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { sourceDisplayName } from "@/lib/marketData/sourceName";
import { SourceBadge } from "./SourceBadge";

it("names the broker the chain came from", () => {
  render(<TooltipProvider><SourceBadge source="zerodha" isLive /></TooltipProvider>);
  expect(screen.getByText("Live · Zerodha")).toBeInTheDocument();
  expect(["dhan", "nse", "cache", "unheard-of"].map(sourceDisplayName)).toEqual(["Dhan", "NSE", "Cache", "UNHEARD-OF"]);
});
