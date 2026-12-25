import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/PageHeader";
import { ScrollRegion } from "@/components/ScrollRegion";
import { PublishButton } from "@/components/desk/PublishButton";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Chip } from "@/components/ui/chip";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { proxyGet } from "@/lib/api/proxyClient";
import { formatTimeIST } from "@/lib/options";
import { cn } from "@/lib/utils";

interface FxEvent {
  at: number;
  currency: string;
  impact: "major" | "medium";
  title: string;
  forecast: string;
  previous: string;
}
const dayOf = (t: number) => new Date(t).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "numeric", month: "long" });
function left(ms: number) {
  const m = Math.round(ms / 60_000);
  return m < 60 ? `in ${m} min` : m < 1440 ? `in ${Math.floor(m / 60)} h ${m % 60} min` : `in ${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
}

export default function ForexCalendar() {
  useDocumentTitle("Forex calendar");
  const q = useQuery({
    queryKey: ["forex-calendar"],
    queryFn: async ({ signal }) => {
      const { data, meta } = await proxyGet<FxEvent[]>("/api/x/forex-calendar", undefined, { signal, timeoutMs: 20_000 });
      if (!data) throw new Error(meta.reason ?? "no answer");
      return { events: data, stale: meta.stale };
    },
    refetchInterval: 3_600_000,
    retry: false,
  });
  const [impact, setImpact] = useState<"all" | "major" | "medium">("all");
  const [only, setOnly] = useState<string[]>([]);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const all = q.data?.events ?? [];
  const shown = all.filter((e) => (impact === "all" || e.impact === impact) && (!only.length || only.includes(e.currency)));
  const next = shown.find((e) => e.at > now);
  const days = [...new Set(shown.map((e) => dayOf(e.at)))];
  const line = (e: FxEvent) => `${formatTimeIST(e.at)} ${e.currency} ${e.title} (${e.impact})`;
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Forex calendar"
        description="This week's major and medium events that move currencies, in Indian time."
        actions={
          <Segmented
            ariaLabel="Importance"
            size="md"
            value={impact}
            onChange={setImpact}
            options={[
              { value: "all", label: "Both" },
              { value: "major", label: "Major" },
              { value: "medium", label: "Medium" },
            ]}
          />
        }
      />
      <LabState label="Forex calendar" error={q.data ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {q.data ? (
        <>
          {q.data.stale ? <p className="text-body-sm text-warning">The feed does not answer now. This is the last saved list.</p> : null}
          <Panel title={next ? `Next: ${next.currency} ${next.title}` : "No more events this week"} note={next ? `${dayOf(next.at)}, ${formatTimeIST(next.at)}, ${left(next.at - now)}` : "The next week appears on Sunday"}>
            <div className="flex flex-wrap gap-1.5">
              {[...new Set(all.map((e) => e.currency))].sort().map((c) => (
                <Chip key={c} selected={only.includes(c)} meta={all.filter((e) => e.currency === c).length} onClick={() => setOnly((o) => (o.includes(c) ? o.filter((x) => x !== c) : [...o, c]))}>
                  {c}
                </Chip>
              ))}
            </div>
          </Panel>
          {days.map((day) => {
            const events = shown.filter((e) => dayOf(e.at) === day);
            return (
              <Panel key={day} title={day} actions={<PublishButton title={`Forex events, ${day}`} text={events.map(line).join("\n")} />}>
                <ScrollRegion label={`Events on ${day}`}>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-24 px-3">Time</TableHead>
                        <TableHead className="w-24 px-3">Currency</TableHead>
                        <TableHead className="w-28 px-3">Importance</TableHead>
                        <TableHead className="px-3">Event</TableHead>
                        <TableHead className="w-28 px-3 text-right">Forecast</TableHead>
                        <TableHead className="w-28 px-3 text-right">Previous</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {events.map((e) => (
                        <TableRow key={`${e.at}-${e.currency}-${e.title}`} className={cn(e.at < now && "text-muted-foreground", e === next && "bg-selection-unfocused")}>
                          <TableCell className="whitespace-nowrap px-3 font-num tabular-nums">{formatTimeIST(e.at)}</TableCell>
                          <TableCell className="px-3 font-semibold">{e.currency}</TableCell>
                          <TableCell className="px-3">
                            <Badge variant={e.impact === "major" ? "bearish" : "warning"}>{e.impact === "major" ? "Major" : "Medium"}</Badge>
                          </TableCell>
                          <TableCell className="px-3">{e.title}</TableCell>
                          <TableCell className="whitespace-nowrap px-3 text-right font-num tabular-nums">{e.forecast || "–"}</TableCell>
                          <TableCell className="whitespace-nowrap px-3 text-right font-num tabular-nums">{e.previous || "–"}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </ScrollRegion>
              </Panel>
            );
          })}
          {shown.length ? null : <p className="text-body-sm text-muted-foreground">No event fits this choice.</p>}
          <p className="max-w-[80ch] text-body-sm text-muted-foreground">Source: Forex Factory's public weekly feed. It has forecasts and previous figures, not the actual results after the event. Spreads widen and stops slip around major events.</p>
        </>
      ) : null}
    </div>
  );
}
