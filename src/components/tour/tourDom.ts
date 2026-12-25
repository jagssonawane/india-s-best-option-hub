/** Finding, opening and placing: the parts of the guided tour that touch the page, without React. */
import type { TourStep } from "@/content/tours";

const HEADINGS = 'h1,h2,h3,h4,legend,[role="heading"]';
/** 1 to 4; a form group's legend counts as a section of its own. */
const level = (el: Element) => Number(el.getAttribute("aria-level") ?? el.tagName.match(/^H(\d)$/)?.[1] ?? 0);
const text = (el: Element) => (el.textContent ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const visible = (el: Element) => (el as HTMLElement & { checkVisibility?: () => boolean }).checkVisibility?.() ?? true;
const starts = (els: Iterable<Element>, want: string) => {
  const seen = [...els].filter(visible);
  return seen.find((el) => text(el) === want) ?? seen.find((el) => text(el).startsWith(want));
};

/** A title row above its chart, lower than this many pixels, is not the section yet. */
const TITLE_ROW = 130;

/** The block a heading names: its labelled section, or the largest box that holds no other section's heading. */
function sectionOf(heading: Element, root: Element): Element[] {
  const labelled = heading.id ? root.querySelector(`[aria-labelledby~="${CSS.escape(heading.id)}"]`) : null;
  if (labelled) return [labelled];
  const holdsOther = (el: Element) =>
    el.matches(HEADINGS) || [...el.querySelectorAll(`${HEADINGS},[data-page-header]`)].some((h) => h !== heading && level(h) <= level(heading));
  let box = heading;
  for (let up = box.parentElement; up && up !== root; up = up.parentElement) {
    if (holdsOther(up)) break;
    box = up;
    if (up.matches("section,article,fieldset")) break;
  }
  const parts = [box];
  if (box.getBoundingClientRect().height < TITLE_ROW) {
    for (let next = box.nextElementSibling; next && !holdsOther(next); next = next.nextElementSibling) parts.push(next);
  }
  return parts;
}

export function findTab(step: Pick<TourStep, "tab">, root: Element): HTMLElement | undefined {
  return step.tab ? (starts(root.querySelectorAll('[role="tab"]'), step.tab.replace(/\s+/g, " ").trim().toLowerCase()) as HTMLElement | undefined) : undefined;
}

export const isOpen = (tab: Element) => tab.getAttribute("aria-selected") === "true";

/** Radix tabs open on mousedown, the app's own on click. */
export function openTab(tab: HTMLElement) {
  if (isOpen(tab)) return;
  tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
  if (!isOpen(tab)) tab.click();
}

/** The section's element, or its title row and the parts under it. Null when it is not on the page. */
export function findTarget(step: TourStep, root: Element): Element[] | null {
  const tab = findTab(step, root);
  if (step.tab && !tab) return null;
  if (tab && !step.at) {
    const panel = document.getElementById(tab.getAttribute("aria-controls") ?? "");
    return [panel && visible(panel) ? panel : tab];
  }
  const at = step.at ?? step.title;
  if (/^[.#[]/.test(at)) {
    const el = [...root.querySelectorAll(at)].find(visible);
    return el ? (el.matches(HEADINGS) ? sectionOf(el, root) : [el]) : null;
  }
  const headings = root.querySelectorAll(HEADINGS);
  const want = at.replace(/^\*/, "").toLowerCase();
  const heading = at.startsWith("*") ? [...headings].find((h) => visible(h) && text(h).includes(want)) : starts(headings, want);
  return heading ? sectionOf(heading, root) : null;
}

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** The box around all parts, in the window. */
export function boundsOf(parts: Element[]) {
  const all = parts.map((el) => el.getBoundingClientRect()).filter((r) => r.width && r.height);
  const top = Math.min(...all.map((r) => r.top));
  const left = Math.min(...all.map((r) => r.left));
  const right = Math.max(...all.map((r) => r.right));
  const bottom = Math.max(...all.map((r) => r.bottom));
  return all.length ? { top, left, right, bottom } : { top: 0, left: 0, right: 0, bottom: 0 };
}

const GAP = 12;
const EDGE = 12;

/** Where the card goes: under, over, right or left of the section, else the bottom right corner on top of it. */
export function placeCard(at: Box | null, card: { width: number; height: number }, view: { width: number; height: number }) {
  const clamp = (v: number, size: number, max: number) => Math.max(EDGE, Math.min(v, max - size - EDGE));
  if (!at) return { left: clamp((view.width - card.width) / 2, card.width, view.width), top: clamp((view.height - card.height) / 2, card.height, view.height) };
  const right = at.left + at.width;
  const bottom = at.top + at.height;
  const left = clamp(at.left, card.width, view.width);
  const top = clamp(at.top, card.height, view.height);
  if (bottom + GAP + card.height + EDGE <= view.height) return { left, top: Math.max(EDGE, bottom + GAP) };
  if (at.top - GAP - card.height >= EDGE) return { left, top: at.top - GAP - card.height };
  if (right + GAP + card.width + EDGE <= view.width) return { left: right + GAP, top };
  if (at.left - GAP - card.width >= EDGE) return { left: at.left - GAP - card.width, top };
  return { left: clamp(view.width, card.width, view.width), top: clamp(view.height, card.height, view.height) };
}
