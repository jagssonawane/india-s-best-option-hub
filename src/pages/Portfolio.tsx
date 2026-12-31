/** Stock portfolios: holdings, transactions, capital gains tax with harvesting, and alerts. Everything but the alerts stays in this browser. */
import { useMemo, useState } from "react";
import { FileChartColumn, Plus, Wallet } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "@/components/PageHeader";
import { AddData } from "@/components/portfolio/AddData";
import { AiTab } from "@/components/portfolio/AiTab";
import { CompanyTab } from "@/components/portfolio/CompanyTab";
import { HoldingsTable } from "@/components/portfolio/HoldingsTable";
import { PortfolioBar, showDemo } from "@/components/portfolio/PortfolioBar";
import { StockAlerts, type AlertDraft } from "@/components/portfolio/StockAlerts";
import { TaxTab } from "@/components/portfolio/TaxTab";
import { TrendTab } from "@/components/portfolio/TrendTab";
import { TransactionsTable } from "@/components/portfolio/TransactionsTable";
import { usePortfolio } from "@/components/portfolio/usePortfolio";
import { signedINR } from "@/components/positions/helpers";
import { EduNote, EmptyState, Panel, Stat, STAT_GROUP } from "@/components/positions/ui";
import { ChartPopup } from "@/components/swing/ChartPopup";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { financialYear } from "@/lib/journal/turnover";
import { DASH, formatDateIST, formatINR, formatPct } from "@/lib/options";
import { DEMO_ID } from "@/lib/portfolio/demo";
import { holdingsOf, xirr } from "@/lib/portfolio/reports";
import { cn } from "@/lib/utils";

const TABS = ["holdings", "trend", "company", "transactions", "tax", "ai", "alerts"];
const tone = (v: number) => (v > 0 ? "bullish" : v < 0 ? "bearish" : "muted");

