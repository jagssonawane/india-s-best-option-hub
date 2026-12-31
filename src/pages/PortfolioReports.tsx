/** The standard reports of the stock portfolio, on screen and as CSV. */
import { useMemo, useState } from "react";
import { FileChartColumn } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/PageHeader";
import { PortfolioBar } from "@/components/portfolio/PortfolioBar";
import { ReportChart } from "@/components/portfolio/ReportChart";
import { ReportTable } from "@/components/portfolio/ReportTable";
import { SlabSelect } from "@/components/portfolio/TaxTab";
import { usePortfolio } from "@/components/portfolio/usePortfolio";
import { EduNote, EmptyState } from "@/components/positions/ui";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { buildReports, yearsOf } from "@/lib/portfolio/reports";

export default function PortfolioReports() {
  useDocumentTitle("Portfolio reports");
  const view = usePortfolio();
  const { ledger, info, txns, today, stocks } = view;
  const [params, setParams] = useSearchParams();
  const years = useMemo(() => yearsOf(ledger, txns, today), [ledger, txns, today]);
  const [picked, setYear] = useState("all");
  const year = years.includes(picked) ? picked : "all";
  const { slab } = view.state;
  const reports = useMemo(() => buildReports({ ledger, info, txns, today, year, slab }), [ledger, info, txns, today, year, slab]);
  const report = reports.find((r) => r.id === params.get("report")) ?? reports[0];

  return (
    <div className="space-y-4">
      <PageHeader
        icon={FileChartColumn}
        title="Portfolio reports"
        description="Gains, tax, dividends and holdings, by financial year."
        actions={
          <>
            <PortfolioBar view={view} />
            {report.id === "tax" ? <SlabSelect view={view} /> : null}
            <Select value={year} onValueChange={setYear}>
              <SelectTrigger className="w-36" aria-label="Period">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All years</SelectItem>
                {years.map((y) => (
                  <SelectItem key={y} value={y}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        }
      />
      {stocks.error ? (
        <p role="alert" className="text-body-sm text-warning">
          {(stocks.error as Error).message}
        </p>
      ) : null}
      {txns.length ? (
        <>
          <Tabs value={report.id} onValueChange={(id) => setParams({ report: id }, { replace: true })}>
            <div className="-mx-1 overflow-x-auto px-1">
              <TabsList aria-label="Report">
                {reports.map((r) => (
                  <TabsTrigger key={r.id} value={r.id}>
                    {r.title}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <ReportChart report={report} year={year} />
          <ReportTable report={report} period={year} />
        </>
      ) : (
        <EmptyState icon={<FileChartColumn aria-hidden="true" />} title="No transactions yet">
          Add them on the{" "}
          <Link to="/portfolio" className="text-primary-ink underline-offset-4 hover:underline">
            Portfolio
          </Link>{" "}
          page.
        </EmptyState>
      )}
      <EduNote>Estimates to prepare your return, not a tax statement.</EduNote>
    </div>
  );
}
