import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { istDateString, nowIST } from "@/lib/options";
import { useStocks } from "@/lib/portfolio/api";
import { buildLedger, type InfoMap } from "@/lib/portfolio/ledger";
import { DEMO_ID } from "@/lib/portfolio/demo";
import { loadPortfolios, PORTFOLIO_KEY, savePortfolios, type Portfolio, type PortfolioState } from "@/lib/portfolio/store";

const NONE: InfoMap = new Map();

/** The portfolios of this browser, the chosen ones matched into lots and gains, and the facts of their stocks. */
export function usePortfolio() {
  const [state, set] = useState(loadPortfolios);
  const save = useCallback((next: PortfolioState) => {
    set(next);
    if (!savePortfolios(next)) toast.error("Not saved: the browser has no room left.", { description: "Save a backup file before you close this page." });
  }, []);
  useEffect(() => {
    // Another tab of the app saved.
    const read = (e: StorageEvent) => e.key === PORTFOLIO_KEY && set(loadPortfolios());
    window.addEventListener("storage", read);
    return () => window.removeEventListener("storage", read);
  }, []);

  // Invented trades never count with real ones.
  const chosen = useMemo(() => (state.active === "all" ? state.portfolios.filter((p) => p.id !== DEMO_ID) : state.portfolios.filter((p) => p.id === state.active)), [state]);
  const symbols = useMemo(() => [...new Set(state.portfolios.flatMap((p) => p.txns.map((t) => t.symbol)))].sort(), [state]);
  const today = istDateString();
  const { hh, mm } = nowIST();
  const minute = hh * 60 + mm;
  const weekend = [0, 6].includes(new Date(`${today}T00:00:00Z`).getUTCDay());
  const live = !weekend && minute >= 555 && minute <= 935;
  const stocks = useStocks(symbols, live);
  const info = stocks.data ?? NONE;
  const ledger = useMemo(() => buildLedger(chosen, info, today), [chosen, info, today]);
  const txns = useMemo(() => chosen.flatMap((p) => p.txns), [chosen]);
  const update = (id: string, change: (p: Portfolio) => Portfolio) => save({ ...state, portfolios: state.portfolios.map((p) => (p.id === id ? change(p) : p)) });
  return { state, save, update, chosen, one: chosen.length === 1 ? chosen[0] : null, today, live, stocks, info, ledger, txns };
}
export type PortfolioView = ReturnType<typeof usePortfolio>;
