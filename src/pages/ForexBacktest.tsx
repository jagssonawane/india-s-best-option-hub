import { RulesBacktest } from "@/components/backtest/RulesBacktest";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";

export default function ForexBacktest() {
  useDocumentTitle("Forex backtester");
  return <RulesBacktest market="fx" modeSwitch={null} />;
}
