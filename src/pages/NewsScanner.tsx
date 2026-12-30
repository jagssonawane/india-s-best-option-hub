import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/PageHeader";
import { num } from "@/components/stockScan/format";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartLink, ChartPopup } from "@/components/swing/ChartPopup";
import { LabState, Panel, Pct, LabSearch } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { deskGet, useDesk, type NewsScan, type NewsStory } from "@/lib/desk/api";
import { formatDateIST } from "@/lib/options";

const DAYS = [
  { value: "7", label: "1 week" },
  { value: "30", label: "1 month" },
  { value: "90", label: "3 months" },
] as const;
const TONE = { Good: "bullish", Bad: "bearish", Unclear: "neutral", Mixed: "warning", Quiet: "neutral" } as const;
const SHOW = ["All", "Good", "Bad", "Unclear"] as const;

function Story({ x }: { x: NewsStory }) {
  const [first, ...rest] = x.heads;
  const head = (h: NewsStory["heads"][number]) => (
    <>
      <a href={/^https:\/\//.test(h.link) ? h.link : undefined} target="_blank" rel="noopener noreferrer" className="hover:underline">
        {h.title}
      </a>{" "}
      <span className="text-body-sm font-normal text-muted-foreground">
        {h.source}, {formatDateIST(h.time)}
      </span>
    </>
  );
  return (
    <li className="space-y-1.5 py-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant={TONE[x.effect]}>{x.effect}</Badge>
        {x.weight === "High" ? <Badge variant="warning">High impact</Badge> : null}
        {x.kind === "Other" ? null : <span className="text-body-sm text-muted-foreground">{x.kind}</span>}
      </div>
      <p className="font-medium">{head(first)}</p>
      {x.why ? <p className="text-body-sm">{x.why}</p> : null}
      {rest.length ? (
        <details className="text-body-sm">
          <summary className="cursor-pointer text-primary-ink">{rest.length} more on this</summary>
          <ul className="mt-1 space-y-1">
            {rest.map((h) => (
              <li key={h.link}>{head(h)}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </li>
  );
}

export default function NewsScanner() {
  useDocumentTitle("AI news scanner");
  const client = useQueryClient();
  const [url, setUrl] = useSearchParams();
  const sym = url.get("symbol")?.toUpperCase() ?? "";
  const days = DAYS.find((x) => x.value === url.get("days"))?.value ?? "30";
  const [show, setShow] = useState<(typeof SHOW)[number]>("All");
  const [busy, setBusy] = useState(false);
  // With the choice it belongs to: the reader may have moved on to another stock.
  const [fault, setFault] = useState<{ of: string; error: Error } | null>(null);
  const of = `${sym} ${days}`;
  // Opening a stock shows its last scan. Only the button asks the AI.
  const saved = useDesk<NewsScan>("ai/news", { sym, days }, { enabled: !!sym });
  const d = saved.data?.time ? saved.data : null;
  const failed = fault?.of === of ? fault.error : null;
  const go = (next: { sym?: string; days?: string }) => {
    setShow("All");
    setUrl({ symbol: next.sym ?? sym, days: next.days ?? days });
  };
  const scan = async () => {
    setFault(null);
    setBusy(true);
    try {
      client.setQueryData(["desk", "ai/news", { sym, days }], await deskGet<NewsScan>("ai/news", { sym, days, run: "1" }));
    } catch (error) {
      setFault({ of, error: error as Error });
    } finally {
      setBusy(false);
    }
  };
  const items = d?.items.filter((x) => show === "All" || x.effect === show) ?? [];
  return (
    <div className="space-y-3 pb-4">
      <PageHeader variant="compact" title="AI news scanner" description="Choose a stock. An AI reads its headlines, picks those that could move the price and says which way." />
      <div className="flex flex-wrap items-center gap-2">
        <LabSearch onStock={(s) => go({ sym: s })} />
        {sym ? (
          <>
            <Segmented size="md" value={days} options={DAYS} onChange={(v) => go({ days: v })} ariaLabel="News of the last" />
            <Button disabled={busy} onClick={() => void scan()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
              {busy ? "Reading the news…" : `Scan ${sym} news`}
            </Button>
          </>
        ) : null}
      </div>
      {sym ? <LabState label={`News of ${sym}`} error={failed ?? (d ? null : saved.error)} loading={saved.isPending} /> : null}
      {d ? (
        <>
          <Panel
            title={
              <>
                <ChartLink symbol={d.sym} /> <Badge variant={TONE[d.mood]}>{d.mood === "Quiet" ? "Quiet" : `${d.mood} news`}</Badge>
              </>
            }
            note={`${d.read} headlines read, ${formatDateIST(d.time! * 1000)}`}
          >
            <p className="max-w-[100ch] text-body">{d.summary || "The AI's summary was left out: a number in it could not be traced to the headlines."}</p>
            {d.price ? (
              <p className="mt-1 text-body-sm text-muted-foreground">
                {d.name} closed at ₹{num(d.price.close)} on {formatDateIST(d.price.day)}: <Pct v={d.price.chg} /> that day, <Pct v={d.price.m1} /> in a month.
              </p>
            ) : null}
          </Panel>
          <Panel
            title={show === "All" ? `${items.length} stories that could move the price` : `${items.length} of ${d.items.length} stories`}
            actions={<Segmented value={show} options={SHOW.map((v) => ({ value: v, label: v }))} onChange={setShow} ariaLabel="Effect on the price" />}
          >
            {items.length ? (
              <ul className="divide-y divide-separator" aria-label="Stories">
                {items.map((x) => (
                  <Story key={x.heads[0].link} x={x} />
                ))}
              </ul>
            ) : (
              <p className="text-body-sm text-muted-foreground">No stories here.</p>
            )}
          </Panel>
        </>
      ) : !sym ? (
        <Panel>
          <p className="text-body-sm">Find a stock above to begin.</p>
        </Panel>
      ) : saved.data && !busy && !failed ? (
        <Panel>
          <p className="text-body-sm">
            No scan of {sym} yet for this period. Press “Scan {sym} news” to start one.
          </p>
        </Panel>
      ) : null}
      <p className="text-body-sm text-muted-foreground">
        The AI sees headlines from Google News, not the articles, and can be wrong: open the story before you act. Its judgements have not been tested against later prices. For learning, not investment advice.
      </p>
      <ChartPopup />
    </div>
  );
}
