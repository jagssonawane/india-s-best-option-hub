import { useState } from "react";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartPopup } from "@/components/swing/ChartPopup";
import { SentAlerts } from "./SentAlerts";
import { FX_ALERTS, NK_ALERTS, NK_UPDATES, SWING_ALERTS } from "./alertLinks";

const KINDS = { all: null, fx: FX_ALERTS, swing: SWING_ALERTS, nk: NK_ALERTS, updates: NK_UPDATES };
type Kind = keyof typeof KINDS;

/** Every message, on the Alerts page. */
export default function SentAlertsTab() {
  const [kind, setKind] = useState<Kind>("all");
  return (
    <>
      <SentAlerts
        types={KINDS[kind]}
        updates={kind === "updates"}
        limit={100}
        className="max-h-[70vh]"
        actions={
          <Segmented<Kind>
            ariaLabel="Which alerts"
            size="md"
            value={kind}
            onChange={setKind}
            options={[
              { value: "all", label: "All" },
              { value: "fx", label: "Forex" },
              { value: "swing", label: "Swing stocks" },
              { value: "nk", label: "NK screener" },
              { value: "updates", label: "5-minute updates" },
            ]}
          />
        }
      />
      <ChartPopup />
    </>
  );
}
