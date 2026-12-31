/**
 * The chart that opens over whichever swing page the reader is on, as in Market Lab. It lives in the address
 * (?chart=TCS), so the page underneath keeps its place, a reload keeps the chart and Back closes it.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useLab, type SmLive } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import { ChartView, type View } from "./ChartView";
import { withChart, type ChartOptions } from "./useOpenChart";

/** Makes the whole row around a ChartLink open the chart. The row itself needs `relative`. */
export const ROW_LINK = "after:absolute after:inset-0 after:content-[''] focus-visible:after:shadow-focus";

export function ChartLink({ symbol, className, children, ...opts }: ChartOptions & { symbol: string; className?: string; children?: ReactNode }) {
  return (
    <Link to={withChart(useLocation(), symbol, opts)} state={{ popup: true }} className={cn("font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none", className)}>
      {children ?? symbol}
    </Link>
  );
}

export function ChartPopup({ board }: { board?: SmLive }) {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const symbol = params.get("chart")?.toUpperCase();
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!symbol) setFull(false);
  }, [symbol]);
  const own = useLab<SmLive>("sm/live", { paths: "0" }, { every: 12_000, enabled: !!symbol && !board });
  const close = () => (location.state?.popup ? navigate(-1) : navigate(withChart(location, null), { replace: true }));
  const onView = ({ trades, ...rest }: View) => {
    const next: Record<string, string | undefined> = { ...rest, ...(trades === undefined ? {} : { trades: trades ? "1" : undefined }) };
    for (const [k, v] of Object.entries(next)) if (v) params.set(k, v);
    else params.delete(k);
    navigate({ search: params.toString(), hash: location.hash }, { replace: true, state: location.state });
  };
  return (
    <Dialog open={!!symbol} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent
        aria-describedby={undefined}
        onEscapeKeyDown={(e) => {
          if (!full) return;
          e.preventDefault();
          setFull(false);
        }}
        className={cn("ml window block max-h-[94dvh] max-w-[1240px] overflow-hidden p-0 sm:top-[3dvh] sm:max-h-[94dvh]", full && "full")}
      >
        {symbol ? (
          <ChartView
            symbol={symbol}
            onSymbol={(s) => navigate(withChart(location, s, { trades: params.has("trades") }), { replace: true, state: location.state })}
            view={{ tf: params.get("tf") ?? undefined, trades: params.has("trades"), strat: params.get("strat") ?? undefined, exit: params.get("exit") ?? undefined, shape: params.get("shape") ?? undefined }}
            onView={onView}
            full={full}
            onFull={setFull}
            board={board ?? own.data}
            title={
              <DialogTitle asChild>
                <h2>{symbol}</h2>
              </DialogTitle>
            }
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
