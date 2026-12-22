/** Notification hub: which messages go to Telegram and the webhook, to which chat, and how often. */
import { useEffect, useId, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Segmented } from "@/components/strategy/Segmented";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  engineUnavailableText,
  refreshEngineStatus,
  saveHub,
  saveScannerAlerts,
  useEngineState,
  type EngineStatus,
  type HubPatch,
  type NotifyType,
} from "@/lib/alerts/serverEngine";
import { STATIC_FNO_STOCKS, STATIC_SECTOR_OF } from "@/lib/screener/universe";

const GROUPS: Array<{ title: string; rows: Array<{ type: NotifyType; label: string; hint: string }> }> = [
  {
    title: "Alerts and paper trading",
    rows: [
      { type: "alerts", label: "Your alert rules", hint: "Price, IV, PCR and open interest" },
      { type: "paper", label: "Paper trades", hint: "Stops, targets and limit fills" },
    ],
  },
  {
    title: "Intraday scanners",
    rows: [
      { type: "list", label: "Morning watchlist", hint: "After 09:30 for R1 to R3, after 10:15 for Fire and Forget" },
      { type: "signals", label: "New signals", hint: "Entry, stop and target, as they come" },
      { type: "outcomes", label: "Follow-ups", hint: "R3, S2 or S3 reached, stop hit, signal no longer valid" },
      { type: "watch", label: "Watchlist updates", hint: "What is closest to a signal" },
      { type: "trades", label: "Trade updates", hint: "Signals still running. Skipped when there are none" },
      { type: "warnings", label: "Early warnings", hint: "Near a level, half way to R3, or weakening" },
      { type: "summary", label: "End-of-day summary", hint: "Every signal and its result, after 15:15" },
      { type: "health", label: "Prices stopped", hint: "At most once an hour" },
    ],
  },
  {
    title: "Options of scanned stocks",
    rows: [{ type: "options", label: "Option levels", hint: "The option trades above its own R1 or R3" }],
  },
  {
    title: "Evening",
    rows: [{ type: "evening", label: "Evening update", hint: "One message a day" }],
  },
];

const EVERY = ([15, 30, 60] as const).map((m) => ({ value: String(m), label: `${m} min` }));

function Line({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <div className="min-w-0 flex-1 basis-48">
        <div className="text-body-sm font-semibold">{label}</div>
        {hint ? <p className="text-body-sm text-muted-foreground">{hint}</p> : null}
      </div>
      <div className="flex shrink-0 items-center gap-4">{children}</div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-card border border-separator bg-card px-4 py-3">
      <h2 id={id} className="font-display text-headline">
        {title}
      </h2>
      <div className="divide-y divide-separator">{children}</div>
    </section>
  );
}

