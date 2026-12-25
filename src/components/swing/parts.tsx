/** Pieces shared by the swing trading pages. */
import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Clock, Database, Loader2, Radio, Search } from "lucide-react";
import { PANEL, pct, toneOf } from "@/components/stockScan/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { ENGINE_OFF, labGet, type LabMeta, type NewsItem, type SearchHit } from "@/lib/swing/api";
import { sectorHref } from "@/lib/swing/calc";
import { cn } from "@/lib/utils";

const STATE_LABEL = { live: "Live", delayed: "Delayed", eod: "End of day" } as const;

/** Where the numbers came from and how fresh they are, in the engine's own words. */
export function LabTag({ meta, loading }: { meta?: LabMeta | null; loading?: boolean }) {
  if (!meta)
    return (
      <Badge variant="neutral">
        <Clock aria-hidden="true" />
        {loading ? "Loading" : "No data"}
      </Badge>
    );
  const at = meta.asOf === null ? null : new Date(typeof meta.asOf === "number" ? meta.asOf * 1000 : meta.asOf);
  const live = meta.state === "live" && !meta.stale;
  const Icon = live ? Radio : meta.stale ? Clock : Database;
  return (
    <Badge variant={live ? "bullish" : meta.state === "delayed" && !meta.stale ? "warning" : "neutral"} title={[meta.source, meta.reason].filter(Boolean).join(" · ")}>
      <Icon aria-hidden="true" />
      {meta.stale ? "Last saved" : STATE_LABEL[meta.state]}
      {at ? ` · ${meta.state === "eod" ? `${formatDateIST(at)}, ` : ""}${formatTimeIST(at)}` : ""}
    </Badge>
  );
}

const REASONS: Record<string, string> = {
  "sample-mode": "These pages have no sample data: they need the swing engine.",
  [ENGINE_OFF]: "The swing engine is not running. Start it with “npm run swing” (first time: “npm run swing:setup”, 10 to 20 minutes).",
  "desk-off": "The desk service is not running. Start it with “npm run desk” (first time: “npm run desk:setup”, about a minute).",
  "ai-not-configured": "No AI model is set up. The AI features use the keys in the stock-research-platform's config.toml; set STOCKSENSE_CONFIG if it is somewhere else.",
  "proxy-offline": "The Option Hub proxy is not running. Start the site with “npm run dev”.",
  offline: "The Option Hub proxy is not running. Start the site with “npm run dev”.",
  "http-404": "The Option Hub proxy is an older version. Restart it to load the swing pages.",
};

export function LabState({ error, loading, label, onRetry }: { error?: Error | null; loading?: boolean; label: string; onRetry?: () => void }) {
  if (error)
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-wash-loss px-3 py-2 text-body-sm text-bearish">
        <p>{REASONS[error.message] ?? `${label} could not be loaded: ${error.message}`}</p>
        {onRetry ? (
          <Button size="pill" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        ) : null}
      </div>
    );
  if (!loading) return null;
  return (
    <div className={cn(PANEL, "flex min-h-40 items-center justify-center gap-2 p-6 text-body text-muted-foreground")} role="status">
      <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      Loading {label.toLowerCase()}…
    </div>
  );
}

