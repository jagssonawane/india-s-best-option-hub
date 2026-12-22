/** Pieces shared by the stock scanner, intraday scanner and sector rotation pages. */
import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { TableHead } from "@/components/ui/table";
import { touchHitArea } from "@/components/ui/touch-target";
import { cn } from "@/lib/utils";
import { PANEL, type Sort } from "./format";

export function LoadProgress({ done, total, label }: { done: number; total: number; label: string }) {
  return (
    <div className={cn(PANEL, "space-y-2 p-3")} aria-busy="true">
      <p className="flex items-center gap-2 text-body-sm font-semibold" role="status">
        <RefreshCw
          className="h-4 w-4 shrink-0 animate-spin text-primary-ink motion-reduce:animate-none"
          aria-hidden="true"
        />
        {label}
        {total > 0 ? (
          <span className="font-num font-normal tabular-nums text-muted-foreground">
            {done} of {total}
          </span>
        ) : null}
      </p>
      <Progress value={total ? (done / total) * 100 : 2} aria-label={label} />
    </div>
  );
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-wash-loss px-3 py-2 text-body-sm text-bearish"
    >
      <p>{error instanceof Error ? error.message : "The candles could not be loaded."}</p>
      <Button size="pill" variant="secondary" onClick={onRetry}>
        <RefreshCw aria-hidden="true" /> Try again
      </Button>
    </div>
  );
}

/** Names the stocks left out, so a short list is never mistaken for the whole market. */
export function MissingNote({ symbols, adjusted = [] }: { symbols: readonly string[]; adjusted?: readonly string[] }) {
  if (!symbols.length && !adjusted.length) return null;
  return (
    <p className="text-body-sm text-muted-foreground">
      {adjusted.length
        ? `Earlier prices scaled for an overnight gap over 30% (demerger, bonus or split): ${adjusted.join(", ")}. `
        : null}
      {symbols.length ? (
        <>
          No candles for {symbols.length} stock{symbols.length === 1 ? "" : "s"}, left out:{" "}
          {symbols.slice(0, 12).join(", ")}
          {symbols.length > 12 ? ` and ${symbols.length - 12} more` : ""}.
        </>
      ) : null}
    </p>
  );
}

export function SortHead<K extends string>({
  id,
  sort,
  onSort,
  title,
  children,
  align = "right",
}: {
  id: K;
  sort: Sort<K>;
  onSort: (s: Sort<K>) => void;
  title?: string;
  children: ReactNode;
  align?: "left" | "right";
}) {
  const active = sort.key === id;
  const Icon = active && !sort.desc ? ChevronUp : ChevronDown;
  return (
    <TableHead
      aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}
      className={cn("px-3", align === "right" && "text-right")}
    >
      <button
        type="button"
        title={title}
        onClick={() => onSort({ key: id, desc: active ? !sort.desc : true })}
        className={cn(
          touchHitArea,
          "inline-flex items-center gap-0.5 rounded-chip uppercase hover:text-foreground focus-visible:shadow-focus focus-visible:outline-none",
          active && "text-foreground",
        )}
      >
        {children}
        <Icon className={cn("h-3 w-3", !active && "opacity-0")} aria-hidden="true" />
      </button>
    </TableHead>
  );
}

export function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: string; hint?: string }) {
  return (
    <div className={cn(PANEL, "min-w-0 p-3")}>
      <dt className="text-body-sm text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 truncate font-num text-lead font-semibold tabular-nums", tone)}>{value}</dd>
      {hint ? <dd className="text-micro normal-case tracking-normal text-muted-foreground">{hint}</dd> : null}
    </div>
  );
}

export const Disclaimer = () => (
  <p className="text-body-sm text-muted-foreground">
    For learning only, not investment advice. Past results do not predict future returns.
  </p>
);
