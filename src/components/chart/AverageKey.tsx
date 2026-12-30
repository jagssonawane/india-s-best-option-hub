import { AVERAGE_INKS } from "./averageInks";

/** Which line on the chart is which average of the strategy. */
export function AverageKey({ averages }: { averages: readonly string[] }) {
  if (!averages.length) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 text-body-sm" role="group" aria-label="Averages of the strategy">
      {averages.map((a, i) => (
        <span key={a} className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <span aria-hidden className="h-0.5 w-4 rounded-full" style={{ background: `var(--ml-${AVERAGE_INKS[i % AVERAGE_INKS.length]})` }} />
          {a}
        </span>
      ))}
    </span>
  );
}
