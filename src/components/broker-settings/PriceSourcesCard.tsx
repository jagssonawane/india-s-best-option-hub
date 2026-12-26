/** The user's choice of a live and a delayed price source, and whether the Kite CLI service is ready. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDownUp, Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SettingsRow } from "@/components/personalise/SettingsGroup";
import { saveLiveSource } from "@/lib/alerts/serverEngine";
import { proxyFetchJSON } from "@/lib/api/proxyClient";
import { getDhanCredentials, getZerodhaFeedCredentials } from "@/lib/brokerConfig";
import { useProxyHealth } from "@/hooks/useMarketData";
import { kiteCliHelp, type KiteCliStatus } from "@/lib/marketData/sourceStatus";
import { updatePreferences, usePreferences, type DelayedSource, type LiveSource, type SourcePrefs } from "@/lib/preferences";

const LIVE: Record<LiveSource, string> = { auto: "Automatic", kitecli: "Zerodha Kite CLI", zerodha: "Zerodha API keys", dhan: "Dhan" };
const DELAYED: Record<DelayedSource, string> = { yahoo: "Yahoo Finance", tradingview: "TradingView" };

function KiteCliRow() {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ["kitecli-status"],
    queryFn: () => proxyFetchJSON<KiteCliStatus>("/api/kitecli/status", undefined, { withDhan: false, timeoutMs: 25_000 }),
    refetchInterval: 60_000,
    retry: false,
  });
  const help = error ? { text: "The app could not ask. Restart it if it was updated since it started." } : data ? kiteCliHelp(data) : null;
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Command copied"), () => toast.error("Could not copy the command"));
  return (
    <div className="space-y-2 px-4 py-3" aria-live="polite">
      <div className="flex flex-wrap items-center gap-2 text-body">
        <span>Kite CLI</span>
        {data || error ? <Badge variant={help ? "warning" : "bullish"}>{help ? "Not ready" : "Signed in"}</Badge> : null}
        {data?.version ? <span className="text-body-sm text-muted-foreground">Version {data.version}</span> : null}
        {data?.usage ? <span className="text-body-sm text-muted-foreground">{data.usage.today.toLocaleString("en-IN")} of {data.usage.limit.toLocaleString("en-IN")} requests today</span> : null}
        <Button size="sm" variant="outline" className="ml-auto" onClick={() => void refetch()} disabled={isFetching}>
          {isFetching ? <Loader2 className="animate-spin" aria-hidden /> : null} Check now
        </Button>
      </div>
      {help ? (
        <p className="text-body-sm text-muted-foreground">
          {help.text}
          {help.command ? (
            <span className="mt-1.5 flex items-center gap-2">
              <code className="rounded-field bg-control-track px-2 py-1 text-foreground">{help.command}</code>
              <Button size="sm" variant="ghost" onClick={() => void copy(help.command as string)}>
                <Copy aria-hidden /> Copy
              </Button>
            </span>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

export function PriceSourcesCard() {
  const { live, delayed } = usePreferences().sources;
  const { data: health } = useProxyHealth();
  const queries = useQueryClient();

  const change = async (patch: Partial<SourcePrefs>) => {
    updatePreferences((p) => ({ ...p, sources: { ...p.sources, ...patch } }));
    void queries.invalidateQueries();
    if (patch.live && !(await saveLiveSource(patch.live))) toast.warning("Pages use the new source. Alerts and saved candles keep the old one: the background engine did not answer.");
  };

  const needsKeys =
    (live === "zerodha" && !getZerodhaFeedCredentials()) || (live === "dhan" && !getDhanCredentials() && !health?.sources?.dhan);

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <ArrowDownUp className="h-4 w-4 text-primary-ink" aria-hidden />
          Where prices come from
        </CardTitle>
        <CardDescription>Your choice is asked first. If it does not answer, the app takes the next source and the page names it.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y divide-border px-2 pb-1.5">
        <SettingsRow
          label="Live prices"
          description={
            needsKeys
              ? `No ${live === "dhan" ? "Dhan" : "Zerodha"} keys are saved yet, so other sources are used. Add them below.`
              : live === "kitecli"
                ? "Your own Zerodha login, read-only and without a paid API key. Used for what you look at and your option alerts. Daily candles and saved candles of all stocks come from other sources."
                : "Option chains, quotes, candles and alerts. Automatic uses the broker you connected."
          }
          controlId="source-live"
          stack
        >
          <Select value={live} onValueChange={(v) => void change({ live: v as LiveSource })}>
            <SelectTrigger id="source-live" aria-labelledby="source-live-label source-live" aria-describedby="source-live-desc" className="w-full sm:w-56 [@media(pointer:coarse)]:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(LIVE).map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        {live === "kitecli" ? <KiteCliRow /> : null}
        <SettingsRow
          label="Delayed prices"
          description={`Chart candles when no live source answers. ${delayed === "tradingview" ? "About 15 minutes late, and slower: one chart at a time. " : ""}Option chains and index prices then come from NSE, 1 to 3 minutes late.`}
          controlId="source-delayed"
          stack
        >
          <Select value={delayed} onValueChange={(v) => void change({ delayed: v as DelayedSource })}>
            <SelectTrigger id="source-delayed" aria-labelledby="source-delayed-label source-delayed" aria-describedby="source-delayed-desc" className="w-full sm:w-56 [@media(pointer:coarse)]:h-11">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(DELAYED).map(([id, name]) => (
                <SelectItem key={id} value={id}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
      </CardContent>
    </Card>
  );
}
