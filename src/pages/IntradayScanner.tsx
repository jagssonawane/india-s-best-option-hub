import { useEffect, useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ChartCandlestick, Check, Download, Minus, Play, RefreshCw, Send, X } from "lucide-react";
import { toast } from "sonner";
import { AiReviewDialog } from "@/components/desk/AiReviewDialog";
import { SignalBoard } from "@/components/stockScan/SignalBoard";
import { SignalBacktest } from "@/components/stockScan/SignalBacktest";
import { AiScan } from "@/components/desk/AiScan";
import { PageHeader } from "@/components/PageHeader";
import { PublishButton } from "@/components/desk/PublishButton";
import { StockChart } from "@/components/StockChart";
import { SourceBadge } from "@/components/option-chain/SourceBadge";
import { RowActions } from "@/components/screener/RowActions";
import { PANEL, SCAN_STATUS, num, pct, rupees, toCsv, toneOf } from "@/components/stockScan/format";
import { Disclaimer, LoadError, LoadProgress, MissingNote, Stat } from "@/components/stockScan/parts";
import { Segmented } from "@/components/strategy/Segmented";
import { ChartPopup } from "@/components/swing/ChartPopup";
import { LabState } from "@/components/swing/parts";
import { SentAlerts } from "@/components/alerts/SentAlerts";
import { NK_ALERTS } from "@/components/alerts/alertLinks";
import { SmartStage } from "@/components/swing/SmartStage";
import { useOpenChart } from "@/components/swing/useOpenChart";
import { useSmartMoney } from "@/components/swing/useSmartMoney";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Disclosure } from "@/components/ui/section-toggle";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import {
  engineUnavailableText,
  fetchScanRecords,
  refreshEngineStatus,
  saveScannerAlerts,
  useEngineState,
  type CandleStatus,
} from "@/lib/alerts/serverEngine";
import type { AiScanAnswer } from "@/lib/desk/api";
import { downloadText } from "@/lib/download";
import {
  addCalendarDays,
  formatDateIST,
  formatTimeIST,
  getMarketSession,
  isTradingDay,
  istDateString,
  nowIST,
  previousTradingDay,
  tradingDayOnOrBefore,
} from "@/lib/options";
import { STATIC_FNO_STOCKS, STATIC_SECTOR_OF, dedupeSymbols } from "@/lib/screener/universe";
import { INTRADAY_LOOKBACK_DAYS, STORED_SPAN_DAYS, lastFinishedDay, splitByDay } from "@/lib/stockScan/candles";
import { proxyGet } from "@/lib/api/proxyClient";
import { checkAgainstRecord } from "@/lib/stockScan/recordCheck";
import { useDailySeries, useSeries } from "@/lib/stockScan/useSeries";
import { sourceDisplayName } from "@/lib/marketData/sourceName";
import { withFlow } from "@/lib/swing/flow";
import { onlyStocks } from "@/lib/swing/onlyStocks";
import { cn } from "@/lib/utils";
import {
  FIRST_15,
  FIRST_HOUR,
  clock,
  scanDay,
  strong,
  type DayScan,
  type IntradayRow,
  type IntradayScanner as Scanner,
} from "../../server/engine/shared/intradayScan.mjs";

const PAGE_ROWS = 100;

/** Today's F&O stocks; the built-in list until the proxy has answered, or when it cannot. */
function useFnoStocks(): readonly string[] {
  const { data } = useQuery({
    queryKey: ["fno-stocks"],
    queryFn: async () => (await proxyGet<{ symbols?: string[] }>("/api/x/fno-stocks")).data?.symbols ?? [],
    staleTime: 12 * 3_600_000,
    retry: 0,
  });
  return data && data.length >= 150 ? data : STATIC_FNO_STOCKS;
}

const REFRESH_MS = 5 * 60_000;

/** Today once the first candle can be complete, else the last finished session. */
function latestDay(scanner: Scanner): string {
  const { date, hh, mm } = nowIST();
  return isTradingDay(date) && hh * 60 + mm > (scanner === "fire" ? FIRST_HOUR : FIRST_15)
    ? date
    : tradingDayOnOrBefore(addCalendarDays(date, -1));
}

function Checks({ row }: { row: IntradayRow }) {
  if (!row.checks) return null;
  return (
    <span className="flex gap-1">
      {Object.entries(row.checks).map(([name, [ok, text]]) => {
        const Icon = ok === null ? Minus : ok ? Check : X;
        return (
          <span
            key={name}
            title={text}
            className={cn(
              "inline-flex items-center gap-0.5 text-body-sm",
              ok === null ? "text-muted-foreground" : ok ? "text-bullish" : "text-bearish",
            )}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="capitalize">{name}</span>
            <span className="sr-only">: {text}</span>
          </span>
        );
      })}
    </span>
  );
}

