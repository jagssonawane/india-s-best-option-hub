/** The notes of one trade: the plan and the mood before it, and what was learned after. */
import { useState } from "react";
import { Field } from "@/components/portfolio/AddData";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatDateIST, formatINR } from "@/lib/options";
import { EMOTIONS, TIMEFRAMES, type Entry, type StockTrade } from "@/lib/portfolio/journal";

const NONE = "none";

function Choice({ label, value, options, onChange }: { label: string; value?: string; options: readonly string[]; onChange: (v?: string) => void }) {
  return (
    <Field label={label}>
      {(id) => (
        <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? undefined : v)}>
          <SelectTrigger id={id}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>Not noted</SelectItem>
            {options.map((o) => (
              <SelectItem key={o} value={o}>
                {o}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </Field>
  );
}

export function TradeNotes({ trade, entry, rules, setups, onSave, onClose }: { trade: StockTrade; entry: Entry; rules: readonly string[]; setups: string[]; onSave: (e: Entry) => void; onClose: () => void }) {
  const [e, set] = useState(entry);
  const patch = (p: Partial<Entry>) => set({ ...e, ...p });
  const price = (k: "stop" | "target", label: string) => (
    <Field label={label}>{(id) => <Input id={id} type="number" min="0" step="any" value={e[k] ?? ""} onChange={(x) => patch({ [k]: Number(x.target.value) > 0 ? Number(x.target.value) : undefined })} />}</Field>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{trade.symbol}</DialogTitle>
          <DialogDescription>
            Bought {trade.dateUnknown ? "on an unknown day" : formatDateIST(trade.entryDate)} at {formatINR(trade.buyPrice, { decimals: 2 })} on average{trade.exitDate ? `, sold until ${formatDateIST(trade.exitDate)}` : ", still open"}.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(x) => {
            x.preventDefault();
            onSave(e);
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Setup">
              {(id) => (
                <>
                  <Input id={id} list={`${id}-list`} maxLength={60} placeholder="Breakout" value={e.setup ?? ""} onChange={(x) => patch({ setup: x.target.value })} />
                  <datalist id={`${id}-list`}>
                    {setups.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            {price("stop", "Stop")}
            {price("target", "Target")}
            <Choice label="Kind of trade" value={e.timeframe} options={TIMEFRAMES} onChange={(timeframe) => patch({ timeframe })} />
            <Choice label="Feeling before it" value={e.emotion} options={EMOTIONS} onChange={(emotion) => patch({ emotion })} />
            <Choice label="Confidence, 1 to 5" value={e.confidence ? String(e.confidence) : undefined} options={["1", "2", "3", "4", "5"]} onChange={(v) => patch({ confidence: v ? Number(v) : undefined })} />
          </div>
          <fieldset className="space-y-2">
            <legend className="mb-2 text-body-sm font-semibold">Rules kept</legend>
            {rules.map((r, i) => (
              <div key={r} className="flex items-center gap-2">
                <Checkbox id={`rule-${i}`} checked={e.kept?.includes(r) ?? false} onCheckedChange={(on) => patch({ kept: on ? [...(e.kept ?? []), r] : (e.kept ?? []).filter((k) => k !== r) })} />
                <Label htmlFor={`rule-${i}`} className="font-normal">
                  {r}
                </Label>
              </div>
            ))}
          </fieldset>
          <Field label="Why this trade">{(id) => <Textarea id={id} rows={3} maxLength={5000} value={e.note ?? ""} onChange={(x) => patch({ note: x.target.value })} />}</Field>
          <Field label="Mistakes, separated by commas">{(id) => <Input id={id} placeholder="Sold too early, no stop" defaultValue={e.mistakes?.join(", ")} onChange={(x) => patch({ mistakes: x.target.value.split(",").map((m) => m.trim()).filter(Boolean) })} />}</Field>
          <Field label="What I learned">{(id) => <Textarea id={id} rows={3} maxLength={5000} value={e.review ?? ""} onChange={(x) => patch({ review: x.target.value })} />}</Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save notes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
