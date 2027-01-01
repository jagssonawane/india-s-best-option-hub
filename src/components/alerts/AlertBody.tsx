/** The text of an alert, one line per stock: its name, what to do, the numbers. Telegram shows the same parts (alertView.mjs). */
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { EngineLogEntry } from "@/lib/alerts/serverEngine";
import { cn } from "@/lib/utils";
import { LINK } from "./alertLinks";
import { alertView, type AlertItem } from "../../../server/engine/shared/alertView.mjs";

const ROWS = 6;

function Item({ item, chart }: { item: AlertItem; chart: (symbol: string) => ReactNode }) {
  const who = item.symbol ? chart(item.symbol) : item.name;
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-body">
      {who ? <span className={cn("shrink-0 font-medium", item.name ? "w-48" : "w-28")}>{who}</span> : null}
      <span className={cn(item.tone === "up" ? "font-medium text-bullish" : item.tone === "down" ? "font-medium text-bearish" : null)}>{item.lead}</span>
      {item.facts.map(([label, value, url]) => (
        <span key={label + value}>
          {label ? <span className="text-muted-foreground">{label} </span> : null}
          {url ? (
            <a href={url} target="_blank" rel="noopener noreferrer" className={LINK} title={`Open ${item.symbol} ${value} on TradingView`}>
              {value}
            </a>
          ) : (
            value
          )}
        </span>
      ))}
      {item.notes.map((n) => (
        <p key={n} className="w-full text-body-sm text-muted-foreground">
          {n}
        </p>
      ))}
    </div>
  );
}

export function AlertBody({
  e,
  chart = (symbol) => symbol,
  line = (text) => text,
}: {
  e: Pick<EngineLogEntry, "type" | "title" | "message" | "options">;
  /** How a stock or pair is shown, such as a link to its chart. */
  chart?: (symbol: string) => ReactNode;
  line?: (text: string) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const { rows } = alertView(e);
  return (
    <div className="mt-1 flex flex-col items-start gap-1">
      {(all ? rows : rows.slice(0, ROWS)).map((r, i) =>
        "item" in r ? (
          <Item key={i} item={r.item} chart={chart} />
        ) : "heading" in r ? (
          <p key={i} className="mt-1 text-body-sm text-muted-foreground">
            {r.heading}
          </p>
        ) : (
          <p key={i} className="whitespace-pre-line break-words text-body">
            {line(r.text)}
          </p>
        ),
      )}
      {rows.length > ROWS ? (
        <Button variant="link" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${rows.length}`}
        </Button>
      ) : null}
    </div>
  );
}