/** How the replay compares with what the screener recorded live on the same days. */
function RecordCheckPanel({ check }: { check: ReturnType<typeof checkAgainstRecord> }) {
  const { days, same, changed, onlyLive, onlyReplay } = check;
  const live = same + changed.length + onlyLive.length;
  const names = (rows: IntradayRow[]) => rows.map((r) => `${r.symbol} (${formatDateIST(r.day)})`).join(", ");
  return (
    <section className={cn(PANEL, "space-y-2 p-4")} aria-label="Check against the live record">
      <h2 className="font-display text-headline">Check against the live record</h2>
      {days === 0 ? (
        <p className="text-body-sm text-muted-foreground">
          No day in this range was recorded to the end with these settings, so there is nothing to compare yet.
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat
              label="Same signal"
              value={live ? `${same} of ${live}` : "No signals"}
              hint={`${days} recorded day${days === 1 ? "" : "s"}`}
            />
            <Stat
              label="Net, recorded"
              value={rupees(check.liveNet)}
              tone={toneOf(check.liveNet)}
              hint="Signals seen live"
            />
            <Stat label="Net, replay" value={rupees(check.replayNet)} tone={toneOf(check.replayNet)} hint="Same days" />
            <Stat
              label="Shown after"
              value={check.delay === null ? num(null) : `${check.delay} min`}
              hint="Median wait after the signal candle"
            />
          </dl>
          {[
            ["Other time or price in the replay", changed],
            ["Seen live, not in the replay", onlyLive],
            ["In the replay, not seen live", onlyReplay],
          ].map(([label, rows]) =>
            (rows as IntradayRow[]).length ? (
              <p key={label as string} className="text-body-sm text-muted-foreground">
                <span className="font-semibold text-foreground">{label as string}:</span> {names(rows as IntradayRow[])}
              </p>
            ) : null,
          )}
        </>
      )}
    </section>
  );
}

/** What the candle database holds, and whether its daily job went well. */
function CandleNote({ candles: c }: { candles?: CandleStatus }) {
  if (!c?.configured) return null;
  const from = sourceDisplayName(c.liveSource ?? (c.zerodha ? "zerodha" : "yahoo"));
  const late = c.liveSource === "tradingview" ? ", 15 minutes late" : "";
  return (
    <>
      <p className="text-body-sm text-muted-foreground">
        {c.coverage
          ? `1-minute candles of ${c.coverage.symbols} stocks and indices are saved from ${formatDateIST(c.coverage.from)} to ${formatDateIST(c.coverage.to)}. `
          : null}
        {`Today's come from ${from}${late}${c.lastLiveAt ? `, last at ${formatTimeIST(c.lastLiveAt)}` : ""}.`}
        {c.running ? ` Filling missing days: ${c.done} of ${c.total}.` : null}
      </p>
      {c.error || c.note ? (
        <p className="text-body-sm text-warning">{c.error ? `Saved candles are not up to date: ${c.error}` : c.note}</p>
      ) : null}
    </>
  );
}

function AlertsPanel({ level, require }: { level: "r1" | "r2"; require: boolean }) {
  const uid = useId();
  const engine = useEngineState();
  const stocks = useFnoStocks();
  const [busy, setBusy] = useState(false);
  useEffect(() => void refreshEngineStatus(), []);
  const s = engine.status?.scanners;
  const blocked = engineUnavailableText(engine.availability);
  const save = async (patch: Partial<Record<"r1r3" | "fire", boolean>>) => {
    setBusy(true);
    const out = await saveScannerAlerts({
      r1r3: !!s?.r1r3,
      fire: !!s?.fire,
      level,
      require,
      ...patch,
      symbols: stocks,
      sectors: STATIC_SECTOR_OF,
    });
    setBusy(false);
    if (out.ok) toast.success("Scanner alerts saved");
    else toast.error("Scanner alerts not saved", { description: out.error });
  };
  const differs = !!s && (s.r1r3 || s.fire) && (s.level !== level || s.require !== require);
  return (
    <section className={cn(PANEL, "space-y-2 p-4")} aria-labelledby={`${uid}-h`}>
      <h2 id={`${uid}-h`} className="flex items-center gap-2 font-display text-headline">
        <Send className="h-4 w-4 text-muted-foreground" aria-hidden="true" /> Background alerts
      </h2>
      {blocked ? (
        <p className="text-body-sm text-muted-foreground">{blocked}</p>
      ) : engine.status && !s ? (
        <p className="text-body-sm text-muted-foreground">
          Restart the proxy to use scanner alerts: it is older than this page.
        </p>
      ) : (
        <>
          <p className="text-body-sm text-muted-foreground">
            The local proxy scans after every 5-minute candle, also with this page closed. It never places orders.
            Choose the messages in{" "}
            <Link className="underline" to="/alerts?tab=notifications">
              Notifications
            </Link>
            .
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {(["r1r3", "fire"] as const).map((k) => (
              <div key={k} className="flex items-center gap-2">
                <Switch
                  id={`${uid}-${k}`}
                  checked={!!s?.[k]}
                  disabled={busy || !s}
                  onCheckedChange={(on) => void save({ [k]: on })}
                />
                <Label htmlFor={`${uid}-${k}`}>{k === "r1r3" ? "R1 to R3 breakout" : "Fire and Forget"}</Label>
              </div>
            ))}
            {differs ? (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void save({})}>
                Use this page's R1/R2 and check settings
              </Button>
            ) : null}
          </div>
          {engine.status && !engine.status.enabled ? (
            <p className="text-body-sm text-warning">
              Background alerts are switched off. Turn them on in{" "}
              <Link className="underline" to="/alerts">
                Alerts
              </Link>
              .
            </p>
          ) : null}
          {engine.status && !engine.status.telegram.configured && !engine.status.webhook.enabled ? (
            <p className="text-body-sm text-warning">
              No Telegram or webhook yet, so signals are only logged. Set one up in{" "}
              <Link className="underline" to="/alerts">
                Alerts
              </Link>
              .
            </p>
          ) : null}
          {s?.record?.configured === false ? (
            <p className="text-body-sm text-muted-foreground">
              Scans are not saved: the database is not set up. The steps are in the README.
            </p>
          ) : s?.record?.error ? (
            <p className="text-body-sm text-warning">Scans are not being saved. {s.record.error}</p>
          ) : s?.record ? (
            <p className="text-body-sm text-muted-foreground">
              Every background scan is saved to the database.
              {s.record.lastSavedAt ? ` Last saved ${formatTimeIST(s.record.lastSavedAt)}.` : ""}
            </p>
          ) : null}
          <CandleNote candles={engine.status?.candles} />
          {s?.lastError ? <p className="text-body-sm text-bearish">Last scan failed: {s.lastError}</p> : null}
        </>
      )}
    </section>
  );
}

