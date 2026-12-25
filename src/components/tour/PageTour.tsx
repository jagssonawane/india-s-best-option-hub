import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { TOURS } from "@/content/tours";
import { findRoute } from "@/lib/routes";
import { cn } from "@/lib/utils";
import { boundsOf, findTab, findTarget, isOpen, openTab, placeCard, type Box } from "./tourDom";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const pageRoot = () => document.querySelector("main") ?? document.body;
/** Space around the section inside the spotlight. */
const PAD = 6;
/** How long a section may take to appear; one in a tab first has to open. */
const LOAD_MS = 1500;
const TAB_MS = 5000;

/** Bottom edge of the floating toolbar, which covers the top of the page. */
const toolbarEdge = (main: Element) => parseFloat(getComputedStyle(main).getPropertyValue("--shell-top")) || 64;

function scrollTo(main: Element, parts: Element[]) {
  // Side panels scroll on their own.
  parts[0].scrollIntoView({ block: "nearest" });
  const top = toolbarEdge(main) + PAD;
  const room = window.innerHeight - top;
  const box = boundsOf(parts);
  // A small section sits a little lower, so the card fits around it; phones keep the bottom for the card.
  const offset = window.innerWidth >= 640 && box.bottom - box.top < room * 0.4 ? room * 0.15 : 0;
  main.scrollTop += box.top - top - offset;
}

/** The section's element, its tab opened and its lazy content scrolled into being. Null when the page has none now. */
async function reveal(find: () => Element[] | null, main: Element, patience: number, stopped: () => boolean): Promise<Element[] | null> {
  let el = find();
  for (const end = Date.now() + patience; !el && !stopped() && Date.now() < end; el = find()) await wait(100);
  // Some sections are drawn only when scrolled near.
  for (let y = 0; !el && !stopped() && y <= main.scrollHeight; y += main.clientHeight || Infinity) {
    main.scrollTop = y;
    await wait(120);
    el = find();
  }
  return el;
}

function Links({ paths, onLeave }: { paths: readonly string[]; onLeave: () => void }) {
  return paths.map((path, i) => (
    <span key={path}>
      {i ? ", " : null}
      <Link to={path} onClick={onLeave} className="rounded-control text-primary-ink underline-offset-2 hover:underline focus-visible:shadow-focus focus-visible:outline-none">
        {findRoute(path)?.title}
      </Link>
    </span>
  ));
}

