/** Alerts on portfolio stocks. The proxy checks them, so they come with this page closed. */
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { EmptyState, Panel } from "@/components/positions/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { engineUnavailableText, refreshEngineStatus, saveStockAlerts, useEngineState, type StockAlert } from "@/lib/alerts/serverEngine";
import { formatDateIST, formatINR, formatTimeIST } from "@/lib/options";
import { cleanSymbol } from "@/lib/portfolio/import";
import { newId } from "@/lib/portfolio/store";
import { Field } from "./AddData";

export interface AlertDraft {
  symbol: string;
  kind: StockAlert["kind"];
  value: string;
  note: string;
}
const KINDS: Record<StockAlert["kind"], string> = { above: "Price at or above", below: "Price at or below", move: "Moves in a day by %", date: "On a date" };
const textOf = (a: StockAlert) => (a.kind === "date" ? `On ${formatDateIST(String(a.value))}` : a.kind === "move" ? `Moves ${a.value}% or more in a day` : `${KINDS[a.kind]} ${formatINR(Number(a.value), { decimals: 2 })}`);

export function StockAlerts({ draft, setDraft, symbols }: { draft: AlertDraft; setDraft: (d: AlertDraft) => void; symbols: string[] }) {
  const engine = useEngineState();
  const [busy, setBusy] = useState(false);
  useEffect(() => void refreshEngineStatus(), []);

  const blocked = engineUnavailableText(engine.availability);
  const stocks = engine.status?.stocks;
  if (blocked) return <EmptyState title="Alerts need the proxy">{blocked}</EmptyState>;
  if (!engine.status) return <EmptyState title="Loading the alerts…" />;
  if (!stocks) return <EmptyState title="Restart the app to use these alerts">The running proxy is older than this page.</EmptyState>;

  const save = async (alerts: StockAlert[], done?: string) => {
    setBusy(true);
    const r = await saveStockAlerts(alerts);
    setBusy(false);
    if (!r.ok) toast.error(r.error);
    else if (done) toast.success(done);
    return r.ok;
  };
  const symbol = cleanSymbol(draft.symbol);
  const valid = !!symbol && (draft.kind === "date" ? !!draft.value : Number(draft.value) > 0);
  const { telegram, webhook, hub } = engine.status;
  const type = hub?.types.portfolio;
  const reaches = (telegram.configured && type?.telegram) || (webhook.configured && type?.webhook);

  return (
    <Panel
      title="Alerts on your stocks"
      subtitle={
        <>
          Checked every 5 minutes in trading hours{stocks.checkedAt ? `, last at ${formatTimeIST(stocks.checkedAt)}` : ""}. They are a message type of their own: choose their bot under{" "}
          <Link to="/alerts?tab=notifications" className="text-primary-ink underline-offset-4 hover:underline">
            Alerts, Notifications
          </Link>
          .
        </>
      }
    >
      <form
        className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_2fr_auto]"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          const alert: StockAlert = { id: newId(), symbol, kind: draft.kind, value: draft.kind === "date" ? draft.value : Number(draft.value), enabled: true, note: draft.note };
          if (await save([...stocks.alerts, alert], `Alert on ${symbol} saved`)) setDraft({ ...draft, value: "", note: "" });
        }}
      >
        <Field label="Stock">
          {(id) => (
            <>
              <Input id={id} list={`${id}-list`} placeholder="INFY" value={draft.symbol} onChange={(e) => setDraft({ ...draft, symbol: e.target.value })} />
              <datalist id={`${id}-list`}>
                {symbols.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Tell me when">
          {(id) => (
            <Select value={draft.kind} onValueChange={(kind) => setDraft({ ...draft, kind: kind as StockAlert["kind"], value: "" })}>
              <SelectTrigger id={id}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(KINDS).map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </Field>
        <Field label={draft.kind === "date" ? "Date" : draft.kind === "move" ? "Percent" : "Price"}>{(id) => <Input id={id} type={draft.kind === "date" ? "date" : "number"} min={draft.kind === "date" ? undefined : "0"} step="any" value={draft.value} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />}</Field>
        <Field label="Note in the message">{(id) => <Input id={id} maxLength={120} value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />}</Field>
        <Button type="submit" disabled={!valid || busy}>
          Add alert
        </Button>
      </form>
      {!reaches ? <p className="mt-3 text-body-sm text-warning">No Telegram chat or webhook takes these messages now. They are only written to the alert log.</p> : null}
      {stocks.error ? <p className="mt-3 text-body-sm text-warning">{stocks.error}</p> : null}
      <ul className="mt-3 divide-y divide-separator">
        {stocks.alerts.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <span className="font-semibold">{a.symbol}</span> {textOf(a)}
              <span className="block text-body-sm text-muted-foreground">
                {[a.note, stocks.hits[a.id] && `came on ${formatDateIST(stocks.hits[a.id])}`].filter(Boolean).join(" · ")}
              </span>
            </div>
            <Label className="sr-only" htmlFor={`alert-${a.id}`}>
              {a.symbol} {textOf(a)}
            </Label>
            <Switch id={`alert-${a.id}`} checked={a.enabled} disabled={busy} onCheckedChange={(enabled) => void save(stocks.alerts.map((x) => (x.id === a.id ? { ...x, enabled } : x)))} />
            <Button size="icon" variant="ghost" disabled={busy} aria-label={`Delete the alert on ${a.symbol}`} onClick={() => void save(stocks.alerts.filter((x) => x.id !== a.id))}>
              <Trash2 aria-hidden="true" />
            </Button>
          </li>
        ))}
        {!stocks.alerts.length ? <li className="py-3 text-body-sm text-muted-foreground">No alerts yet.</li> : null}
      </ul>
    </Panel>
  );
}
