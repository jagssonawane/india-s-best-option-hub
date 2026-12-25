/** Send something from a page to Telegram: choose the bot, change the words, send. Nothing leaves without that last click. */
import { useId, useState } from "react";
import { Send } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { engineUnavailableText, publishTelegram, refreshEngineStatus, useEngineState, type TelegramBot } from "@/lib/alerts/serverEngine";

/** "" is every bot; Radix has no empty value, hence "all". */
export function BotSelect({ bots, value, onChange, label, className, disabled }: { bots: readonly TelegramBot[]; value: string; onChange: (id: string) => void; label: string; className?: string; disabled?: boolean }) {
  return (
    <Select value={value || "all"} onValueChange={(v) => onChange(v === "all" ? "" : v)} disabled={disabled}>
      <SelectTrigger aria-label={label} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {bots.length === 1 ? null : <SelectItem value="all">Every bot</SelectItem>}
        {bots.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {b.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function PublishButton({ title, text, compact = false }: { title: string; text: string; compact?: boolean }) {
  const uid = useId();
  const engine = useEngineState();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [bot, setBot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bots = engine.status?.telegram.bots ?? [];
  const chosen = bot ?? bots[0]?.id ?? "";
  const blocked = engineUnavailableText(engine.availability);
  const show = () => {
    setDraft(text);
    setOpen(true);
    void refreshEngineStatus();
  };
  const send = async () => {
    setBusy(true);
    const out = await publishTelegram({ bot: chosen, title, text: draft });
    setBusy(false);
    if (!out.ok) return void toast.error("Not published", { description: out.error });
    toast.success("Published to Telegram");
    setOpen(false);
  };
  return (
    <>
      <Button size="pill" variant="secondary" onClick={show} aria-label={`Publish ${title}`} title="Publish to Telegram">
        <Send aria-hidden="true" /> {compact ? null : "Publish"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>Sent to Telegram as written below, to every chat of the bot that is switched on.</DialogDescription>
          </DialogHeader>
          {bots.length ? (
            <div className="space-y-3">
              <BotSelect bots={bots} value={chosen} onChange={setBot} label="Bot to publish with" />
              <div>
                <Label htmlFor={uid}>Message</Label>
                <Textarea id={uid} rows={8} maxLength={3500} value={draft} onChange={(e) => setDraft(e.target.value)} />
              </div>
              <Button onClick={() => void send()} disabled={busy || !draft.trim()}>
                <Send aria-hidden="true" /> Send
              </Button>
            </div>
          ) : (
            <p className="text-body-sm">
              {blocked ?? (
                <>
                  No Telegram bot is set up yet.{" "}
                  <Link to="/telegram" className="font-semibold underline">
                    Add one in Settings
                  </Link>
                  .
                </>
              )}
            </p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
