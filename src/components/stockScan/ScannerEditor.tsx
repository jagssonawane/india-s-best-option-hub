import { useId, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Segmented } from "@/components/strategy/Segmented";
import { FLAG_FIELDS, NUMBER_FIELDS, isFlag, parseScanner, type StockScanner } from "@/lib/stockScan/scanners";
import type { NumberKey } from "@/lib/stockScan/snapshot";

interface Row {
  id: number;
  field: string;
  min: string;
  max: string;
}

const asNumber = (s: string) => (s.trim() === "" ? undefined : Number(s));

/** Build or change a custom scanner. Mount it with a `key` per scanner so the form starts fresh. */
export function ScannerEditor({
  initial,
  onClose,
  onSave,
}: {
  initial: StockScanner | null;
  onClose: () => void;
  onSave: (s: StockScanner) => void;
}) {
  const uid = useId();
  const [name, setName] = useState(initial?.name ?? "");
  const [match, setMatch] = useState<"all" | "any">(initial?.match ?? "all");
  const [sort, setSort] = useState<NumberKey>(initial?.sort ?? "change_pct");
  const [dir, setDir] = useState<"desc" | "asc">(initial?.desc === false ? "asc" : "desc");
  const [rows, setRows] = useState<Row[]>(
    () =>
      initial?.conditions.map((c, id) => ({
        id,
        field: c.field,
        min: String(c.min ?? ""),
        max: String(c.max ?? ""),
      })) ?? [{ id: 0, field: "change_pct", min: "2", max: "" }],
  );
  const [error, setError] = useState<string | null>(null);
  const patch = (id: number, p: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...p } : r)));
  const free = [...NUMBER_FIELDS, ...FLAG_FIELDS].find((f) => !rows.some((r) => r.field === f.key));

  const save = () => {
    const out = parseScanner({
      id: initial?.id,
      name,
      match,
      sort,
      desc: dir === "desc",
      description: "",
      conditions: rows.map((r) =>
        isFlag(r.field) ? { field: r.field } : { field: r.field, min: asNumber(r.min), max: asNumber(r.max) },
      ),
    });
    if (typeof out === "string") setError(out);
    else onSave(out);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{initial ? "Edit scanner" : "New scanner"}</DialogTitle>
          <DialogDescription>Saved in this browser. Use a minimum, a maximum or both.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor={`${uid}-name`}>Name</Label>
            <Input id={`${uid}-name`} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          </div>
          <Segmented
            ariaLabel="Match"
            value={match}
            onChange={setMatch}
            options={[
              { value: "all", label: "Match every filter" },
              { value: "any", label: "Match any filter" },
            ]}
            size="md"
          />
          <ul className="space-y-2" aria-label="Filters">
            {rows.map((r, i) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <Select value={r.field} onValueChange={(field) => patch(r.id, { field })}>
                  <SelectTrigger className="min-w-0 flex-[1_1_200px]" aria-label={`Filter ${i + 1}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[...NUMBER_FIELDS, ...FLAG_FIELDS].map((f) => (
                      <SelectItem
                        key={f.key}
                        value={f.key}
                        disabled={f.key !== r.field && rows.some((x) => x.field === f.key)}
                      >
                        {f.label}
                        {f.unit ? ` (${f.unit})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {isFlag(r.field) ? null : (
                  <>
                    <Input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      placeholder="Min"
                      aria-label={`Filter ${i + 1} minimum`}
                      className="w-24"
                      value={r.min}
                      onChange={(e) => patch(r.id, { min: e.target.value })}
                    />
                    <Input
                      type="number"
                      step="any"
                      inputMode="decimal"
                      placeholder="Max"
                      aria-label={`Filter ${i + 1} maximum`}
                      className="w-24"
                      value={r.max}
                      onChange={(e) => patch(r.id, { max: e.target.value })}
                    />
                  </>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={`Remove filter ${i + 1}`}
                  onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            size="pill"
            variant="secondary"
            disabled={!free || rows.length >= 25}
            onClick={() =>
              free &&
              setRows((rs) => [
                ...rs,
                { id: Math.max(-1, ...rs.map((r) => r.id)) + 1, field: free.key, min: "", max: "" },
              ])
            }
          >
            <Plus aria-hidden="true" /> Add filter
          </Button>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-[1_1_200px] space-y-1">
              <Label htmlFor={`${uid}-sort`}>Sort by</Label>
              <Select value={sort} onValueChange={(v) => setSort(v as NumberKey)}>
                <SelectTrigger id={`${uid}-sort`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {NUMBER_FIELDS.map((f) => (
                    <SelectItem key={f.key} value={f.key}>
                      {f.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Segmented
              ariaLabel="Sort direction"
              value={dir}
              onChange={setDir}
              options={[
                { value: "desc", label: "High first" },
                { value: "asc", label: "Low first" },
              ]}
              size="md"
            />
          </div>
          {error ? (
            <p role="alert" className="text-body-sm text-bearish">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">Save scanner</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
