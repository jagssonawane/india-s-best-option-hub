/** Search, and "All | Favourites", shared by both forex pages. Favourites stay in this browser. */
import { useSyncExternalStore } from "react";
import { Search, Star } from "lucide-react";
import { Segmented } from "@/components/strategy/Segmented";
import { Input } from "@/components/ui/input";
import { touchHitArea } from "@/components/ui/touch-target";
import { cn } from "@/lib/utils";

const KEY = "mc_fx_favourites_v1";
const listeners = new Set<() => void>();
let cached: { raw: string | null; list: string[] } = { raw: null, list: [] };

function read(): string[] {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
    if (raw !== cached.raw) {
      const v: unknown = raw ? JSON.parse(raw) : [];
      cached = { raw, list: Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [] };
    }
  } catch {
    cached = { raw, list: [] };
  }
  return cached.list;
}
function toggle(sym: string) {
  const now = read();
  const next = now.includes(sym) ? now.filter((s) => s !== sym) : [...now, sym];
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* blocked storage */
  }
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  window.addEventListener("storage", l);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", l);
  };
};
export const useFavourites = () => useSyncExternalStore(subscribe, read, read);

export interface FxFilter {
  text: string;
  only: "all" | "fav";
}
export const NO_FILTER: FxFilter = { text: "", only: "all" };

/** "eur usd", "EUR/USD" and "gold" all find their pair. */
export function matches(p: { sym: string; group: string }, f: FxFilter, favourites: readonly string[]): boolean {
  if (f.only === "fav" && !favourites.includes(p.sym)) return false;
  const words = f.text.toUpperCase().replace(/GOLD/g, "XAU").replace(/SILVER/g, "XAG").split(/[\s/]+/).filter(Boolean);
  return words.every((w) => p.sym.includes(w) || p.group.toUpperCase().includes(w));
}

export function FxPick({ value, onChange }: { value: FxFilter; onChange: (f: FxFilter) => void }) {
  const n = useFavourites().length;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 sm:max-w-72">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input type="search" aria-label="Search pairs" placeholder="Search: EUR, gold, exotic…" className="pl-9" value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} />
      </div>
      <Segmented
        ariaLabel="Which pairs"
        size="md"
        value={value.only}
        onChange={(only) => onChange({ ...value, only })}
        options={[
          { value: "all", label: "All" },
          { value: "fav", label: `Favourites (${n})` },
        ]}
      />
    </div>
  );
}

export function FavStar({ sym }: { sym: string }) {
  const on = useFavourites().includes(sym);
  return (
    <button type="button" aria-pressed={on} aria-label={`${sym} favourite`} title={on ? "Remove from favourites" : "Add to favourites"} onClick={() => toggle(sym)} className={cn(touchHitArea, "rounded-chip align-middle focus-visible:shadow-focus focus-visible:outline-none", on ? "text-warning" : "text-muted-foreground hover:text-foreground")}>
      <Star className={cn("h-4 w-4", on && "fill-current")} aria-hidden="true" />
    </button>
  );
}
