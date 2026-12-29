/** What the background engine sent to Telegram, with every pair and stock in it opening its chart. Stock charts need a ChartPopup on the page. */
import { Fragment, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { FxChartDialog, type FxOpen } from "@/components/desk/FxChartDialog";
import { ChartLink } from "@/components/swing/ChartPopup";
import { Panel, TextLink } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { fetchSentAlerts, type EngineLogEntry } from "@/lib/alerts/serverEngine";
import { formatDateIST, formatTimeIST, istDateString } from "@/lib/options";
import { FX_ALERTS, linkOf, linksFx } from "./alertLinks";

const LINES = 6;
const LINK = "rounded-chip font-semibold text-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid focus-visible:shadow-focus focus-visible:outline-none";

function Delivery({ e }: { e: EngineLogEntry }) {
  const how = e.delivery.telegram;
  if (how === "sent") return <Badge variant="bullish">Sent</Badge>;
  if (how === "failed") return <Badge variant="bearish">Not delivered</Badge>;
  return <Badge variant="neutral">{how === "off" || !how ? "Telegram off" : "Held back"}</Badge>;
}

function Message({ e, onPair }: { e: EngineLogEntry; onPair: (sym: string) => void }) {
  const [all, setAll] = useState(false);
  const lines = e.message.split("\n");
  const chart = (sym: string): ReactNode =>
    linksFx(e) ? (
      <button type="button" className={LINK} title={`Open the chart of ${sym}`} onClick={() => onPair(sym)}>
        {sym}
      </button>
    ) : (
      <ChartLink symbol={sym} className={LINK} />
    );
  const linked = (line: string) => {
    const sym = linkOf(e, line);
    if (!sym) return line;
    const at = line.indexOf(sym);
    return (
      <>
        {line.slice(0, at)}
        {chart(sym)}
        {line.slice(at + sym.length)}
      </>
    );
  };
  return (
    <li className="py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-num text-body-sm tabular-nums text-muted-foreground">
          {istDateString(new Date(e.ts)) === istDateString(new Date()) ? "" : `${formatDateIST(new Date(e.ts))}, `}
          {formatTimeIST(e.ts)}
        </span>
        <b className="text-body-sm">{e.symbol && e.title.includes(e.symbol) ? linked(e.title) : e.title}</b>
        <Delivery e={e} />
      </div>
      <p className="mt-0.5 break-words text-body-sm text-muted-foreground">
        {(all ? lines : lines.slice(0, LINES)).map((line, i) => (
          <Fragment key={i}>
            {i ? <br /> : null}
            {linked(line)}
          </Fragment>
        ))}
      </p>
      {lines.length > LINES ? (
        <button type="button" className={`${LINK} mt-1 text-body-sm`} aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show less" : `Show all ${lines.length} lines`}
        </button>
      ) : null}
      {e.error ? <p className="mt-0.5 text-body-sm text-warning">{e.error}</p> : null}
    </li>
  );
}

export function SentAlerts({ types = FX_ALERTS, updates, limit = 30, title = "Alerts sent", className = "max-h-80", actions }: { types?: readonly string[] | null; updates?: boolean; limit?: number; title?: string; className?: string; actions?: ReactNode }) {
  const q = useQuery({
    queryKey: ["engine", "sent", types, updates, limit],
    queryFn: () => fetchSentAlerts({ types: types ?? undefined, updates, limit }),
    refetchInterval: 60_000,
    retry: false,
  });
  const [open, setOpen] = useState<FxOpen | null>(null);
  return (
    <Panel title={title} note={<>Newest first, kept for 30 days. Pick a name to open its chart, or see <TextLink to="/alerts?tab=performance">how they ended</TextLink></>} actions={actions}>
      {q.isPending ? (
        <p role="status" className="text-body-sm text-muted-foreground">
          Loading…
        </p>
      ) : q.error && !q.data ? (
        <p className="text-body-sm text-warning">Not available: {q.error.message}</p>
      ) : q.data?.length ? (
        // A focusable scroller, so the keyboard can reach older ones.
        <ul tabIndex={0} aria-label={title} className={`${className} divide-y divide-separator overflow-y-auto focus-visible:shadow-focus focus-visible:outline-none`}>
          {q.data.map((e) => (
            <Message key={e.seq} e={e} onPair={(sym) => setOpen({ sym, tf: e.type === "scan_playbook" || e.type === "scan_fvg" ? "15m" : "60m" })} />
          ))}
        </ul>
      ) : (
        <p className="text-body-sm text-muted-foreground">
          Nothing sent yet. <TextLink to="/alerts?tab=notifications">Choose what goes to Telegram</TextLink>.
        </p>
      )}
      <FxChartDialog open={open} strategies={[]} onClose={() => setOpen(null)} />
    </Panel>
  );
}
