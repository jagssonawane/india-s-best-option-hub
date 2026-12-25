import { Maximize2, Minimize2 } from "lucide-react";
import { Button } from "@/components/ui/button";

export function FullWindowButton({ full, onChange }: { full: boolean; onChange: (full: boolean) => void }) {
  const Icon = full ? Minimize2 : Maximize2;
  return (
    <Button type="button" variant="secondary" size="sm" aria-pressed={full} onClick={() => onChange(!full)}>
      <Icon aria-hidden="true" /> {full ? "Smaller" : "Full window"}
    </Button>
  );
}