export default function PageTour({ id, onClose }: { id: string; onClose: () => void }) {
  const tour = TOURS[id];
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [state, setState] = useState<"looking" | "found" | "missing">("looking");
  const [place, setPlace] = useState<CSSProperties>();
  const card = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  /** The label of the open tab by its list's first tab (lists may be drawn anew), and the scroll position: put back at the end. */
  const before = useRef<{ tabs: Map<string, string>; scroll: number }>();
  const step = tour.steps[index];

  const close = useCallback(() => {
    before.current?.tabs.forEach((label) => {
      const tab = findTab({ tab: label }, pageRoot());
      if (tab) openTab(tab);
    });
    pageRoot().scrollTop = before.current?.scroll ?? 0;
    onClose();
  }, [onClose]);

  useEffect(() => {
    const main = pageRoot();
    before.current ??= { tabs: new Map(), scroll: main.scrollTop };
    const { tabs } = before.current;
    let stopped = false;
    let frame = 0;
    let shown = "";
    let clicked = false;
    const find = () => {
      const tab = findTab(step, main);
      if (tab && !isOpen(tab)) {
        // Once: tabs kept in the address open at low priority, and each new click would start that over.
        if (clicked) return null;
        clicked = true;
        const list = tab.closest('[role="tablist"]');
        const key = list?.querySelector('[role="tab"]')?.textContent ?? "";
        const open = list?.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
        if (open && !tabs.has(key)) tabs.set(key, open);
        openTab(tab);
        return null;
      }
      return findTarget(step, main);
    };
    setState("looking");
    // A slow section: stop pointing at the previous one.
    const slow = setTimeout(() => setBox(null), 400);
    void reveal(find, main, step.tab ? TAB_MS : LOAD_MS, () => stopped).then((found) => {
      if (stopped) return;
      clearTimeout(slow);
      setState(found ? "found" : "missing");
      setBox(null);
      if (!found) return;
      let parts = found;
      scrollTo(main, parts);
      // Pages with live data move and redraw their sections: follow the element every frame.
      const follow = () => {
        if (parts.some((el) => !el.isConnected)) parts = findTarget(step, main) ?? parts;
        const r = boundsOf(parts);
        const top = Math.max(r.top - PAD, PAD);
        const left = Math.max(r.left - PAD, PAD);
        const next = {
          top,
          left,
          width: Math.max(0, Math.min(r.right + PAD, window.innerWidth - PAD) - left),
          height: Math.max(0, Math.min(r.bottom + PAD, window.innerHeight - PAD) - top),
        };
        const now = Object.values(next).map(Math.round).join();
        if (now !== shown) setBox(next);
        shown = now;
        frame = requestAnimationFrame(follow);
      };
      follow();
    });
    return () => {
      stopped = true;
      clearTimeout(slow);
      cancelAnimationFrame(frame);
    };
  }, [step]);

  useLayoutEffect(() => {
    const put = () => {
      const el = card.current;
      // Phones: a sheet at the bottom, from the class names.
      if (!el || window.innerWidth < 640) return setPlace(undefined);
      setPlace(placeCard(box, { width: el.offsetWidth, height: el.offsetHeight }, { width: window.innerWidth, height: window.innerHeight }));
    };
    put();
    window.addEventListener("resize", put);
    return () => window.removeEventListener("resize", put);
  }, [box, index, state]);

  const last = index === tour.steps.length - 1;
  const go = (by: number) => setIndex((i) => Math.max(0, Math.min(tour.steps.length - 1, i + by)));

  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className={cn("fixed inset-0 z-50", !box && "bg-[hsl(var(--material-sheet-scrim))]")} />
        {box ? (
          <div
            aria-hidden="true"
            data-tour-spot=""
            className="pointer-events-none fixed z-50 rounded-card transition-all duration-base motion-reduce:transition-none [box-shadow:0_0_0_2px_hsl(var(--primary)),0_0_0_200vmax_hsl(var(--material-sheet-scrim)),0_0_0_200vmax_hsl(var(--material-sheet-scrim))] dark:[box-shadow:0_0_0_2px_hsl(var(--primary)),0_0_0_200vmax_hsl(var(--material-sheet-scrim))]"
            style={{ ...box }}
          />
        ) : null}
        <Dialog.Content
          ref={card}
          data-tour-state={state}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            next.current?.focus();
          }}
          onCloseAutoFocus={() => document.querySelector<HTMLElement>("[data-tour-button]")?.focus()}
          // A stray click beside the card must not end the tour.
          onInteractOutside={(e) => e.preventDefault()}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") go(1);
            if (e.key === "ArrowLeft") go(-1);
            // The page's own shortcuts stay quiet meanwhile.
            e.stopPropagation();
          }}
          style={place}
          // Above the spotlight, which is added to the page later.
          className="fixed z-[51] flex max-h-[calc(100dvh-24px)] w-[360px] flex-col gap-3 overflow-y-auto rounded-panel border border-separator bg-popover p-4 text-popover-foreground shadow-float outline-none max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[55dvh] max-sm:w-full max-sm:rounded-b-none max-sm:pb-[max(16px,env(safe-area-inset-bottom))]"
        >
          <div aria-live="polite" className="space-y-2 text-body-sm">
            <p className="text-label text-muted-foreground">
              Step {index + 1} of {tour.steps.length}
            </p>
            <Dialog.Title className="text-headline text-foreground">{step.title}</Dialog.Title>
            <Dialog.Description className="text-foreground">{step.purpose}</Dialog.Description>
            <dl className="space-y-2 [&_dt]:text-label [&_dt]:text-muted-foreground">
              <div>
                <dt>How it helps</dt>
                <dd>{step.helps}</dd>
              </div>
              <div>
                <dt>Who it is for</dt>
                <dd>{step.who ?? tour.who}</dd>
              </div>
              <div>
                <dt>Read it together with</dt>
                <dd>
                  <Links paths={step.with ?? tour.with} onLeave={onClose} />
                </dd>
              </div>
            </dl>
            {state === "missing" ? <p className="text-muted-foreground">Not on the page right now. It appears when its data or view is there.</p> : null}
          </div>
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" size="sm" onClick={close}>
              End tour
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => go(-1)} disabled={index === 0}>
                Back
              </Button>
              <Button ref={next} size="sm" onClick={() => (last ? close() : go(1))}>
                {last ? "Done" : "Next"}
              </Button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
