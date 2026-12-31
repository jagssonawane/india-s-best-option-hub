import type { FxLength } from "@/lib/desk/api";

/** Shortest first. */
export const LENGTHS: { value: FxLength; label: string }[] = [
  { value: "1m", label: "1m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "30m", label: "30m" },
  { value: "60m", label: "1H" },
  { value: "4h", label: "4H" },
  { value: "1d", label: "1D" },
];