export default function Portfolio() {
  useDocumentTitle("Portfolio");
  const view = usePortfolio();
  const { chosen, one, ledger, info, today, stocks, txns } = view;
  const [params, setParams] = useSearchParams();
  const wanted = params.get("tab") ?? "";
  const tab = TABS.includes(wanted) ? wanted : "holdings";
  const setTab = (t: string) => setParams(t === "holdings" ? {} : { tab: t }, { replace: true });
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<AlertDraft>({ symbol: "", kind: "below", value: "", note: "" });

  const holdings = useMemo(() => holdingsOf(ledger, info, today), [ledger, info, today]);
  const sum = (of: (h: (typeof holdings)[number]) => number | null) => holdings.reduce((a, h) => a + (of(h) ?? 0), 0);
  const priced = holdings.filter((h) => h.value !== null);
  const value = sum((h) => h.value);
  const gain = sum((h) => h.gain);
  const cost = priced.reduce((a, h) => a + h.invested, 0);
  const day = sum((h) => h.day);
  const fy = financialYear(today);
  const realised = ledger.gains.filter((g) => financialYear(g.sellDate) === fy).reduce((a, g) => a + g.net, 0);
  const undated = txns.some((t) => t.dateUnknown);
  const complete = !undated && !ledger.missing.length && priced.length === holdings.length;
  const yearly = useMemo(
    () => (complete ? xirr([...txns.map((t) => ({ date: t.date, amount: (t.side === "BUY" ? -1 : 1) * t.qty * t.price - t.charges - t.stt })), ...ledger.dividends.map((d) => ({ date: d.day, amount: d.amount })), { date: today, amount: value }]) : null),
    [complete, txns, ledger, today, value],
  );
  const priceDay = priced.map((h) => info.get(h.symbol)?.day ?? "").sort().at(-1);
  const open = adding || (one !== null && !txns.length);

  return (
    <div className="space-y-4">
      <PageHeader
        icon={Wallet}
        title="Portfolio"
        description="Your shares, their gains, tax and alerts."
        actions={
          <>
            <PortfolioBar view={view} />
            <Button size="sm" variant="outline" asChild>
              <Link to="/portfolio-reports">
                <FileChartColumn aria-hidden="true" /> Reports
              </Link>
            </Button>
            {txns.length ? (
              <Button size="sm" disabled={!one} title={one ? undefined : "Choose one portfolio first"} aria-expanded={open} onClick={() => setAdding(!adding)}>
                <Plus aria-hidden="true" /> Add trades
              </Button>
            ) : null}
          </>
        }
      />

      {one?.id === DEMO_ID ? (
        <p role="status" className="rounded-card bg-wash-info px-4 py-3 text-body-sm">
          <b>Demo portfolio.</b> The trades are invented, at real NSE prices of those days. It is never added to your own portfolios. Delete it under Portfolio options.
        </p>
      ) : null}
      {open && one ? (
        <Panel title={`Add to ${one.name}`} subtitle="The same trade is added only once, so files may overlap.">
          {txns.length ? null : (
            <p className="mb-3 text-body-sm">
              Only looking around?{" "}
              <Button size="sm" variant="outline" onClick={() => showDemo(view)}>
                Open a demo portfolio
              </Button>
            </p>
          )}
          <AddData key={one.id} view={view} portfolio={one} onUse={() => setAdding(true)} />
        </Panel>
      ) : null}

      {stocks.error ? (
        <p role="alert" className="text-body-sm text-warning">
          {(stocks.error as Error).message}
        </p>
      ) : null}
      {ledger.missing.length ? (
        <p role="status" className="text-body-sm text-warning">
          More was sold than bought for {[...new Set(ledger.missing.map((m) => m.symbol))].slice(0, 8).join(", ")}. The purchases are missing, so their gains are not in the figures. Import the older tradebooks.
        </p>
      ) : null}

      {txns.length ? (
        <>
          <div className={cn(STAT_GROUP, "grid-cols-2 lg:grid-cols-6")}>
            <Stat label="Value" value={priced.length ? formatINR(value, { decimals: 0 }) : DASH} sub={priceDay ? `prices of ${formatDateIST(priceDay)}` : "no prices"} />
            <Stat label="Invested" value={formatINR(sum((h) => h.invested), { decimals: 0 })} sub={`${holdings.length} stocks`} />
            <Stat label="Open gain" value={priced.length ? signedINR(gain) : DASH} tone={tone(gain)} sub={cost ? formatPct((gain / cost) * 100, { decimals: 1, signed: true }) : ""} />
            <Stat label="Last day" value={priced.length ? signedINR(day) : DASH} tone={tone(day)} sub={value - day > 0 ? formatPct((day / (value - day)) * 100, { decimals: 2, signed: true }) : ""} />
            <Stat label={`Realised, ${fy}`} value={signedINR(realised)} tone={tone(realised)} sub="after charges, before tax" />
            <Stat label="Yearly return" value={yearly === null ? DASH : formatPct(yearly, { decimals: 1, signed: true })} sub={undated ? "needs purchase dates" : "XIRR with dividends"} help="The yearly rate that explains all your purchases, sales and dividends and today's value. Shown when every purchase has a date and every stock a price." />
          </div>
          <Tabs value={tab} onValueChange={setTab} className="space-y-3">
            <div className="-mx-1 overflow-x-auto px-1">
              <TabsList>
                <TabsTrigger value="holdings">Holdings</TabsTrigger>
                <TabsTrigger value="trend">Trend</TabsTrigger>
                <TabsTrigger value="company">Company check</TabsTrigger>
                <TabsTrigger value="transactions">Transactions</TabsTrigger>
                <TabsTrigger value="tax">Tax</TabsTrigger>
                <TabsTrigger value="ai">AI review</TabsTrigger>
                <TabsTrigger value="alerts">Alerts</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="holdings" className="mt-0">
              <Panel title="Holdings" bodyClassName="p-0">
                {holdings.length ? (
                  <HoldingsTable
                    holdings={holdings}
                    lots={ledger.lots}
                    today={today}
                    onAlert={(symbol) => {
                      setDraft({ symbol, kind: "below", value: "", note: "" });
                      setTab("alerts");
                    }}
                  />
                ) : (
                  <EmptyState title="Everything is sold">The results are in the reports.</EmptyState>
                )}
              </Panel>
            </TabsContent>
            <TabsContent value="trend" className="mt-0">
              <TrendTab view={view} />
            </TabsContent>
            <TabsContent value="company" className="mt-0">
              <CompanyTab holdings={holdings} />
            </TabsContent>
            <TabsContent value="transactions" className="mt-0">
              <Panel title="Transactions" subtitle="As they were traded. Later splits are applied in the holdings." bodyClassName="p-0">
                <TransactionsTable key={view.state.active} view={view} />
              </Panel>
            </TabsContent>
            <TabsContent value="tax" className="mt-0">
              <TaxTab
                view={view}
                onDateAlert={(symbol, value) => {
                  setDraft({ symbol, kind: "date", value, note: "a lot of yours is long-term from today." });
                  setTab("alerts");
                }}
              />
            </TabsContent>
            <TabsContent value="ai" className="mt-0">
              <AiTab holdings={holdings} />
            </TabsContent>
            <TabsContent value="alerts" className="mt-0">
              <StockAlerts draft={draft} setDraft={setDraft} symbols={holdings.map((h) => h.symbol)} />
            </TabsContent>
          </Tabs>
        </>
      ) : !one || chosen.length > 1 ? (
        <EmptyState title="These portfolios are empty">Choose one of them to add trades.</EmptyState>
      ) : null}

      <EduNote>
        Tax figures are estimates for a resident individual: {fy} rates of 20% and 12.5% above ₹1.25 lakh, dividends at your slab, plus 4% cess, without surcharge, rebate or the basic exemption. Check them with your broker&apos;s tax statement or an accountant before you file. Transactions are kept only in this browser, so save a backup file now and then.
      </EduNote>
      <ChartPopup />
    </div>
  );
}
