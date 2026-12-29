import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { LabState } from "@/components/swing/parts";
import { useDesk, type AiReview } from "@/lib/desk/api";

const TONE = { "Worth a closer look": "bullish", Wait: "warning", Avoid: "bearish" } as const;

export const Points = ({ title, items }: { title: string; items: readonly string[] }) =>
  items.length ? (
    <div>
      <h3 className="text-headline">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-body-sm">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </div>
  ) : null;

/** The AI's reading of one stock's setup, trend and company figures. */
export function AiReviewDialog({ symbol, onClose }: { symbol: string | null; onClose: () => void }) {
  const q = useDesk<AiReview>("ai/review", { sym: symbol ?? undefined }, { enabled: !!symbol });
  const r = q.data;
  return (
    <Dialog open={!!symbol} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle>{symbol} · AI review</DialogTitle>
        <DialogDescription>Written from this screener's own numbers at the last close. It has not read any news.</DialogDescription>
        <LabState label="AI review" error={q.error} loading={q.isPending && !!symbol} onRetry={() => void q.refetch()} />
        {r ? (
          <div className="space-y-3">
            <Badge variant={TONE[r.verdict]}>{r.verdict}</Badge>
            {r.summary ? <p className="text-body">{r.summary}</p> : null}
            <Points title="For it" items={r.for_it} />
            <Points title="Against it" items={r.against} />
            {r.watch ? (
              <p className="text-body-sm">
                <b>Watch:</b> {r.watch}
              </p>
            ) : null}
            {r.dropped ? <p className="text-body-sm text-muted-foreground">{r.dropped} point{r.dropped === 1 ? " was" : "s were"} left out because a number in it could not be traced to the data.</p> : null}
            <p className="text-body-sm text-muted-foreground">An AI opinion for learning, not investment advice.</p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
