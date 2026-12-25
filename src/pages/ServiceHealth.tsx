import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { PROXY_BASE, probeProxy, proxyGet } from "@/lib/api/proxyClient";
import { PROXY_OFFLINE_HINT } from "@/lib/marketData/setupHelp";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { cn } from "@/lib/utils";

type Status = "up" | "down" | "unknown" | "off";
interface Service {
  id: string;
  name: string;
  use: string;
  /** Address, and the folder or container it runs from. */
  where: string | null;
  status: Status;
  since: number | null;
  error: string | null;
}
interface Health {
  proxy: { version: string; startedAt: number };
  checkedAt: number | null;
  nextCheckAt: number | null;
  services: Service[];
}

const KEY = ["service-health"];
const VIEW = {
  up: { label: "Running", badge: "bullish", dot: "bg-bullish" },
  down: { label: "Down", badge: "bearish", dot: "bg-bearish" },
  unknown: { label: "Not checked yet", badge: "neutral", dot: "bg-muted-foreground/50" },
  off: { label: "Not set up", badge: "neutral", dot: "bg-muted-foreground/50" },
} as const;

const when = (ms: number) => `${formatDateIST(ms)}, ${formatTimeIST(ms)}`;

async function load(check: boolean) {
  const { data, meta } = await proxyGet<Health>("/api/x/service-health", check ? { check: 1 } : undefined, { timeoutMs: 30_000 });
  return { data, reason: meta.reason };
}

function ServiceRow({ service: s }: { service: Service }) {
  const v = VIEW[s.status];
  return (
    <li className="flex min-h-[52px] items-center gap-3 py-2 [&+&]:hairline-t">
      <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", v.dot)} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-body font-medium">{s.name}</p>
        <p className="text-body-sm text-muted-foreground">{s.use}</p>
        {s.where ? <p className="break-words font-num text-body-sm text-muted-foreground">{s.where}</p> : null}
        {s.status === "down" && s.error ? <p className="break-words text-body-sm text-bearish">{s.error}</p> : null}
      </div>
      <div className="shrink-0 text-right">
        <Badge variant={v.badge}>{v.label}</Badge>
        {s.since ? <p className="mt-0.5 text-body-sm text-muted-foreground">since {when(s.since)}</p> : null}
      </div>
    </li>
  );
}

export default function ServiceHealth() {
  useDocumentTitle("Service health");
  const client = useQueryClient();
  const [checking, setChecking] = useState(false);
  // The proxy asks the services every 15 minutes; reading its last result every minute costs them nothing.
  const { data: res, isPending } = useQuery({ queryKey: KEY, queryFn: () => load(false), refetchInterval: 60_000 });

  const checkNow = async () => {
    setChecking(true);
    try {
      await probeProxy({ force: true });
      client.setQueryData(KEY, await load(true));
    } finally {
      setChecking(false);
    }
  };

  const health = res?.data;
  // A proxy that answers without this route (the desktop app's, or an older one) is up all the same.
  const unsupported = !health && /^http-|unknown|not found/i.test(res?.reason ?? "");
  const proxy: Service = {
    id: "proxy",
    name: "Data proxy",
    use: "Everything: it brings all market data to this page and checks the services below",
    where: `${PROXY_BASE} · proxy-server.mjs`,
    status: isPending ? "unknown" : health || unsupported ? "up" : "down",
    since: health?.proxy.startedAt ?? null,
    error: PROXY_OFFLINE_HINT,
  };
  const rows = [proxy, ...(health?.services ?? [])];
  const down = rows.filter((s) => s.status === "down").length;

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4 py-1">
      <PageHeader
        title="Service health"
        description="The programs and data sources behind this app, checked every 15 minutes."
        actions={
          <Button variant="outline" onClick={checkNow} disabled={checking}>
            <RefreshCw className={cn("h-4 w-4", checking && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />
            {checking ? "Checking" : "Check now"}
          </Button>
        }
      />
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            Services
            {isPending ? null : (
              <Badge variant={down ? "bearish" : "bullish"} className="ml-auto" role="status">
                {down ? `${down} down` : "None down"}
              </Badge>
            )}
          </CardTitle>
          <CardDescription>
            {health?.checkedAt ? `Last check ${when(health.checkedAt)}. ` : null}
            {health?.nextCheckAt ? `Next check ${formatTimeIST(health.nextCheckAt)}.` : null}
            {unsupported ? "This proxy cannot check the other services." : null}
            {!isPending && !health && !unsupported ? "The other services cannot be checked while the data proxy is down." : null}
          </CardDescription>
        </CardHeader>
        <CardContent className="pb-1.5">
          <ul>
            {rows.map((s) => (
              <ServiceRow key={s.id} service={s} />
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
