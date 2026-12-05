import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { refreshFnoList, useFnoUniverse } from "@/lib/fnoUniverse";
import { formatDateIST } from "@/lib/options";

const names = (list: string[]) => (list.length > 6 ? `${list.slice(0, 6).join(", ")} and ${list.length - 6} more` : list.join(", "));

/** Fetches NSE's F&O index and stock list again. The list changes a few times a year, so this is by hand. */
export function RefreshFnoListButton() {
  const { asOf } = useFnoUniverse();
  const [busy, setBusy] = useState(false);

  const refresh = async () => {
    setBusy(true);
    try {
      const r = await refreshFnoList();
      const changes = [r.added.length && `New: ${names(r.added)}.`, r.removed.length && `Removed: ${names(r.removed)}.`].filter(Boolean).join(" ");
      toast.success(`F&O list updated: ${r.total} indices and stocks`, { description: changes || "No new or removed symbols." });
    } catch (e) {
      toast.error("Could not refresh the F&O list", { description: `${e instanceof Error ? e.message : "Unknown error"}. The list on screen is unchanged.` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      variant="outline"
      size="sm"
      onClick={refresh}
      disabled={busy}
      title={asOf ? `Fetch NSE's F&O indices, stocks and lot sizes again. Last fetched ${formatDateIST(new Date(asOf))}.` : "Fetch NSE's F&O indices, stocks and lot sizes."}
    >
      <RefreshCw className={busy ? "animate-spin" : undefined} />
      Refresh F&amp;O list
    </Button>
  );
}
