import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FxCompare } from "@/components/backtest/FxCompare";
import { RulesBacktest } from "@/components/backtest/RulesBacktest";
import { Segmented } from "@/components/strategy/Segmented";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

type Mode = "all" | "one";

export default function ForexBacktest() {
  useDocumentTitle("Forex backtester");
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("strategy") ? "one" : "all"); // links from the playbook name a strategy
  const modes = (
    <Segmented<Mode>
      ariaLabel="What to test"
      value={mode}
      onChange={setMode}
      options={[
        { value: "all", label: "All strategies" },
        { value: "one", label: "One strategy" },
      ]}
    />
  );
  return mode === "all" ? <FxCompare modeSwitch={modes} /> : <RulesBacktest market="fx" modeSwitch={modes} />;
}
