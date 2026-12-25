import { useId, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Search, Trash2, X } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/strategy/Segmented";
import { LabState, Panel } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { saveStrategy, useDesk, type Condition, type RuleMarket, type StrategyBook, type StrategyDraft, type StrategyLogic } from "@/lib/desk/api";

const MARKETS = [
  { value: "fx", label: "Forex" },
  { value: "swing", label: "Swing stocks" },
] as const;
const starter = (market: RuleMarket): StrategyDraft => ({
  name: "",
  market,
  conditions: [
    { left: "ema20", op: ">", right: market === "fx" ? "ema50" : "sma50" },
    { left: "c", op: "cross_up", right: "ema20" },
  ],
  stop: { kind: "atr", x: 2 },
});

function Pick({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function StrategyForm({ book, start, onDone }: { book: StrategyBook; start: StrategyDraft; onDone: (b: StrategyBook) => void }) {
  const uid = useId();
  const [d, setD] = useState(start);
  const [busy, setBusy] = useState(false);
  const fields = book.fields[d.market];
  const kind = (k: string) => fields.find((f) => f.key === k)?.kind;
  const change = (i: number, patch: Partial<Condition>) =>
    setD((s) => ({
      ...s,
      conditions: s.conditions.map((c, k) => {
        if (k !== i) return c;
        const next = { ...c, ...patch };
        // A price is compared with a price, a number with a number: switching the kind needs a new right side.
        if (kind(next.left) === "number" && typeof next.right !== "number") next.right = 50;
        if (kind(next.left) === "price" && (typeof next.right === "number" || next.right === next.left)) next.right = fields.find((f) => f.kind === "price" && f.key !== next.left)!.key;
        return next;
      }),
    }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      onDone(await saveStrategy(d));
      toast.success("Strategy saved", { description: "Test it before you trust it." });
    } catch (err) {
      toast.error("Strategy not saved", { description: err instanceof Error ? err.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="space-y-3" onSubmit={(e) => void submit(e)}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <Label htmlFor={`${uid}-n`}>Name</Label>
          <Input id={`${uid}-n`} minLength={3} maxLength={50} required value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} />
        </div>
        {d.id ? null : <Segmented<RuleMarket> ariaLabel="Market" size="md" value={d.market} onChange={(market) => setD({ ...starter(market), name: d.name })} options={MARKETS} />}
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-body-sm font-semibold">Buy when all of these are true on a closed candle</legend>
        {d.conditions.map((c, i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
            <Pick label={`Condition ${i + 1}: value`} value={c.left} options={fields.map((f) => ({ value: f.key, label: f.label }))} onChange={(left) => change(i, { left })} />
            <Pick label={`Condition ${i + 1}: comparison`} value={c.op} options={Object.entries(book.ops).map(([value, label]) => ({ value, label }))} onChange={(op) => change(i, { op })} />
            {typeof c.right === "number" ? (
              <Input type="number" step="any" required aria-label={`Condition ${i + 1}: number`} value={Number.isNaN(c.right) ? "" : c.right} onChange={(e) => change(i, { right: e.target.valueAsNumber })} />
            ) : (
              <Pick label={`Condition ${i + 1}: compared with`} value={c.right} options={fields.filter((f) => f.kind === "price" && f.key !== c.left).map((f) => ({ value: f.key, label: f.label }))} onChange={(right) => change(i, { right })} />
            )}
            <Button type="button" size="icon" variant="ghost" aria-label={`Remove condition ${i + 1}`} disabled={d.conditions.length === 1} onClick={() => setD({ ...d, conditions: d.conditions.filter((_, k) => k !== i) })}>
              <X aria-hidden="true" />
            </Button>
          </div>
        ))}
        <Button type="button" size="pill" variant="secondary" disabled={d.conditions.length >= 8} onClick={() => setD({ ...d, conditions: [...d.conditions, { left: "adx", op: ">", right: 25 }] })}>
          <Plus aria-hidden="true" /> Condition
        </Button>
      </fieldset>
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <p className="mb-1 text-body-sm font-semibold">Stop</p>
          <Pick
            label="Kind of stop"
            value={d.stop.kind}
            options={[
              { value: "atr", label: "ATR under the close" },
              { value: "low", label: "Under the low of the last candles" },
            ]}
            onChange={(k) => setD({ ...d, stop: k === "atr" ? { kind: "atr", x: 2 } : { kind: "low", x: 5 } })}
          />
        </div>
        <div>
          <p className="mb-1 text-body-sm font-semibold">{d.stop.kind === "atr" ? "How many ATR" : "How many candles"}</p>
          {d.stop.kind === "atr" ? (
            <Input type="number" min={0.5} max={10} step={0.5} required aria-label="ATR multiple" value={Number.isNaN(d.stop.x) ? "" : d.stop.x} onChange={(e) => setD({ ...d, stop: { kind: "atr", x: e.target.valueAsNumber } })} />
          ) : (
            <Pick label="Candles" value={String(d.stop.x)} options={book.stop_bars.map((b) => ({ value: String(b), label: String(b) }))} onChange={(x) => setD({ ...d, stop: { kind: "low", x: Number(x) } })} />
          )}
        </div>
      </div>
      <p className="text-body-sm text-muted-foreground">{book.notes[d.market]} Target and longest hold are set in the backtest.</p>
      <Button type="submit" disabled={busy}>
        Save strategy
      </Button>
    </form>
  );
}

export default function Strategies() {
  useDocumentTitle("Strategies");
  const client = useQueryClient();
  const q = useDesk<StrategyBook>("strategies");
  const d = q.data;
  const [show, setShow] = useState<"fx" | "swing" | "own">("fx");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<StrategyDraft | null>(null);
  const [gone, setGone] = useState<StrategyLogic | null>(null);
  const saved = (b: StrategyBook) => {
    client.setQueryData(["desk", "strategies", {}], b);
    // Its signals and trades are worked out anew.
    void client.invalidateQueries({ queryKey: ["desk"], predicate: (x) => /^(screen$|fx\/(screen|pair|trades)|backtest)/.test(String(x.queryKey[1])) });
    setDraft(null);
  };
  const word = text.trim().toLowerCase();
  const rows = (d?.strategies ?? []).filter((s) => (show === "own" ? s.id : s.market === show) && (!word || `${s.name} ${s.logic}`.toLowerCase().includes(word)));
  const count = (f: (s: StrategyLogic) => boolean) => d?.strategies.filter(f).length ?? 0;
  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="Strategies"
        description="The exact rules behind every strategy, and your own: choose conditions, save, then backtest."
        actions={
          <Button size="pill" disabled={!d} onClick={() => setDraft(starter(show === "swing" ? "swing" : "fx"))}>
            <Plus aria-hidden="true" /> New strategy
          </Button>
        }
      />
      <LabState label="Strategies" error={d ? null : q.error} loading={q.isPending} onRetry={() => void q.refetch()} />
      {d ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              ariaLabel="Which strategies"
              size="md"
              value={show}
              onChange={setShow}
              options={[
                { value: "fx", label: `Forex (${count((s) => s.market === "fx")})` },
                { value: "swing", label: `Swing stocks (${count((s) => s.market === "swing")})` },
                { value: "own", label: `Yours (${count((s) => !!s.id)})` },
              ]}
            />
            <div className="relative min-w-0 flex-1 sm:max-w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input type="search" aria-label="Search strategies" placeholder="RSI, order block, 200…" className="pl-9" value={text} onChange={(e) => setText(e.target.value)} />
            </div>
          </div>
          {show === "own" ? null : <p className="text-body-sm text-muted-foreground">{d.notes[show]}</p>}
          <Panel>
            {rows.length ? (
              <ul className="divide-y divide-separator">
                {rows.map((s) => (
                  <li key={`${s.market}-${s.name}`} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-body font-semibold">
                        {s.name}
                        {s.id ? <Badge variant="info">Yours{show === "own" ? `, ${s.market === "fx" ? "forex" : "swing"}` : ""}</Badge> : null}
                      </h2>
                      <div className="flex gap-2">
                        {s.id ? (
                          <>
                            <Button size="pill" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => setGone(s)}>
                              <Trash2 aria-hidden="true" />
                            </Button>
                            <Button size="pill" variant="secondary" onClick={() => setDraft({ id: s.id!, name: s.name, market: s.market, conditions: s.conditions!, stop: s.stop! })}>
                              Change
                            </Button>
                          </>
                        ) : null}
                        <Button size="pill" variant="secondary" asChild>
                          <Link to={`/backtest?mode=${s.market}&strategy=${encodeURIComponent(s.name)}`} aria-label={`Backtest ${s.name}`}>
                            Backtest
                          </Link>
                        </Button>
                      </div>
                    </div>
                    <p className="mt-1 max-w-[80ch] text-body-sm text-muted-foreground">{s.logic}</p>
                    {s.code ? (
                      <details className="mt-1 text-body-sm">
                        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Exact code</summary>
                        <pre className="mt-1 overflow-x-auto rounded-md bg-muted p-3 font-mono text-[12px]">{s.code}</pre>
                      </details>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body-sm text-muted-foreground">{show === "own" && !word ? "You have no strategy of your own yet. “New strategy” starts one." : "Nothing found."}</p>
            )}
          </Panel>
          <p className="max-w-[80ch] text-body-sm text-muted-foreground">Your forex strategies also appear in the forex screener. Your swing strategies also appear in the strategy screener; pick one there to see its stocks.</p>
        </>
      ) : null}
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="max-h-[90dvh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Change strategy" : "New strategy"}</DialogTitle>
            <DialogDescription>Write it for buying.</DialogDescription>
          </DialogHeader>
          {draft && d ? <StrategyForm key={draft.id ?? draft.market} book={d} start={draft} onDone={saved} /> : null}
        </DialogContent>
      </Dialog>
      <Dialog open={!!gone} onOpenChange={(o) => !o && setGone(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {gone?.name}?</DialogTitle>
            <DialogDescription>Its rules are removed for good.</DialogDescription>
          </DialogHeader>
          <Button
            variant="destructive"
            className="justify-self-start"
            onClick={() =>
              void saveStrategy({ remove: gone!.id! })
                .then(saved)
                .catch((e: Error) => toast.error("Not deleted", { description: e.message }))
                .finally(() => setGone(null))
            }
          >
            Delete strategy
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