export function Panel({ title, note, children, className, actions }: { title?: ReactNode; note?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={cn(PANEL, "min-w-0 p-3", className)}>
      {title ? (
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-headline">{title}</h2>
          {actions}
          {note ? <p className="text-body-sm text-muted-foreground">{note}</p> : null}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export const Pct = ({ v, d = 2, className }: { v: number | null | undefined; d?: number; className?: string }) => (
  <span className={cn("font-num tabular-nums", toneOf(v), className)}>{pct(v, d)}</span>
);

export function KV({ label, children, hint, meter }: { label: ReactNode; children: ReactNode; hint?: ReactNode; meter?: ReactNode }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-x-3 gap-y-1 py-0.5 text-body-sm", meter && "flex-wrap")}>
      <dt className="min-w-0 text-muted-foreground">
        {label}
        {hint ? <span className="block text-micro">{hint}</span> : null}
      </dt>
      <dd className="shrink-0 text-right font-num font-semibold tabular-nums">{children}</dd>
      {meter ? <dd className="basis-full">{meter}</dd> : null}
    </div>
  );
}

export function Meter({ value, label, tone = "bg-info" }: { value: number; label: string; tone?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="h-1.5 overflow-hidden rounded-pill bg-muted" role="img" aria-label={label}>
      <div className={cn("h-full rounded-pill", tone)} style={{ width: `${v}%` }} />
    </div>
  );
}

const TAG_TONE: Record<string, "info" | "warning" | "neutral"> = { R: "info", P: "warning" };

export function NewsList({ items, subject, empty = "No headlines." }: { items: readonly NewsItem[]; subject?: string; empty?: string }) {
  if (!items.length) return <p className="text-body-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="divide-y divide-separator">
      {items.map((h) => (
        <li key={h.link + (h.sector ?? "")} className="space-y-1 py-2 first:pt-0 last:pb-0">
          <p className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
            <Badge variant={TAG_TONE[h.tag[0]] ?? "neutral"}>{h.tag[0] + h.tag.slice(1).toLowerCase()}</Badge>
            {formatDateIST(new Date(h.time))} · {h.source}
          </p>
          <a href={h.link} target="_blank" rel="noopener noreferrer" className="block text-body font-semibold hover:underline">
            {h.title}
          </a>
          {h.since !== null && h.since !== undefined ? (
            <p className="text-body-sm text-muted-foreground">
              {h.sector ?? subject} since then <Pct v={h.since} />
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** Find any of the Nifty 500 stocks (and, on the map, the sectors). */
export function LabSearch({ onStock, onSector, className }: { onStock: (symbol: string) => void; onSector?: (name: string) => void; className?: string }) {
  const [text, setText] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const q = text.trim();

  useEffect(() => {
    if (!q) return setHits(null);
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      labGet<SearchHit[]>("search", { q }, ctrl.signal).then(
        (r) => {
          setFailed(false);
          setHits(onSector ? r : r.filter((h) => h.type === "stock"));
        },
        () => {
          if (ctrl.signal.aborted) return;
          setFailed(true);
          setHits([]);
        },
      );
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, onSector]);

  const pick = (h: SearchHit) => {
    setText("");
    setHits(null);
    if (h.type === "sector") onSector?.(h.name);
    else onStock(h.sym);
  };
  return (
    <div
      ref={box}
      className={cn("relative w-full sm:w-60", className)}
      onKeyDown={(e) => {
        if (e.key === "Escape") setHits(null);
        if (e.key === "Enter" && hits?.[0] && e.target instanceof HTMLInputElement) pick(hits[0]);
      }}
      onBlur={(e) => {
        if (!box.current?.contains(e.relatedTarget)) setHits(null);
      }}
    >
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={onSector ? "Find a sector or stock" : "Find a stock"} aria-label={onSector ? "Find a sector or stock" : "Find a stock"} aria-controls={id} autoComplete="off" className="pl-9" />
      <ul id={id} aria-label="Search results" className={cn("absolute right-0 top-full z-30 mt-1 max-h-80 w-full min-w-72 overflow-auto rounded-tile border border-border bg-popover p-1 shadow-float", !hits && "hidden")}>
        {hits?.map((h) => (
          <li key={h.type === "sector" ? `s:${h.name}` : h.sym}>
            <button type="button" onClick={() => pick(h)} className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-body-sm hover:bg-muted focus-visible:shadow-focus focus-visible:outline-none">
              <span className="min-w-0 truncate">
                <b>{h.type === "sector" ? h.name : h.sym}</b> <span className="text-muted-foreground">{h.type === "sector" ? "sector" : h.name}</span>
              </span>
              {h.type === "stock" ? <Pct v={h.pct} /> : null}
            </button>
          </li>
        ))}
        {hits && !hits.length ? <li className="px-2 py-1.5 text-body-sm text-muted-foreground">{failed ? "Search is not answering." : "Nothing found."}</li> : null}
      </ul>
    </div>
  );
}

export const TextLink = ({ to, children, className }: { to: string; children: ReactNode; className?: string }) => (
  <Link to={to} className={cn("font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none", className)}>
    {children}
  </Link>
);

/** The way back up the sector map: all sectors, the sector, the stock. */
export const Crumbs = ({ sector, stock }: { sector?: string; stock?: string }) => (
  <nav aria-label="Place in the sector map" className="flex flex-wrap items-center gap-2 text-body-sm">
    <TextLink to="/sector-map">All sectors</TextLink>
    {[sector, stock].map((name, i) =>
      name ? (
        <Fragment key={name}>
          <span aria-hidden="true">›</span>
          {i === 0 && stock ? <TextLink to={sectorHref(name)}>{name}</TextLink> : <span aria-current="page">{name}</span>}
        </Fragment>
      ) : null,
    )}
  </nav>
);

export const LabNote = ({ children }: { children?: ReactNode }) => (
  <p className="text-body-sm text-muted-foreground">{children} A technical screen for learning, not investment advice.</p>
);
