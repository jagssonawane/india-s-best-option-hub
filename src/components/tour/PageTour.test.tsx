import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PageHeader } from "@/components/PageHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isTypingTarget as blocksOrderKeys } from "@/features/one-cliq/lib/isTypingTarget";
import { findTarget, placeCard } from "./tourDom";

const step = { title: "", purpose: "", helps: "" };

function Journal() {
  const [tab, setTab] = useState("log");
  return (
    <main>
      <PageHeader title="Trade journal" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="edge">Edge</TabsTrigger>
          <TabsTrigger value="log">Trade log (50)</TabsTrigger>
        </TabsList>
        <TabsContent value="edge">by setup</TabsContent>
        <TabsContent value="log">all trades</TabsContent>
      </Tabs>
    </main>
  );
}

describe("PageTour", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    // Not in jsdom.
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("starts on a click, opens the tab of a step, keeps the page's keys quiet and puts the tab back", async () => {
    const pageKeys = vi.fn();
    window.addEventListener("keydown", pageKeys);
    render(<Journal />, { wrapper: ({ children }) => <MemoryRouter initialEntries={["/journal"]}>{children}</MemoryRouter> });
    expect(screen.queryByRole("dialog")).toBeNull();

    const button = screen.getByRole("button", { name: "Tour" });
    button.focus();
    fireEvent.click(button);
    const card = await screen.findByRole("dialog", { name: "Trade journal" });
    expect(card).toHaveTextContent("Step 1 of 5");
    // 1Cliq sends orders on arrow keys: its own guard must see the tour as an open dialog.
    expect(blocksOrderKeys(document.body)).toBe(true);
    expect(card).toHaveTextContent("How it helps");
    expect(screen.getByRole("link", { name: "Paper trading" })).toHaveAttribute("href", "/paper-trading");

    fireEvent.keyDown(card, { key: "ArrowRight" });
    expect(await screen.findByRole("dialog", { name: "Edge" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("by setup")).toBeInTheDocument());
    expect(pageKeys).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "End tour" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(blocksOrderKeys(document.body)).toBe(false);
    expect(screen.getByText("all trades")).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
    window.removeEventListener("keydown", pageKeys);
  });

  it("finds a section by its label, by its heading or by a selector", () => {
    document.body.innerHTML = `<main>
      <header data-page-header><h1>Page</h1></header>
      <div id="grid"><div id="a"><div><h2>OI heatmap <small>new</small></h2></div><p>cells</p></div><div id="b"><h2>ATM zone</h2></div></div>
      <div><h2 id="d">Flat</h2><div id="e">chart</div><h2>Next</h2><p>other</p></div>
      <div id="c" aria-labelledby="t"><h2 id="t">TCS against NIFTY 50</h2></div>
    </main>`;
    const main = document.querySelector("main")!;
    const id = (at: string) => findTarget({ ...step, at }, main)?.map((el) => el.id).join();
    expect(id("oi heatmap")).toBe("a");
    expect(id("ATM")).toBe("b");
    expect(id("*against NIFTY")).toBe("c");
    expect(id("#t")).toBe("c");
    expect(id("Flat")).toBe("d,e");
    expect(id("Not here")).toBeUndefined();
    expect(findTarget({ ...step, tab: "Gone" }, main)).toBeNull();
  });

  it("places the card beside the section and always on the screen", () => {
    const card = { width: 360, height: 300 };
    const view = { width: 1440, height: 900 };
    expect(placeCard({ top: 80, left: 300, width: 500, height: 200 }, card, view)).toEqual({ left: 300, top: 292 });
    expect(placeCard({ top: 500, left: 1300, width: 130, height: 300 }, card, view)).toEqual({ left: 1068, top: 188 });
    expect(placeCard({ top: 60, left: 300, width: 500, height: 830 }, card, view)).toEqual({ left: 812, top: 60 });
    expect(placeCard({ top: 60, left: 20, width: 1400, height: 830 }, card, view)).toEqual({ left: 1068, top: 588 });
    expect(placeCard(null, card, view)).toEqual({ left: 540, top: 300 });
  });
});
