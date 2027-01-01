/** The few numbers a page or tab is about, in one row without boxes. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface Figure {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: string;
}

export const Figures = ({ items, className }: { items: readonly Figure[]; className?: string }) => (
  <dl className={cn("grid grid-cols-2 gap-x-8 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-12", className)}>
    {items.map((f) => (
      <div key={f.label} className="min-w-0 sm:max-w-72">
        <dt className="text-body-sm text-muted-foreground">{f.label}</dt>
        <dd className={cn("font-num text-title tabular-nums", f.tone)}>{f.value}</dd>
        {f.hint ? <dd className="text-body-sm text-muted-foreground">{f.hint}</dd> : null}
      </div>
    ))}
  </dl>
);
