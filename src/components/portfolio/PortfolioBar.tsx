/** Choose, add, rename and delete portfolios, and keep a backup file of them and of the stock journal. */
import { useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { downloadText } from "@/components/positions/helpers";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DEMO_ID, demoPortfolio } from "@/lib/portfolio/demo";
import { loadStockJournal, parseStockJournal, saveStockJournal } from "@/lib/portfolio/journal";
import { newId, parsePortfolios, type PortfolioState } from "@/lib/portfolio/store";
import type { PortfolioView } from "./usePortfolio";

/** Opens the demo portfolio beside the reader's own, and makes it the first time. */
export function showDemo({ state, save }: PortfolioView) {
  const have = state.portfolios.some((p) => p.id === DEMO_ID);
  save({ ...state, portfolios: have ? state.portfolios : [...state.portfolios, demoPortfolio()], active: DEMO_ID });
}

export function PortfolioBar({ view }: { view: PortfolioView }) {
  const { state, save, one, today } = view;
  const [naming, setNaming] = useState<{ id: string | null; name: string } | null>(null);
  const [ask, setAsk] = useState<{ title: string; text: string; action: string; run: () => void } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const saveName = () => {
    const name = naming?.name.trim();
    if (!naming || !name) return;
    if (naming.id) view.update(naming.id, (p) => ({ ...p, name }));
    else {
      const id = newId();
      save({ ...state, portfolios: [...state.portfolios, { id, name, txns: [], events: {} }], active: id });
    }
    setNaming(null);
  };
  const restore = async (f: File) => {
    let next: PortfolioState | null = null;
    let journal = null;
    try {
      const o = JSON.parse(await f.text()) as { portfolios?: unknown; journal?: unknown };
      next = parsePortfolios(JSON.stringify(o.portfolios ?? null));
      journal = parseStockJournal(JSON.stringify(o.journal ?? null));
    } catch {
      next = null;
    }
    if (!next) return void toast.error("This is not a backup of the portfolio page.");
    const count = next.portfolios.reduce((a, p) => a + p.txns.length, 0);
    setAsk({
      title: "Restore this backup?",
      text: `It has ${next.portfolios.length} portfolio${next.portfolios.length === 1 ? "" : "s"} with ${count} transactions${journal ? " and the stock journal" : ""}. What is on this page now is replaced.`,
      action: "Restore",
      run: () => {
        save(next);
        if (journal) saveStockJournal(journal);
      },
    });
  };

  return (
    <div className="flex items-center gap-2">
      <Select value={state.active} onValueChange={(active) => save({ ...state, active })}>
        <SelectTrigger className="w-44" aria-label="Portfolio">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {state.portfolios.filter((p) => p.id !== DEMO_ID).length > 1 ? <SelectItem value="all">All portfolios</SelectItem> : null}
          {state.portfolios.map((p) => (
            <SelectItem key={p.id} value={p.id}>
              {p.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="icon" aria-label="Portfolio options">
            <MoreHorizontal aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setNaming({ id: null, name: "" })}>New portfolio</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => showDemo(view)}>Demo portfolio</DropdownMenuItem>
          <DropdownMenuItem disabled={!one} onSelect={() => one && setNaming({ id: one.id, name: one.name })}>
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!one || state.portfolios.length < 2}
            onSelect={() =>
              one &&
              setAsk({
                title: `Delete “${one.name}”?`,
                text: `Its ${one.txns.length} transactions are deleted from this browser. This cannot be undone.`,
                action: "Delete",
                run: () => {
                  const portfolios = state.portfolios.filter((p) => p.id !== one.id);
                  save({ ...state, portfolios, active: portfolios[0].id });
                },
              })
            }
          >
            Delete
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => downloadText(`portfolio-backup-${today}.json`, JSON.stringify({ portfolios: state, journal: loadStockJournal() }))}>Save a backup file</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => file.current?.click()}>Restore a backup file</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label="Backup file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void restore(f);
        }}
      />

      <Dialog open={!!naming} onOpenChange={(o) => !o && setNaming(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{naming?.id ? "Rename portfolio" : "New portfolio"}</DialogTitle>
            <DialogDescription>For example one per broker, or one per family member.</DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveName();
            }}
          >
            <Input autoFocus aria-label="Name" maxLength={60} value={naming?.name ?? ""} onChange={(e) => setNaming((n) => n && { ...n, name: e.target.value })} />
            <DialogFooter className="mt-4">
              <Button type="submit" disabled={!naming?.name.trim()}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={!!ask} onOpenChange={(o) => !o && setAsk(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.title}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.text}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => ask?.run()}>{ask?.action}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
