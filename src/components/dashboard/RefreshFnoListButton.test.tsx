import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/fnoUniverse", () => ({ useFnoUniverse: () => ({ settled: true, asOf: 0 }), refreshFnoList: vi.fn() }));
import { toast } from "sonner";
import { refreshFnoList } from "@/lib/fnoUniverse";
import { RefreshFnoListButton } from "./RefreshFnoListButton";

describe("RefreshFnoListButton", () => {
  it("refreshes and says what changed", async () => {
    vi.mocked(refreshFnoList).mockResolvedValue({ total: 224, added: ["ANGELONE"], removed: ["MRF"], asOf: 1 });
    render(<RefreshFnoListButton />);
    fireEvent.click(screen.getByRole("button", { name: /refresh f&o list/i }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("F&O list updated: 224 indices and stocks", { description: "New: ANGELONE. Removed: MRF." }));
  });

  it("says so when the refresh fails", async () => {
    vi.mocked(refreshFnoList).mockRejectedValue(new Error("No F&O list from the proxy (nse timed out)"));
    render(<RefreshFnoListButton />);
    fireEvent.click(screen.getByRole("button", { name: /refresh f&o list/i }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: /refresh f&o list/i })).toBeEnabled();
  });
});
