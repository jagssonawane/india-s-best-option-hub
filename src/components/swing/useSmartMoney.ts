import { useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { labGet, labInterval, type SmLive } from "@/lib/swing/api";
import { mergePaths, sessionMinute } from "@/lib/swing/calc";

const FULL_EVERY = 30_000;

/** Polled every 4 seconds; the day's full paths only every 30, because they are 1.8 MB. */
export function useSmartMoney(enabled = true) {
  const paths = useRef(new Map<string, [number, number][]>());
  const fullAt = useRef(0);
  return useQuery({
    queryKey: ["swing", "sm/live"],
    queryFn: async ({ signal }) => {
      const full = Date.now() - fullAt.current > FULL_EVERY;
      const d = await labGet<SmLive>("sm/live", { paths: full ? "1" : "0" }, signal);
      if (full && d.stocks.length) fullAt.current = Date.now();
      return mergePaths(d, paths.current, full, sessionMinute());
    },
    enabled,
    refetchInterval: labInterval<SmLive>(4000, (d) => d.stocks.length > 0),
    structuralSharing: false,
    staleTime: 0,
    retry: false,
  });
}
