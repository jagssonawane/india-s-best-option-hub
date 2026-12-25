import { useEffect, useId, useState, type FormEvent } from "react";
import { Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/PageHeader";
import { Panel, TextLink } from "@/components/swing/parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { clearTelegram, engineUnavailableText, refreshEngineStatus, saveBot, sendTelegramTest, useEngineState, type TelegramBot } from "@/lib/alerts/serverEngine";

function BotForm({ bot, onDone }: { bot?: TelegramBot; onDone?: () => void }) {
  const uid = useId();
  const [name, setName] = useState(bot?.name ?? "");
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const out = await saveBot({ id: bot?.id ?? "new", name, token, chatId });
    setBusy(false);
    if (!out.ok) return void toast.error("Bot not saved", { description: out.error });
    setName("");
    setToken("");
    setChatId("");
    toast.success("Bot saved", { description: "Send a test message to check it." });
    onDone?.();
  };
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
      <div>
        <Label htmlFor={`${uid}-n`}>Name</Label>
        <Input id={`${uid}-n`} maxLength={30} value={name} onChange={(e) => setName(e.target.value)} placeholder="Forex alerts" autoComplete="off" />
      </div>
      <div>
        <Label htmlFor={`${uid}-t`}>Bot token</Label>
        <Input id={`${uid}-t`} type="password" autoComplete="off" spellCheck={false} value={token} onChange={(e) => setToken(e.target.value)} placeholder={bot ? "Saved. Type only to replace it" : "123456789:AA…"} />
      </div>
      <div className="sm:col-span-2">
        <Label htmlFor={`${uid}-c`}>Chat IDs</Label>
        <Input id={`${uid}-c`} autoComplete="off" spellCheck={false} value={chatId} onChange={(e) => setChatId(e.target.value)} placeholder={bot ? `Saved: ${bot.chats.map((c) => c.label).join(", ")}. Type only to replace them` : "-1001234567890, 42424242"} />
        <p className="mt-1 text-body-sm text-muted-foreground">Up to five, with commas. Groups start with -100; channels can be @name.</p>
      </div>
      <Button type="submit" className="justify-self-start" disabled={busy || (!bot && (!token.trim() || !chatId.trim()))}>
        {bot ? "Save changes" : "Add bot"}
      </Button>
    </form>
  );
}

export default function TelegramBots() {
  useDocumentTitle("Telegram bots");
  const engine = useEngineState();
  const [edit, setEdit] = useState<TelegramBot | null>(null);
  const [gone, setGone] = useState<TelegramBot | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => void refreshEngineStatus(), []);
  const blocked = engineUnavailableText(engine.availability);
  const bots = engine.status?.telegram.bots ?? [];
  const uses = (id: string) => Object.values(engine.status?.hub?.types ?? {}).filter((t) => t.telegram && t.bot === id).length;
  const test = async (b: TelegramBot) => {
    setBusy(true);
    const out = await sendTelegramTest(b.id);
    setBusy(false);
    if (out.ok) toast.success("Test message sent", { description: `Check the chats of ${b.name}.` });
    else toast.error("Test message failed", { description: out.error });
  };
  return (
    <div className="max-w-3xl space-y-3 pb-4">
      <PageHeader variant="compact" title="Telegram bots" description="The bots that carry your alerts, each with its own chats. Alerts and every Publish button let you choose one of them." />
      {blocked ? (
        <p className="text-body-sm text-warning">{blocked}</p>
      ) : (
        <>
          {bots.map((b) => (
            <Panel
              key={b.id}
              title={b.name}
              note={`Bot ID ${b.botId}`}
            >
              <ul className="flex flex-wrap gap-2 text-body-sm">
                {b.chats.map((c, i) => (
                  <li key={i}>
                    <Badge variant={c.on ? "bullish" : "neutral"}>
                      {c.kind === "group" ? "Group" : "Private"} {c.label}
                      {c.on ? "" : ", off"}
                    </Badge>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-body-sm text-muted-foreground">
                {uses(b.id) ? `${uses(b.id)} kind${uses(b.id) === 1 ? "" : "s"} of alert go only to this bot.` : "No alert is sent only to this bot."} <TextLink to="/alerts?tab=notifications">Choose per alert</TextLink>
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => void test(b)}>
                  <Send aria-hidden="true" /> Send test message
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEdit(b)}>
                  Change
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setGone(b)}>
                  <Trash2 aria-hidden="true" /> Remove
                </Button>
              </div>
            </Panel>
          ))}
          {bots.length < 5 ? (
            <Panel title={bots.length ? "Add another bot" : "Add your first bot"}>
              <BotForm />
              <ol className="mt-3 list-decimal space-y-1 pl-5 text-body-sm text-muted-foreground">
                <li>In Telegram, write /newbot to @BotFather and copy the token it gives you.</li>
                <li>Send /start to your new bot, or add it to your group or channel.</li>
                <li>Your own chat ID comes from @userinfobot. For a group, add that bot for a moment and it shows the ID.</li>
              </ol>
            </Panel>
          ) : null}
          <p className="text-body-sm text-muted-foreground">Tokens stay on this computer in a file only you can read. They never come back to the browser, so chats are shown by their last digits.</p>
        </>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change {edit?.name}</DialogTitle>
            <DialogDescription>Empty fields keep what is saved.</DialogDescription>
          </DialogHeader>
          {edit ? <BotForm bot={edit} onDone={() => setEdit(null)} /> : null}
        </DialogContent>
      </Dialog>
      <Dialog open={!!gone} onOpenChange={(o) => !o && setGone(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {gone?.name}?</DialogTitle>
            <DialogDescription>Its token and chats are deleted from this computer. Alerts sent only to this bot are switched off, not moved to another one.</DialogDescription>
          </DialogHeader>
          <Button
            variant="destructive"
            className="justify-self-start"
            onClick={async () => {
              if (gone && (await clearTelegram(gone.id))) toast.success(`${gone.name} removed`);
              setGone(null);
            }}
          >
            Remove bot
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
