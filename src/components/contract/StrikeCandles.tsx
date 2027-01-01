/** Candles of one option from Zerodha: asked for when the strike is opened, the candle size changes or Refresh is pressed, never by a timer. */
import { Suspense, lazy, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CandlestickChart, Loader2, RefreshCw } from "lucide-react";
import { FullWindowButton } from "@/components/chart/FullWindowButton";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DEFAULT_STUDIES } from "@/lib/chart/studies";
import type { ContractKey } from "@/lib/history/contractSeries";
import { fetchBrokerProxy, preferredKite } from "@/lib/marketApi";
import { formatDateIST, formatTimeIST, istDateString } from "@/lib/options";
import type { Candle, LabChart } from "@/lib/swing/api";
import { cn } from "@/lib/utils";
import { EmptyState, Panel } from "./ContractUi";
import "@/components/swing/smart-money.css";

const SmartChart = lazy(() => import("@/components/swing/SmartChart").then((m) => ({ default: m.SmartChart })));

/** Calendar days per request, within the proxy's limit of 60 for candles inside a day. */
const SIZES = [
  { tf: "1m", label: "1m", days: 5 },
  { tf: "5m", label: "5m", days: 15 },
  { tf: "15m", label: "15m", days: 30 },
  { tf: "60m", label: "1h", days: 60 },
  { tf: "1d", label: "1D", days: 365 },
] as const;
type Size = (typeof SIZES)[number]["tf"];
const NO_STUDIES = { ...DEFAULT_STUDIES, ema50: false, ema200: false };
const NO_LAYERS = {};

interface Instrument { token: string; exchange: string; strike: number; optionType: string }

export async function strikeCandles(k: ContractKey, tf: Size): Promise<Candle[]> {
  const kite = preferredKite() ?? { brokerId: "kitecli", values: {} };
  const list = await fetchBrokerProxy<{ data?: Instrument[] }>(kite, "instruments", { underlying: k.symbol, expiry: k.expiry });
  const own = list.data?.find((i) => i.strike === k.strike && i.optionType === k.type);
  if (!own) throw new Error("Zerodha does not list this contract.");
  const days = SIZES.find((s) => s.tf === tf)!.days;
  const answer = await fetchBrokerProxy<{ data?: Candle[] }>(kite, "historical", {
    token: own.token,
    exchange: own.exchange,
    interval: tf,
    from: istDateString(new Date(Date.now() - days * 86_400_000)),
    to: istDateString(new Date()),
  });
  return answer.data ?? [];
}

export function StrikeCandles({ k }: { k: ContractKey }) {
  const [tf, setTf] = useState<Size>("5m");
  const [full, setFull] = useState(false);
  const sym = `${k.symbol} ${k.expiry} ${k.strike} ${k.type}`;
  const q = useQuery({
    queryKey: ["strike-candles", sym, tf],
    queryFn: () => strikeCandles(k, tf),
    staleTime: 60_000,
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  });
  const data = useMemo(() => (q.data?.length ? ({ sym, tf, ltp: null, prev: null, meta: {}, candles: q.data, read: null } as unknown as LabChart) : null), [q.data, sym, tf]);
  const last = q.data?.at(-1);
  const at = last ? last.time * 1000 : 0;
  return (
    <Panel
      title={
        <>
          <CandlestickChart className="h-4 w-4 text-primary-ink" aria-hidden="true" /> Option price candles
        </>
      }
      subtitle={last ? `Zerodha, read at ${formatTimeIST(q.dataUpdatedAt)} · last candle ${formatDateIST(istDateString(new Date(at)))}${tf === "1d" ? "" : `, ${formatTimeIST(at)}`}` : "From Zerodha, with volume"}
      actions={
        <>
          <ToggleGroup type="single" value={tf} onValueChange={(v) => v && setTf(v as Size)} aria-label="Candle size">
            {SIZES.map((s) => (
              <ToggleGroupItem key={s.tf} value={s.tf} size="sm">
                {s.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>
            {q.isFetching ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />} Refresh
          </Button>
          <FullWindowButton full={full} onChange={setFull} />
        </>
      }
      className={full ? "fixed inset-2 z-50" : undefined}
    >
      {q.isError && data ? <p role="alert" className="mb-2 text-body-sm text-destructive">Zerodha did not answer, so these are the candles read before.</p> : null}
      {data ? (
        <div role="img" aria-label={`Candle chart of ${sym}`} className={cn("ml relative", full ? "h-[calc(100dvh-130px)]" : "h-[360px] md:h-[440px]")}>
          <Suspense fallback={<Skeleton className="h-full w-full" />}>
            <SmartChart data={data} layers={NO_LAYERS} all={false} trades={null} hot={null} live={null} goTo={null} studies={NO_STUDIES} />
          </Suspense>
        </div>
      ) : q.isPending ? (
        <Skeleton className="h-[360px] w-full md:h-[440px]" role="status" aria-label="Loading candles" />
      ) : (
        <EmptyState icon={<CandlestickChart className="h-6 w-6" aria-hidden="true" />} title={q.isError ? "Zerodha gave no candles" : "No trades in this contract yet"}>
          {q.isError ? `${q.error.message} If the login has ended, run "kite auth login" again, then press Refresh.` : "Try a larger candle size, or a strike nearer to the price."}
        </EmptyState>
      )}
    </Panel>
  );
}