export function NotificationHub({ onSetUp }: { onSetUp: () => void }) {
  const uid = useId();
  const engine = useEngineState();
  const [busy, setBusy] = useState(false);
  const [time, setTime] = useState<string | null>(null);
  useEffect(() => void refreshEngineStatus(), []);

  const status = engine.status;
  const hub = status?.hub;
  const blocked = engineUnavailableText(engine.availability);
  if (blocked) return <p className="text-body-sm text-muted-foreground">{blocked}</p>;
  if (!status) return <p className="text-body-sm text-muted-foreground">Loading…</p>;
  if (!hub || !status.scanners)
    return (
      <p className="text-body-sm text-muted-foreground">
        Restart the proxy to use this page: it is older than the app.
      </p>
    );

  const run = async (job: Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true);
    const out = await job;
    setBusy(false);
    if (!out.ok) toast.error("Setting not saved", { description: out.error });
  };
  const save = (patch: HubPatch) => void run(saveHub(patch));
  const scanners = status.scanners;
  const saveScanner = (patch: Partial<Pick<NonNullable<EngineStatus["scanners"]>, "r1r3" | "fire">>) =>
    void run(
      saveScannerAlerts({
        r1r3: scanners.r1r3,
        fire: scanners.fire,
        level: scanners.level,
        require: scanners.require,
        ...patch,
        symbols: STATIC_FNO_STOCKS,
        sectors: STATIC_SECTOR_OF,
      }),
    );
  const webhook = status.webhook.enabled && status.webhook.configured;
  const chats = status.telegram.chats ?? [];
  const toggle = (id: string, label: string, checked: boolean, onChange: (on: boolean) => void) => (
    <span className="inline-flex items-center gap-2">
      <Switch id={`${uid}-${id}`} checked={checked} disabled={busy} onCheckedChange={onChange} />
      <Label htmlFor={`${uid}-${id}`} className="text-body-sm">
        {label}
      </Label>
    </span>
  );

  return (
    <div className="max-w-3xl space-y-4" data-testid="notification-hub">
      {!status.enabled ? (
        <p className="text-body-sm text-warning">
          Background alerts are switched off, so nothing is sent. Turn them on in Channels.
        </p>
      ) : null}
      <Panel title="Send to">
        {status.telegram.configured ? (
          chats.map((c, i) => (
            <Line
              key={c.label}
              label={c.kind === "group" ? "Telegram group" : "Telegram private chat"}
              hint={`Chat ${c.label}`}
            >
              {toggle(`chat-${i}`, c.on ? "On" : "Off", c.on, (on) =>
                save({ chats: chats.map((x, k) => (k === i ? on : x.on)) }),
              )}
            </Line>
          ))
        ) : (
          <Line label="Telegram" hint="Not set up yet">
            <Button size="sm" variant="outline" onClick={onSetUp}>
              Set up
            </Button>
          </Line>
        )}
        {webhook ? (
          <Line label="Webhook" hint={status.webhook.host}>
            <Badge variant="bullish">On</Badge>
          </Line>
        ) : null}
      </Panel>

      {GROUPS.map((g) => (
        <Panel key={g.title} title={g.title}>
          {g.title === "Intraday scanners" ? (
            <Line label="Scanners to run" hint="None of the messages below come without one">
              {toggle("r1r3", "R1 to R3", scanners.r1r3, (r1r3) => saveScanner({ r1r3 }))}
              {toggle("fire", "Fire and Forget", scanners.fire, (fire) => saveScanner({ fire }))}
            </Line>
          ) : null}
          {g.rows.map(({ type, label, hint }) => (
            <Line key={type} label={label} hint={hint}>
              {type === "watch" || type === "trades" ? (
                <Segmented
                  ariaLabel={`${label}: how often`}
                  value={String(type === "watch" ? hub.watchEvery : hub.tradesEvery)}
                  options={EVERY}
                  onChange={(v) => save(type === "watch" ? { watchEvery: Number(v) } : { tradesEvery: Number(v) })}
                />
              ) : null}
              {(["telegram", "webhook"] as const)
                .filter((ch) => ch === "telegram" || webhook)
                .map((ch) => (
                  <Switch
                    key={ch}
                    aria-label={`${label} on ${ch === "telegram" ? "Telegram" : "the webhook"}`}
                    title={ch === "telegram" ? "Telegram" : "Webhook"}
                    checked={hub.types[type][ch]}
                    disabled={busy}
                    onCheckedChange={(on) => save({ types: { [type]: { [ch]: on } } })}
                  />
                ))}
            </Line>
          ))}
          {g.title === "Options of scanned stocks" ? (
            <>
              <Line label="Option strike" hint="Adds the matching call or put to lists and signals">
                <Switch
                  aria-label="Option strike"
                  checked={hub.strikes}
                  disabled={busy}
                  onCheckedChange={(strikes) => save({ strikes })}
                />
              </Line>
              {hub.optionNote ? <p className="py-2 text-body-sm text-warning">{hub.optionNote}</p> : null}
            </>
          ) : null}
          {g.title === "Evening" ? (
            <>
              <Line label="Contents">
                {toggle("rotation", "Sector rotation", hub.rotation, (rotation) => save({ rotation }))}
                {toggle("backtests", "Finished backtests", hub.backtests, (backtests) => save({ backtests }))}
              </Line>
              <Line label="Time" hint="IST, from 16:00. Sent later if the proxy starts later">
                <Input
                  type="time"
                  aria-label="Evening update time"
                  min="16:00"
                  max="23:59"
                  className="w-32"
                  value={time ?? hub.eveningAt}
                  onChange={(e) => setTime(e.target.value)}
                  onBlur={() => {
                    if (time && time !== hub.eveningAt) save({ eveningAt: time });
                    setTime(null);
                  }}
                />
              </Line>
              {hub.eveningError ? (
                <p className="py-2 text-body-sm text-warning">Sector rotation is not ready: {hub.eveningError}</p>
              ) : null}
            </>
          ) : null}
        </Panel>
      ))}
      <p className="text-body-sm text-muted-foreground">
        Sent by the proxy on this computer, also with the app closed. Prices are delayed. New signals and follow-ups
        stay in the background log even when switched off here.
      </p>
    </div>
  );
}
