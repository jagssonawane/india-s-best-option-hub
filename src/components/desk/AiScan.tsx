/** A stock screen asked for in plain words. The AI picks the rules; the desk service checks them on its own numbers. */
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Loader2, X } from "lucide-react";
import { Panel, LabState } from "@/components/swing/parts";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { deskGet, type AiScanAnswer } from "@/lib/desk/api";

const EXAMPLES = ["Uptrend stocks that dipped, with low debt and growing profits", "Breakouts near the 52-week high on heavy volume, large caps", "Strongest against NIFTY with a tight setup and P/E under 40"];

function ruleText(a: AiScanAnswer, s: AiScanAnswer["steps"][number]): string {
  if (s.rule === null) return "Stocks checked";
  if (s.rule === "strategies") return a.plan.strategies.join(a.plan.match === "all" ? " and " : " or ");
  const f = a.fields[s.rule.field];
  return `${f?.label ?? s.rule.field} ${s.rule.op === ">=" ? "at least" : "at most"} ${f?.unit.startsWith("₹") ? "₹" : ""}${s.rule.value.toLocaleString("en-IN")}${f?.unit.replace("₹", "") ?? ""}`;
}

export function AiScan({ symbols, scope, onResult }: { symbols?: readonly string[]; scope: string; onResult: (a: AiScanAnswer | null) => void }) {
  const id = useId();
  const [q, setQ] = useState("");
  const scan = useMutation({
    mutationFn: (text: string) => deskGet<AiScanAnswer>("ai/scan", { q: text, syms: symbols?.join(",") }),
    onMutate: () => onResult(null),
    onSuccess: (a) => onResult(a),
  });
  const run = (text: string) => {
    setQ(text);
    scan.mutate(text.trim());
  };
  const a = scan.data;
  const most = Math.max(1, a?.of ?? 1);
  return (
    <Panel title="Scan using AI" note={scope}>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 3) run(q);
        }}
      >
        <label htmlFor={id} className="sr-only">
          What to look for
        </label>
        <Input id={id} value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} placeholder="Describe the stocks you want" className="min-w-0 flex-1 basis-64" />
        <Button type="submit" disabled={scan.isPending || q.trim().length < 3 || symbols?.length === 0}>
          {scan.isPending ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null} Scan
        </Button>
        {a ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              scan.reset();
              setQ("");
              onResult(null);
            }}
          >
            <X aria-hidden="true" /> Clear
          </Button>
        ) : null}
      </form>
      {a || scan.isPending || scan.error ? null : (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {EXAMPLES.map((x) => (
            <Chip key={x} className="h-auto min-h-8 max-w-full whitespace-normal py-1 text-left" disabled={symbols?.length === 0} onClick={() => run(x)}>
              {x}
            </Chip>
          ))}
        </div>
      )}
      {scan.isPending ? (
        <p className="mt-2 text-body-sm text-muted-foreground" role="status">
          Reading your request and checking the stocks. Company figures can add up to half a minute the first time each day.
        </p>
      ) : null}
      {scan.error ? (
        <div className="mt-2">
          <LabState label="AI scan" error={scan.error} onRetry={() => scan.variables && scan.mutate(scan.variables)} />
        </div>
      ) : null}
      {a ? (
        <div className="mt-3 grid gap-x-6 gap-y-3 md:grid-cols-2" role="status">
          <div className="space-y-1.5 text-body-sm">
            <p className="text-body font-semibold">
              {a.syms.length} of {a.of} stocks match
            </p>
            <p>{a.plan.explanation}</p>
            {a.plan.not_covered.length ? <p className="text-warning">Not checked, because this screener has no data for it: {a.plan.not_covered.join("; ")}</p> : null}
            {a.notes.map((n) => (
              <p key={n} className="text-muted-foreground">
                {n}
              </p>
            ))}
          </div>
          <ol className="space-y-1 text-body-sm" aria-label="Stocks left after each rule">
            {a.steps.map((s) => (
              <li key={ruleText(a, s)} className="relative flex justify-between gap-3 overflow-hidden rounded-chip px-2 py-1">
                <span className="absolute inset-y-0 left-0 bg-info/10" style={{ width: `${(s.left / most) * 100}%` }} aria-hidden="true" />
                <span className="relative min-w-0">{ruleText(a, s)}</span>
                <span className="relative font-num font-semibold tabular-nums">{s.left}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </Panel>
  );
}