export default function IntradayScanner() {
  useDocumentTitle("NK F&O Screener");
  const uid = useId();
  const [scanner, setScanner] = useState<Scanner>("r1r3");
  const [level, setLevel] = useState<"r1" | "r2">("r1");
  const [require, setRequire] = useState(false);
  const [mode, setMode] = useState<"latest" | "replay" | "backtest" | "saved">("latest");
  const [pasted, setPasted] = useState("");
  const [filter, setFilter] = useState<"signals" | "all">("all");
  const [chart, setChart] = useState<IntradayRow | null>(null);
  const [limit, setLimit] = useState(PAGE_ROWS);
  const [found, setFound] = useState<AiScanAnswer | null>(null);
  const [review, setReview] = useState<string | null>(null);
  const finished = lastFinishedDay();
  // Yahoo's 5-minute candles end after two months; stored ones go back to the first day in the database.
  const candles = useEngineState().status?.candles;
  const coverage = candles?.configured ? candles.coverage : null;
  const yahooOldest = addCalendarDays(istDateString(), -INTRADAY_LOOKBACK_DAYS);
  const oldest = coverage && coverage.from < yahooOldest ? addCalendarDays(coverage.from, 1) : yahooOldest;
  const [range, setRange] = useState({ from: addCalendarDays(finished, -7), to: finished });
  const [asked, setAsked] = useState<{ from: string; to: string } | null>(null);

  // Re-read the clock with each refresh, so the page moves on to the new session by itself.
  const [, setBeat] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setBeat((b) => b + 1), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const day = latestDay(scanner);
  const saved = mode === "saved";
  const past = mode === "replay" || mode === "backtest";
  const live = mode === "latest" && day === istDateString() && getMarketSession() === "open";
  const span = mode === "latest" ? { from: day, to: day } : asked;

  const stocks = useFnoStocks();
  const ALL = useMemo(() => ["NIFTY", ...stocks], [stocks]);
  const daily = useDailySeries(ALL, past && asked ? addCalendarDays(asked.from, -60) : undefined, past);
  const intraday = useSeries({
    symbols: ALL,
    interval: "5",
    // One session more: its last traded prices set the levels of the first day.
    from: past && span ? previousTradingDay(span.from) : day,
    to: span?.to ?? day,
    history: past,
    enabled: !!span && !saved && daily.isSuccess,
    refetchMs: live ? REFRESH_MS : false,
  });

  const dayBefore = previousTradingDay(day);
  const before = useSeries({ symbols: ALL, interval: "5", from: dayBefore, to: dayBefore, enabled: mode === "latest" && intraday.isSuccess });

  // Sample prices (proxy just stopped) must not set the levels of real ones.
  const lastSession = mode === "latest" && before.data?.source !== "sample" ? before.data?.series : undefined;

  const records = useQuery({
    queryKey: ["nk-records", scanner, level, require, span?.from, span?.to],
    queryFn: () => fetchScanRecords({ scanner, level, require, from: span?.from ?? day, to: span?.to ?? day }),
    enabled: !!span && mode !== "latest",
    retry: 0,
  });

  const byDay = useMemo(() => splitByDay(intraday.data?.series ?? new Map()), [intraday.data]);
  const list = useMemo(
    () => dedupeSymbols(pasted.split(/[\s,;]+/)).filter((s) => /^[A-Z0-9&-]{1,20}$/.test(s)),
    [pasted],
  );
  const unknown = list.filter((s) => !stocks.includes(s));
  const spanFrom = span?.from;
  const spanTo = span?.to;
  const scans = useMemo<DayScan[]>(() => {
    if (!daily.data || !intraday.data || !spanFrom || !spanTo) return [];
    const out: DayScan[] = [];
    const known = list.filter((s) => stocks.includes(s));
    for (let d = spanFrom; d <= spanTo; d = addCalendarDays(d, 1)) {
      if (!isTradingDay(d)) continue;
      out.push(
        scanDay({
          scanner,
          day: d,
          symbols: known.length ? known : stocks,
          daily: daily.data.series,
          intraday: byDay.get(d) ?? new Map(),
          previous: byDay.get(previousTradingDay(d)) ?? lastSession,
          sectors: STATIC_SECTOR_OF,
          nowSec: intraday.data.asOf / 1000,
          level,
          require,
          listed: known.length > 0,
        }),
      );
    }
    return out;
  }, [daily.data, intraday.data, lastSession, byDay, stocks, spanFrom, spanTo, scanner, level, require, list]);

  const rows = saved ? (records.data?.rows.map((r) => r.row) ?? []) : scans.flatMap((s) => s.rows).reverse();
  const days = saved ? (records.data?.days.map((d) => d.day) ?? []) : scans.map((s) => s.day);
  const unfinished = saved ? (records.data?.days.filter((d) => !d.complete) ?? []) : [];
  const signals = rows.filter((r) => r.entry !== null);
  const listed = filter === "signals" ? signals : rows;
  const shown = found ? listed.filter((r) => found.syms.includes(r.symbol)) : listed;
  const listedKey = [...new Set(listed.map((r) => r.symbol))].sort().join(",");
  const listedSymbols = useMemo(() => (listedKey ? listedKey.split(",") : []), [listedKey]);
  useEffect(() => setLimit(PAGE_ROWS), [scans, records.data, filter]);
  useEffect(() => setFound(null), [scanner, mode, spanFrom, spanTo]);
  const paid = signals.filter((r) => r.money?.net !== null && r.money !== null);
  const net = paid.reduce((a, r) => a + (r.money?.net ?? 0), 0);
  const won = paid.filter((r) => (r.money?.net ?? 0) > 0).length;
  const source = intraday.data?.source ?? daily.data?.source ?? "none";
  const mixed = daily.data && intraday.data && daily.data.source !== intraday.data.source;
  const sample = !saved && (source === "sample" || daily.data?.source === "sample");
  const loading = saved ? !!span && records.isPending : daily.isPending || (!!span && intraday.isPending);
  const badRange =
    !range.from || !range.to || range.from > range.to || (!saved && range.from < oldest) || range.to > istDateString();
  const tooLong = !badRange && range.to > addCalendarDays(range.from, STORED_SPAN_DAYS);
  const up = scanner === "r1r3";

  const exportCsv = () =>
    downloadText(
      `${saved ? "saved_" : ""}${scanner}_${spanFrom}_${spanTo}${sample ? "_SAMPLE" : ""}.csv`,
      toCsv(
        [
          "day",
          "symbol",
          "status",
          "entry_time",
          "entry",
          "stop",
          "exit",
          "result_pct",
          "qty",
          "gross",
          "charges",
          "net",
          "note",
        ],
        shown.map((r) => [
          r.day,
          r.symbol,
          SCAN_STATUS[r.status].label,
          r.signalAt && clock(r.signalAt),
          r.entry?.toFixed(2),
          r.stop?.toFixed(2),
          r.exit?.toFixed(2),
          r.resultPct?.toFixed(3),
          r.money?.qty,
          r.money?.gross?.toFixed(2),
          r.money?.charges?.toFixed(2),
          r.money?.net?.toFixed(2),
          r.note,
        ]),
      ),
    );

  // The smart-money board only knows today, or the last session: past days have no such picture.
  const withBoard = mode === "latest" && !sample;
  const board = useSmartMoney(withBoard && listedSymbols.length > 0);
  const shownKey = [...new Set(shown.map((r) => r.symbol))].sort().join(",");
  const stage = useMemo(() => {
    if (!board.data?.stocks.length) return null;
    const some = onlyStocks(board.data, new Set(shownKey.split(",")));
    return intraday.data && intraday.data.source !== "sample" ? withFlow(some, intraday.data.series, daily.data?.series) : some;
  }, [board.data, shownKey, intraday.data, daily.data]);
  const offBoard = stage ? shownKey.split(",").filter((s) => s && !stage.stocks.some((x) => x.sym === s)) : [];
  const openSmart = useOpenChart();
  const [params, setParams] = useSearchParams();
  const smartOpen = params.has("chart");
  const asBoard = params.get("view") === "board";
  const [tab, setTab] = useState("smart");

  const summary = [
    {
      label: days.length === 1 ? formatDateIST(days[0]) : `${days.length} sessions`,
      value: `${signals.length} signal${signals.length === 1 ? "" : "s"}`,
      hint: `${rows.length} on the watchlist`,
    },
    { label: "Won after charges", value: paid.length ? `${won} of ${paid.length}` : num(null) },
    { label: "Net result", value: paid.length ? rupees(net) : num(null), tone: toneOf(net), hint: "₹10,000 in each signal" },
    {
      label: "Average move",
      value: signals.length ? pct(signals.reduce((a, r) => a + (r.resultPct ?? 0), 0) / signals.length) : num(null),
      hint: up ? "Before charges" : "Fall counts as a gain, before charges",
    },
  ];
  const ai = listedSymbols.length ? (
    <AiScan
      key={`${scanner}${mode}${spanFrom}${spanTo}`}
      symbols={listedSymbols}
      scope={`Only the ${listedSymbols.length} stocks this scan found, on daily candles and company figures`}
      onResult={setFound}
    />
  ) : null;
  const smart = withBoard && shown.length ? (
    <section aria-label="Smart money chart of the filtered stocks" className="space-y-2">
      <h2 className="text-headline">
        Smart money <span className="text-muted-foreground">only the stocks this scan lists</span>
      </h2>
      {stage && offBoard.length ? <p className="text-body-sm text-muted-foreground">Not on the smart-money board: {offBoard.join(", ")}.</p> : null}
      {stage?.stocks.length ? (
        <div className="ml screen">
          <SmartStage d={stage} open={openSmart} paused={smartOpen} />
        </div>
      ) : (
        <LabState label="Smart money" error={board.error} loading={board.isPending} onRetry={() => void board.refetch()} />
      )}
    </section>
  ) : null;
  const ownList = (
    <>
      <Label htmlFor={`${uid}-list`}>NSE symbols, separated by spaces, commas or new lines</Label>
      <Textarea
        id={`${uid}-list`}
        rows={3}
        value={pasted}
        onChange={(e) => setPasted(e.target.value)}
        placeholder="RELIANCE, TCS, INFY"
      />
      <p className="text-body-sm text-muted-foreground">
        These are followed even when their opening does not meet the first condition. Clear the box to scan every
        F&amp;O stock.
      </p>
      {unknown.length ? (
        <p className="text-body-sm text-warning" role="status">
          Not in the F&amp;O list, ignored: {unknown.join(", ")}
        </p>
      ) : null}
    </>
  );
  const rules = (
    <>
      {up ? (
        <>
          <p>
            Watch: the 09:15 to 09:30 candle closes above {level.toUpperCase()} and the stock is up on the day.
            Signal: a later 15-minute candle closes above R2 and the VWAP, from 09:45 until 15:00. Stop: the low of
            that candle. Target: R3. Stop and target are followed on 5-minute candles.
          </p>
          <p>
            Checks: its sector is up 1% or more and not behind NIFTY; the price is above its 20-day average; no 10-day
            high lies between the price and R3. When none fails, half is booked at R3 and the rest trails the
            15-minute lows.
          </p>
        </>
      ) : (
        <p>
          Watch: the first hour closes above the previous close with an upper wick more than twice the rest of its
          range, and the stock then turns down on the day. Signal: a later 1-hour candle closes below S1 and the VWAP,
          at 11:15, 12:15, 13:15 or 14:15. S2 and S3 are the goals, followed on 5-minute candles; there is no stop,
          and the result runs to 15:15.
        </p>
      )}
      <p>
        Levels are floor pivots of the previous session. A stop and a target inside one candle count as the stop. Net
        results use whole shares for ₹10,000 and discount-broker intraday charges.
      </p>
    </>
  );

  return (
    <div className="space-y-3 pb-4">
      <PageHeader
        variant="compact"
        title="NK F&O Screener"
        description="Two rule-based scans of the F&O stocks: breakouts from R1 or R2 towards R3 on 15-minute closes, and failed strong opens that turn down through S1 on 1-hour closes. See the latest session or replay past days."
        source={
          saved ? null : (
            <SourceBadge source={sample ? "sample" : source} asOf={intraday.data?.asOf} loading={loading} />
          )
        }
        actions={
          <>
            <Segmented
              ariaLabel="View"
              value={asBoard ? "board" : "table"}
              onChange={(v) =>
                setParams(
                  (now) => {
                    const next = new URLSearchParams(now);
                    if (v === "board") next.set("view", v);
                    else next.delete("view");
                    return next;
                  },
                  { replace: true },
                )
              }
              options={[
                { value: "table", label: "Table" },
                { value: "board", label: "Board" },
              ]}
              size="md"
            />
            <Segmented<Scanner>
              ariaLabel="Scanner"
              value={scanner}
              onChange={setScanner}
              options={[
                { value: "r1r3", label: "R1 to R3 breakout" },
                { value: "fire", label: "Fire and Forget" },
              ]}
              size="md"
            />
          </>
        }
      />

      <div className={cn("flex flex-wrap items-end gap-3", !asBoard && cn(PANEL, "p-3"))}>
        <div className="space-y-1">
          <p className="text-label text-muted-foreground">Session</p>
          <Segmented
            ariaLabel="Session"
            value={mode}
            onChange={(m) => {
              setMode(m);
              // A backtest over a week says little: start with two months.
              if (m === "backtest") setRange((r) => ({ from: [addCalendarDays(finished, -56), oldest].sort()[1], to: r.to }));
              setAsked(null);
            }}
            options={[
              { value: "latest", label: "Latest" },
              { value: "replay", label: "Past days" },
              { value: "backtest", label: "Backtest", title: "The rules on past days, with your own amount, stop, target and exit" },
              { value: "saved", label: "Saved days" },
            ]}
            size="md"
          />
        </div>
        {mode !== "latest" ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!badRange && !tooLong) setAsked(range);
            }}
          >
            {(["from", "to"] as const).map((k) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`${uid}-${k}`} className="text-label text-muted-foreground">
                  {k === "from" ? "From" : "To"}
                </Label>
                <Input
                  id={`${uid}-${k}`}
                  type="date"
                  min={saved ? undefined : oldest}
                  max={saved ? istDateString() : finished}
                  value={range[k]}
                  onChange={(e) => setRange({ ...range, [k]: e.target.value })}
                  className="w-40"
                />
              </div>
            ))}
            <Button type="submit" disabled={badRange || tooLong || intraday.isFetching}>
              {saved ? null : <Play aria-hidden="true" />} {saved ? "Show" : mode === "backtest" ? "Run backtest" : "Replay"}
            </Button>
          </form>
        ) : null}
        {up ? (
          <>
            <div className="space-y-1">
              <p className="text-label text-muted-foreground">First 15 minutes above</p>
              <Segmented
                ariaLabel="First candle above"
                value={level}
                onChange={setLevel}
                options={[
                  { value: "r1", label: "R1" },
                  { value: "r2", label: "R2" },
                ]}
                size="md"
              />
            </div>
            <div className="flex h-9 items-center gap-2">
              <Switch id={`${uid}-req`} checked={require} onCheckedChange={setRequire} />
              <Label htmlFor={`${uid}-req`}>Hold back signals that fail a check</Label>
            </div>
          </>
        ) : null}
      </div>
      {past && badRange ? (
        <p className="text-body-sm text-warning" role="status">
          Choose days from {formatDateIST(oldest)} on: 5-minute candles go back no further.
        </p>
      ) : null}

      {mode !== "latest" && tooLong ? (
        <p className="text-body-sm text-warning" role="status">
          Choose at most {STORED_SPAN_DAYS} days at once.
        </p>
      ) : null}

      {saved && loading ? (
        <p className="text-body-sm text-muted-foreground" role="status">
          Loading saved days
        </p>
      ) : null}
      {!saved && loading ? (
        <LoadProgress
          {...(daily.isPending ? daily.progress : intraday.progress)}
          label={daily.isPending ? "Loading daily candles" : "Loading 5-minute candles"}
        />
      ) : null}
      {saved && records.isError ? <LoadError error={records.error} onRetry={() => void records.refetch()} /> : null}
      {saved && records.data && !days.length ? (
        <p className="text-body-sm text-muted-foreground" role="status">
          No scans were saved on these days with these settings. Saving needs the background scan switched on below.
        </p>
      ) : null}
      {unfinished.length ? (
        <p className="text-body-sm text-warning" role="status">
          Not recorded to the end: {unfinished.map((d) => formatDateIST(d.day)).join(", ")}. Open signals there have no
          final result.
        </p>
      ) : null}
      {!saved && (daily.isError || intraday.isError) ? (
        <LoadError
          error={daily.error ?? intraday.error}
          onRetry={() => void (daily.isError ? daily : intraday).refetch()}
        />
      ) : null}
      {mixed && !saved ? (
        <p role="alert" className="rounded-md bg-wash-warning/60 px-3 py-2 text-body-sm text-warning">
          Part of this scan is sample data because the proxy stopped answering. Refresh before using it.
        </p>
      ) : null}

      {span && days.length > 0 && !loading ? (
        <>
          {asBoard ? (
            <dl className="flex flex-wrap gap-x-8 gap-y-2">
              {summary.map((x) => (
                <div key={x.label}>
                  <dt className="text-body-sm text-muted-foreground">{x.label}</dt>
                  <dd className={cn("text-title", x.tone)}>{x.value}</dd>
                  {x.hint ? <dd className="text-body-sm text-muted-foreground">{x.hint}</dd> : null}
                </div>
              ))}
            </dl>
          ) : (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {summary.map((x) => (
                <Stat key={x.label} {...x} />
              ))}
            </dl>
          )}
          {(mode === "backtest" || saved) && !sample && !mixed && signals.length ? (
            <SignalBacktest key={`${scanner}${mode}${spanFrom}${spanTo}`} rows={signals} candles={saved ? undefined : byDay} name={`${scanner}_${spanFrom}_${spanTo}`} />
          ) : null}
          {asBoard ? null : ai}
          {asBoard ? null : smart}
          <section className={PANEL} aria-label="Scan results">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="flex gap-1.5">
                <Chip selected={filter === "all"} meta={rows.length} onClick={() => setFilter("all")}>
                  All
                </Chip>
                <Chip selected={filter === "signals"} meta={signals.length} onClick={() => setFilter("signals")}>
                  Signals
                </Chip>
                {asBoard && found ? <span className="self-center text-body-sm">Only stocks from the AI scan</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {live ? <span className="text-body-sm text-muted-foreground">Refreshes every 5 minutes</span> : null}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={saved ? records.isFetching : intraday.isFetching}
                  onClick={() => void (saved ? records : intraday).refetch()}
                >
                  <RefreshCw
                    className={cn(intraday.isFetching && "animate-spin motion-reduce:animate-none")}
                    aria-hidden="true"
                  />{" "}
                  Refresh
                </Button>
                <Button size="sm" variant="ghost" disabled={!shown.length} onClick={exportCsv}>
                  <Download aria-hidden="true" /> Export CSV
                </Button>
                {shown.length ? (
                  <PublishButton
                    title={`NK F&O Screener, ${up ? "R1 to R3 breakout" : "Fire and Forget"}`}
                    text={shown.slice(0, 20).map((r) => `${r.symbol}: ${SCAN_STATUS[r.status].label}${r.entry === null ? "" : `, entry ${num(r.entry)}`}, last ${num(r.last)}`).join("\n") + (shown.length > 20 ? `\nand ${shown.length - 20} more` : "")}
                  />
                ) : null}
              </div>
            </div>
            {shown.length === 0 ? (
              <p className="px-4 pb-4 text-body-sm text-muted-foreground">
                {found && listed.length
                  ? "None of these stocks meets the AI scan's rules. Clear it to see them all."
                  : filter === "signals" && rows.length
                  ? "No signal yet: the listed stocks have not met the entry rule."
                  : "No stock met the first condition."}
              </p>
            ) : asBoard && days.length === 1 ? (
              <SignalBoard
                rows={shown.slice(0, limit)}
                barsOf={(r) => byDay.get(r.day)?.get(r.symbol) ?? []}
                onChart={setChart}
                onReview={setReview}
              />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-3">Symbol</TableHead>
                    <TableHead className="px-3">Status</TableHead>
                    <TableHead className="px-3">Signal</TableHead>
                    <TableHead className="px-3 text-right">Entry</TableHead>
                    {up ? <TableHead className="px-3 text-right">Stop</TableHead> : null}
                    <TableHead className="px-3 text-right" title="As on Zerodha's intraday chart: from the last price traded the day before">{up ? "R2" : "S1"}</TableHead>
                    <TableHead className="px-3 text-right">{up ? "R3" : "S2"}</TableHead>
                    <TableHead className="px-3 text-right">Last</TableHead>
                    <TableHead className="px-3 text-right" title="From entry to exit, or to the last price">
                      Result
                    </TableHead>
                    <TableHead className="px-3 text-right" title="After charges, ₹10,000 per signal">
                      Net
                    </TableHead>
                    {up ? <TableHead className="px-3">Checks</TableHead> : null}
                    <TableHead className="px-3">Note</TableHead>
                    <TableHead className="px-3">
                      <span className="sr-only">AI review</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.slice(0, limit).map((r) => (
                    <TableRow key={`${r.day}${r.symbol}`}>
                      <TableCell className="px-3 py-2">
                        <span className="flex items-center gap-1.5">
                          <RowActions symbol={r.symbol} />
                          <button
                            type="button"
                            onClick={() => setChart(r)}
                            aria-label={`Open ${r.symbol} chart`}
                            className="inline-flex items-center gap-1 rounded-chip font-semibold hover:underline focus-visible:shadow-focus focus-visible:outline-none"
                          >
                            {r.symbol}
                            <ChartCandlestick className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                          </button>
                        </span>
                        {days.length > 1 ? (
                          <span className="block pl-7 text-body-sm text-muted-foreground">{formatDateIST(r.day)}</span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-3 py-2">
                        <Badge variant={SCAN_STATUS[r.status].variant}>{SCAN_STATUS[r.status].label}</Badge>
                      </TableCell>
                      <TableCell className="px-3 py-2">{r.signalAt === null ? num(null) : clock(r.signalAt)}</TableCell>
                      <TableCell className="px-3 py-2 text-right">{num(r.entry)}</TableCell>
                      {up ? <TableCell className="px-3 py-2 text-right">{num(r.stop)}</TableCell> : null}
                      <TableCell className="px-3 py-2 text-right">{num(up ? r.levels.r2 : r.levels.s1)}</TableCell>
                      <TableCell className="px-3 py-2 text-right">{num(up ? r.levels.r3 : r.levels.s2)}</TableCell>
                      <TableCell className="px-3 py-2 text-right">{num(r.last)}</TableCell>
                      <TableCell className={cn("px-3 py-2 text-right", toneOf(r.resultPct))}>
                        {pct(r.resultPct)}
                      </TableCell>
                      <TableCell className={cn("px-3 py-2 text-right", toneOf(r.money?.net))}>
                        {r.money?.net === null || !r.money ? num(null) : rupees(r.money.net)}
                      </TableCell>
                      {up ? (
                        <TableCell className="px-3 py-2">
                          <Checks row={r} />
                        </TableCell>
                      ) : null}
                      <TableCell className="min-w-[200px] px-3 py-2 font-sans text-body-sm text-muted-foreground">
                        {r.note}
                        {up && r.status === "signal" && strong(r.checks) ? " Strong: half at R3, then trail" : ""}
                      </TableCell>
                      <TableCell className="px-3 py-2">
                        <Button size="pill" variant="secondary" onClick={() => setReview(r.symbol)} aria-label={`AI review of ${r.symbol}`}>
                          AI review
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            {shown.length > limit ? (
              <p className="flex items-center justify-center gap-3 border-t border-separator p-3 text-body-sm text-muted-foreground">
                Showing {limit} of {shown.length}
                <Button size="pill" variant="secondary" onClick={() => setLimit(limit + PAGE_ROWS)}>
                  Show more
                </Button>
              </p>
            ) : null}
          </section>
          {past && !sample && !mixed && records.isError ? (
            <p className="text-body-sm text-muted-foreground">
              Not checked against the live record. {records.error.message}
            </p>
          ) : null}
          {past && !sample && !mixed && records.data && !list.length ? (
            <RecordCheckPanel check={checkAgainstRecord(records.data, rows)} />
          ) : null}
          <MissingNote symbols={saved ? [] : scans.length === 1 ? scans[0].skipped : (intraday.data?.failed ?? [])} />
        </>
      ) : null}

      {asBoard ? (
        <Tabs value={tab === "smart" && !withBoard ? "ai" : tab} onValueChange={setTab}>
          <div className="overflow-x-auto">
            <TabsList variant="underline">
              {withBoard ? <TabsTrigger value="smart">Smart money</TabsTrigger> : null}
              <TabsTrigger value="ai">Scan using AI</TabsTrigger>
              <TabsTrigger value="alerts">Alerts</TabsTrigger>
              <TabsTrigger value="rules">Own list and rules</TabsTrigger>
            </TabsList>
          </div>
          {withBoard ? (
            <TabsContent value="smart">
              {smart ?? <p className="text-body text-muted-foreground">Drawn once the scan has found stocks.</p>}
            </TabsContent>
          ) : null}
          {/* Kept while hidden: its answer goes on filtering the stocks above. */}
          <TabsContent value="ai" forceMount className="data-[state=inactive]:hidden">
            {ai ?? <p className="text-body text-muted-foreground">The AI sorts the stocks a scan has found. There are none yet.</p>}
          </TabsContent>
          <TabsContent value="alerts" className="flex flex-col gap-3">
            <AlertsPanel level={level} require={require} />
            <SentAlerts types={NK_ALERTS} />
          </TabsContent>
          <TabsContent value="rules" className="flex max-w-prose flex-col gap-6">
            {saved ? null : <div className="flex flex-col gap-2">{ownList}</div>}
            <div className="flex flex-col gap-2 text-body">{rules}</div>
          </TabsContent>
        </Tabs>
      ) : (
        <>
          <SentAlerts types={NK_ALERTS} />
          {saved ? null : (
            <Disclosure section="intraday-list" summary="Scan my own list" bodyClassName={cn(PANEL, "space-y-1.5 p-4")}>
              {ownList}
            </Disclosure>
          )}
          <Disclosure
            section="intraday-rules"
            summary="The rules"
            bodyClassName={cn(PANEL, "space-y-1.5 p-4 text-body-sm text-muted-foreground")}
          >
            {rules}
          </Disclosure>
          <AlertsPanel level={level} require={require} />
        </>
      )}
      <Disclaimer />
      <AiReviewDialog symbol={review} onClose={() => setReview(null)} />
      <ChartPopup board={board.data} />
      {chart ? (
        <StockChart
          asSheet
          open
          symbol={chart.symbol}
          defaultRange="1W"
          levels={
            up
              ? [
                  { price: chart.levels.r2, label: "R2", kind: "flip" },
                  { price: chart.levels.r3, label: "R3", kind: "callWall" },
                ]
              : [
                  { price: chart.levels.s1, label: "S1", kind: "flip" },
                  { price: chart.levels.s2, label: "S2", kind: "putWall" },
                ]
          }
          overlayNote={`Levels for ${formatDateIST(chart.day)}`}
          onOpenChange={(o) => !o && setChart(null)}
        />
      ) : null}
    </div>
  );
}
