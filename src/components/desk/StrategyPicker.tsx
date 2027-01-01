/** Choosing swing strategies from a list that shows each one's record, best first. */
import { Check, ChevronDown } from "lucide-react";
import { num, pct } from "@/components/stockScan/format";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ScreenStrategy } from "@/lib/desk/api";
import { cn } from "@/lib/utils";

const GROUPS: [string, (s: ScreenStrategy) => boolean][] = [
  ["Beat owning every stock", (s) => s.kind !== "own" && s.edge !== null],
  ["Your own", (s) => s.kind === "own"],
  ["No edge over owning every stock", (s) => s.kind !== "own" && s.edge === null],
];

export function StrategyPicker({ strategies, chosen, onChange, all }: { strategies: readonly ScreenStrategy[]; chosen: readonly string[]; onChange: (names: string[]) => void; /** What the button says when none is chosen. */ all: string }) {
  const sorted = [...strategies].sort((a, b) => (b.edge ?? -99) - (a.edge ?? -99) || b.now - a.now);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">
          {chosen.length === 0 ? all : chosen.length === 1 ? chosen[0] : `${chosen.length} strategies`}
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" aria-label="Strategies" className="max-h-[60vh] w-[min(92vw,26rem)] overflow-y-auto p-2">
        <div className="flex items-baseline justify-between gap-3 px-2 pb-1 text-body-sm text-muted-foreground">
          <p>Pick any, or none for all. Number: stocks where it fired.</p>
          {chosen.length ? (
            <Button variant="link" size="sm" className="h-auto p-0" onClick={() => onChange([])}>
              Clear
            </Button>
          ) : null}
        </div>
        {GROUPS.map(([title, has]) => {
          const mine = sorted.filter(has);
          return mine.length ? (
            <section key={title} aria-label={title} className="pt-2">
              <h3 className="px-2 pb-1 text-body-sm text-muted-foreground">{title}</h3>
              <ul>
                {mine.map((s) => {
                  const on = chosen.includes(s.name);
                  return (
                    <li key={s.name}>
                      <button
                        type="button"
                        aria-pressed={on}
                        onClick={() => onChange(on ? chosen.filter((x) => x !== s.name) : [...chosen, s.name])}
                        className="grid w-full grid-cols-[1rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-md px-2 py-1.5 text-left text-body transition-colors duration-fast hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none"
                      >
                        <Check className={cn("size-4", !on && "invisible")} aria-hidden="true" />
                        <span className={cn(on && "font-medium")}>{s.name}</span>
                        <span className="text-right font-num tabular-nums">{s.now}</span>
                        <span className="col-start-2 text-body-sm text-muted-foreground">{s.kind === "own" ? "not in the 5-year test" : `${num(s.win, 0)}% won, ${pct(s.net)} a trade`}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null;
        })}
      </PopoverContent>
    </Popover>
  );
}
