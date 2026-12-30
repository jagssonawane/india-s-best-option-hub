/** Puts the indicator lines on a lightweight-charts chart, and remembers which ones the reader chose. */
import { useState } from "react";
import { LineSeries, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type SeriesType, type Time } from "lightweight-charts";
import { DEFAULT_STUDIES, STUDIES, type Studies, type Study, type StudyLine } from "@/lib/chart/studies";

const KEY = "mc_chart_studies_v1";
function read(): Studies {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Studies>;
    return Object.fromEntries(STUDIES.map(({ key }) => [key, typeof saved[key] === "boolean" ? saved[key] : DEFAULT_STUDIES[key]])) as Studies;
  } catch {
    return DEFAULT_STUDIES;
  }
}
/** The chosen indicators, the same on every chart. */
export function useStudies(): [Studies, (key: Study) => void] {
  const [on, setOn] = useState(read);
  const toggle = (key: Study) => {
    const next = { ...on, [key]: !on[key] };
    setOn(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* blocked storage */
    }
  };
  return [on, toggle];
}

export type StudyColors = Record<Study, string> & { averages?: readonly string[] };
const COLOR_OF: Record<string, Study> = { ema50: "ema50", ema200: "ema200", bbu: "bb", bbm: "bb", bbl: "bb", vwap: "vwap" };

/** One chart's indicator series. A refresh updates them in place; a removed chart takes them with it. */
export class StudyLayer {
  private series = new Map<StudyLine["key"], ISeriesApi<"Line">>();
  private prices: IPriceLine[] = [];
  constructor(
    private chart: IChartApi,
    private main: ISeriesApi<SeriesType>,
  ) {}
  show(lines: readonly StudyLine[], pivots: readonly (readonly [string, number])[], colors: StudyColors, decimals: number) {
    for (const [key, s] of this.series)
      if (!lines.some((l) => l.key === key)) {
        this.chart.removeSeries(s);
        this.series.delete(key);
      }
    for (const l of lines) {
      const average = l.key.startsWith("avg");
      const color = average ? colors.averages![Number(l.key.slice(3)) % colors.averages!.length] : colors[COLOR_OF[l.key]];
      let s = this.series.get(l.key);
      if (!s) {
        // The candles alone set the price scale: a far-off average must not flatten them.
        s = this.chart.addSeries(LineSeries, { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null });
        this.series.set(l.key, s);
      }
      s.applyOptions({ color, lineWidth: average || l.key === "ema200" ? 2 : 1, lineStyle: l.key === "bbm" || l.key === "vwap" ? LineStyle.Dashed : LineStyle.Solid });
      s.setData(l.points.map((p) => ({ time: p.time as Time, value: p.value, ...(p.breaks ? { color: "transparent" } : {}) })));
    }
    for (const p of this.prices) this.main.removePriceLine(p);
    this.prices = pivots.map(([title, price]) =>
      this.main.createPriceLine({ price: Number(price.toFixed(decimals)), color: colors.pivots, lineWidth: 1, lineStyle: title === "P" ? LineStyle.Solid : LineStyle.Dotted, axisLabelVisible: true, title }),
    );
  }
}
