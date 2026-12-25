/** One report as a table, with its CSV file. */
import { Download } from "lucide-react";
import { downloadText, signedClass, signedINR } from "@/components/positions/helpers";
import { EmptyState, Panel, STICKY_CELL } from "@/components/positions/ui";
import { toCsv } from "@/components/stockScan/format";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DASH, formatDateIST, formatINR, formatNumberIN, formatPct } from "@/lib/options";
import type { Cell, Format, Report } from "@/lib/portfolio/reports";
import { cn } from "@/lib/utils";

const show: Record<Format, (v: string | number) => string> = {
  text: String,
  date: (v) => formatDateIST(String(v)),
  qty: (v) => formatNumberIN(Number(v), 2, { minDecimals: 0 }),
  price: (v) => formatINR(Number(v), { decimals: 2 }),
  rupees: (v) => formatINR(Number(v), { decimals: 0 }),
  signed: (v) => signedINR(Number(v)),
  pct: (v) => formatPct(Number(v), { decimals: 1 }),
};
const left = (f: Format) => f === "text" || f === "date";
const csvCell = (v: Cell) => (typeof v === "number" ? Math.round(v * 100) / 100 : v);

export function ReportTable({ report, period }: { report: Report; period: string }) {
  const row = (r: Cell[], bold = false) =>
    r.map((v, i) => {
      const f = report.head[i].format;
      return (
        <TableCell key={i} className={cn("whitespace-nowrap", !left(f) && "text-right tabular-nums", i === 0 && STICKY_CELL, (bold || i === 0) && "font-semibold", f === "signed" && typeof v === "number" && signedClass(v))}>
          {v === null || v === "" ? (bold ? "" : DASH) : show[f](v)}
        </TableCell>
      );
    });
  return (
    <Panel
      title={report.title}
      subtitle={report.note}
      bodyClassName="p-0"
      actions={
        <Button size="sm" variant="outline" disabled={!report.rows.length} onClick={() => downloadText(`${report.id}-${period.replace(/\s/g, "-")}.csv`, toCsv(report.head.map((h) => h.label), [...report.rows, ...(report.total ? [report.total] : [])].map((r) => r.map(csvCell))), "text/csv")}>
          <Download aria-hidden="true" /> CSV
        </Button>
      }
    >
      {report.rows.length ? (
        <div className="max-h-[32rem] overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {report.head.map((h, i) => (
                  <TableHead key={h.label} className={cn("whitespace-nowrap", !left(h.format) && "text-right", i === 0 && "sticky left-0 z-10 bg-card")}>
                    {h.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.rows.map((r, i) => (
                <TableRow key={i}>{row(r)}</TableRow>
              ))}
            </TableBody>
            {report.total ? (
              <TableFooter>
                <TableRow>{row(report.total, true)}</TableRow>
              </TableFooter>
            ) : null}
          </Table>
        </div>
      ) : (
        <EmptyState title="Nothing in this period" />
      )}
    </Panel>
  );
}
