/** The one chart that fits a report, drawn from the report's own rows. */
import { CartesianGrid, ReferenceLine, Scatter, ScatterChart, Tooltip, XAxis, YAxis } from "recharts";
import { signedINR } from "@/components/positions/helpers";
import { Panel } from "@/components/positions/ui";
import { axisProps, chartColors, gridProps, signedColor, tooltipCursor, tooltipStyle } from "@/lib/chartTheme";
import { financialYear } from "@/lib/journal/turnover";
import { formatINR, formatPct } from "@/lib/options";
import type { Cell, Report } from "@/lib/portfolio/reports";
import { BarList, Columns, Legend, margin, monthName, Plot } from "./charts";

const MOST = 15;
const num = (v: Cell) => (typeof v === "number" ? v : 0);
const rupees = (v: number) => formatINR(v, { decimals: 0 });
const share = (v: number) => formatPct(v, { decimals: 1 });

/** Every month from the first to the last: a month without a sale is a gap, not a missing column. */
function months(keys: string[]): string[] {
  const sorted = [...keys].sort();
  const out: string[] = [];
  for (let m = sorted[0]; m && m <= sorted[sorted.length - 1]; ) {
    out.push(m);
    const [y, n] = m.split("-").map(Number);
    m = n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, "0")}`;
  }
  return out;
}

/** Sums per month of one year, or per financial year of them all. */
function periods(rows: ReadonlyArray<{ day: string; of: Record<string, number> }>, monthly: boolean, keys: string[]) {
  const by = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const k = monthly ? r.day.slice(0, 7) : financialYear(r.day);
    const s = by.get(k) ?? by.set(k, Object.fromEntries(keys.map((x) => [x, 0]))).get(k)!;
    for (const [x, v] of Object.entries(r.of)) s[x] += v;
  }
  return (monthly ? months([...by.keys()]) : [...by.keys()].sort()).map((k) => ({ label: monthly ? monthName(k) : k, ...Object.fromEntries(keys.map((x) => [x, by.get(k)?.[x] ?? 0])) }));
}

function draw({ id, rows }: Report, year: string): { title: string; note?: string; body: JSX.Element } | null {
  const monthly = year !== "all";
  const per = monthly ? "month" : "year";
  if (id === "capital-gains") {
    const points = rows.filter((r) => r[3] && num(r[5]) > 0).map((r) => {
      const days = (Date.parse(String(r[4])) - Date.parse(String(r[3]))) / 86_400_000;
      return { name: String(r[0]), years: days / 365, pct: (num(r[8]) / (num(r[5]) * num(r[2]))) * 100, gain: num(r[8]) };
    });
    if (points.length < 2) return null;
    return {
      title: "Time held and result", note: "Each dot is one sale. Dots to the right were held longer, dots above the line made money.",
      body: (
        <Plot label={`Result of ${points.length} sales by the years they were held`}>
          <ScatterChart margin={margin}>
            <CartesianGrid {...gridProps} />
            <XAxis type="number" dataKey="years" {...axisProps} tickFormatter={(v: number) => `${v} y`} />
            <YAxis type="number" dataKey="pct" {...axisProps} width={56} tickFormatter={(v: number) => `${v}%`} />
            <ReferenceLine y={0} stroke={chartColors.axis} />
            <Tooltip
              cursor={tooltipCursor}
              content={({ payload }) => {
                const p = payload?.[0]?.payload as (typeof points)[number] | undefined;
                return p ? <div style={tooltipStyle}><b>{p.name}</b> held {p.years < 1 ? `${Math.round(p.years * 365)} days` : `${p.years.toFixed(1)} years`}: {signedINR(p.gain)}, {formatPct(p.pct, { decimals: 1, signed: true })}</div> : null;
              }}
            />
            <Scatter data={points} isAnimationActive={false} shape={({ cx, cy, payload }: { cx?: number; cy?: number; payload?: { gain: number } }) => <circle cx={cx} cy={cy} r={5} fill={signedColor(payload?.gain ?? 0)} stroke={chartColors.card} strokeWidth={1.5} />} />
          </ScatterChart>
        </Plot>
      ),
    };
  }
  if (id === "tax" && rows.length > 1) {
    const series = [{ key: "gains", name: "On gains", color: chartColors.c1, stack: "tax" }, { key: "dividends", name: "On dividends", color: chartColors.c2, stack: "tax" }];
    return { title: "Tax of each year", body: <><Columns label="Tax on gains and on dividends by year" data={[...rows].reverse().map((r) => ({ label: String(r[0]), gains: num(r[7]), dividends: num(r[9]) }))} series={series} format={rupees} /><Legend items={series} /></> };
  }
  if (id === "pnl") {
    const sorted = rows.map((r) => ({ name: String(r[0]), value: num(r[4]) })).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    return { title: "Which stocks made the profit", note: `Realised, dividends and open profit together.${sorted.length > MOST ? ` The ${MOST} largest.` : ""}`, body: <BarList rows={sorted.slice(0, MOST).sort((a, b) => b.value - a.value)} format={signedINR} /> };
  }
  if (id === "months") {
    const by = new Map(rows.map((r) => [String(r[0]), num(r[1])]));
    return { title: "Realised profit of each month", body: <Columns label="Realised profit by month" data={months([...by.keys()]).map((m) => ({ label: monthName(m), v: by.get(m) ?? 0 }))} series={[{ key: "v", name: "Realised" }]} format={signedINR} /> };
  }
  if (id === "valuation") return { title: "How much of the money is in one stock", note: rows.length > MOST ? `Share of the total value, the ${MOST} largest.` : "Share of the total value.", body: <BarList rows={rows.filter((r) => r[8] !== null).slice(0, MOST).map((r) => ({ name: String(r[0]), value: num(r[8]) }))} format={share} color={chartColors.c2} /> };
  if (id === "sectors") return { title: "How the value is spread", body: <BarList rows={rows.filter((r) => r[3] !== null).map((r) => ({ name: String(r[0]), value: num(r[3]) }))} format={share} color={chartColors.c2} /> };
  if (id === "dividends") return { title: `Dividends of each ${per}`, body: <Columns label={`Dividends by ${per}`} data={periods(rows.map((r) => ({ day: String(r[1]), of: { v: num(r[4]) } })), monthly, ["v"])} series={[{ key: "v", name: "Dividends", color: chartColors.c2 }]} format={rupees} /> };
  if (id === "trades") {
    const dated = rows.filter((r) => r[0]);
    if (!dated.length) return null;
    const series = [{ key: "bought", name: "Bought", color: chartColors.c1 }, { key: "sold", name: "Sold", color: chartColors.c2 }];
    return { title: `Bought and sold in each ${per}`, body: <><Columns label={`Value bought and sold by ${per}`} data={periods(dated.map((r) => ({ day: String(r[0]), of: { [r[2] === "Buy" ? "bought" : "sold"]: num(r[5]) } })), monthly, ["bought", "sold"])} series={series} format={rupees} /><Legend items={series} /></> };
  }
  return null;
}

export function ReportChart({ report, year }: { report: Report; year: string }) {
  const chart = report.rows.length ? draw(report, year) : null;
  return chart ? (
    <Panel title={chart.title} subtitle={chart.note} bodyClassName="space-y-2">
      {chart.body}
    </Panel>
  ) : null;
}
