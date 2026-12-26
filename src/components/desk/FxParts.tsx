import { Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Panel } from "@/components/swing/parts";
import { Button } from "@/components/ui/button";
import { formatDateIST, formatTimeIST } from "@/lib/options";
import { deskGet, useDesk, type FxBridge } from "@/lib/desk/api";

const REASONS: Record<string, string> = {
  "mt5-bridge-off": "Option Hub runs in Docker and the MetaTrader daemon does not answer. Run “npm run desk:bridge” once on this computer.",
  "mt5-closed": "MetaTrader 5 is closed. Open it and log in, then sync. Option Hub never opens it, because that would also start any trading robot on its charts.",
  "mt5-not-set-up": "The MetaTrader reader is not installed. Run “npm run desk:mt5” once (about 100 MB).",
};

/** Whether MetaTrader is reachable, how old the local candles are, and the button that copies new ones. */
export function FxSync() {
  const client = useQueryClient();
  const q = useDesk<FxBridge>("fx/bridge", undefined, { every: (d) => (d?.running ? 3000 : 20_000) });
  const b = q.data;
  const seen = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (!b) return;
    if (seen.current !== undefined && b.synced !== seen.current) void client.invalidateQueries({ queryKey: ["desk"], predicate: (x) => /^(ict|fx\/(screen|chart|trades|market|pair))/.test(String(x.queryKey[1])) });
    seen.current = b.synced;
  }, [b, client]);
  if (!b) return null;
  const at = b.synced ? new Date(b.synced * 1000) : null;
  const problem = b.problem ?? (b.installed ? (b.open ? null : "mt5-closed") : "mt5-not-set-up");
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-body-sm">
          <p className="text-body font-semibold">{at ? `${b.pairs} of ${b.of} pairs from ${b.server}, copied ${formatDateIST(at)} ${formatTimeIST(at)}` : `${b.of} pairs registered, no candles copied yet`}</p>
          {b.running ? <p role="status">
              Copying candles from MetaTrader{b.total ? `: ${b.done} of ${b.total} pairs` : ""}… {b.pairs >= b.of ? "" : "The first copy takes about 40 seconds a pair. The main pairs come first, and each appears here once it is copied."}
            </p> : problem ? <p className="text-warning">{REASONS[problem] ?? problem}</p> : <p className="text-muted-foreground">MetaTrader 5 is open. Only prices are read; no order is ever sent.</p>}
        </div>
        <Button
          variant="secondary"
          disabled={b.running || !b.open || !b.installed}
          onClick={() => void deskGet<FxBridge>("fx/sync").finally(() => q.refetch())}
        >
          {b.running ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null} Sync now
        </Button>
      </div>
    </Panel>
  );
}
