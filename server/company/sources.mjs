/**
 * Where company data comes from.
 *
 *   TradingView  every NSE company in one request: figures, statement history, index membership and the day's candle.
 *                Asked directly: the tv-scraper container uses the same feed, but its company route answers in US
 *                dollars and leaves out the history.
 *   Yahoo        one request per company: daily candles since listing (adjusted for splits, not for dividends),
 *                dividends and splits.
 *   NSE          two files with the listing dates.
 */
import { RENAMED, TV_MAX_CANDLES, createCandleSources } from "../engine/candleSources.mjs";
import { SYMBOL_RE } from "../engine/candleStore.mjs";

const HEADERS = { "User-Agent": "Mozilla/5.0" };
const TIMEOUT_MS = 30_000;
const LISTING_URL = "https://scanner.tradingview.com/india/scan";
const ACTIONS_PAGE = "https://www.nseindia.com/companies-listing/corporate-filings-actions";
const NSE_FILES = ["EQUITY_L.csv", "eq_etfseclist.csv"].map((f) => `https://nsearchives.nseindia.com/content/equities/${f}`);

/** Column of company_facts → TradingView's field. Money in rupees, shares and growth in percent. */
export const FACTS = {
  close: "close", market_cap: "market_cap_basic", enterprise_value: "enterprise_value_fq",
  pe: "price_earnings_ttm", pe_this_year: "non_gaap_price_to_earnings_per_share_forecast_next_fy", pb: "price_book_fq", ev_ebitda: "enterprise_value_ebitda_ttm",
  eps: "earnings_per_share_diluted_ttm", roe: "return_on_equity", roa: "return_on_assets",
  gross_margin: "gross_margin", operating_margin: "operating_margin", net_margin: "net_margin",
  // _fq compares the latest quarter with the same one a year before, _ttm the last four quarters.
  sales_growth_quarter: "total_revenue_yoy_growth_fq", profit_growth_quarter: "earnings_per_share_diluted_yoy_growth_fq",
  sales_growth_year: "total_revenue_yoy_growth_ttm", profit_growth_year: "net_income_yoy_growth_ttm",
  debt_to_equity: "debt_to_equity", current_ratio: "current_ratio_fq", total_debt: "total_debt_fq", cash: "cash_n_short_term_invest_fq",
  dividend_yield: "dividends_yield_current", payout_ratio: "dividend_payout_ratio_ttm", beta: "beta_1_year",
  shares: "total_shares_outstanding", float_shares: "float_shares_outstanding",
  target_mean: "price_target_average", target_high: "price_target_high", target_low: "price_target_low", analysts: "recommendation_total",
};

const YEAR_ITEMS = ["total_revenue", "gross_profit", "ebitda", "net_income", "earnings_per_share_diluted", "total_assets", "total_debt", "free_cash_flow"];
const DAILY_FIELDS = [
  "name", "description", "type", "sector", "industry", "isin", "indexes", "fundamental_currency_code",
  "time", "open", "high", "low", "close", "change_abs", "volume",
  "dividend_ex_date_recent", "dividend_amount_recent", "earnings_release_next_date",
];
const FIELDS = [...new Set([
  ...DAILY_FIELDS,
  "fiscal_period_end_fy", "fiscal_period_end_fq", "fiscal_period_fy_h",
  ...YEAR_ITEMS.flatMap((i) => [`${i}_fy_h`, `${i}_fq_h`]),
  ...Object.values(FACTS),
])];

const APP_NAME = Object.fromEntries(Object.entries(RENAMED).map(([app, now]) => [now, app]));
export const istDay = (sec) => new Date((sec + 19_800) * 1000).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(v) ? v : null);

/** TradingView writes BAJAJ-AUTO with an underscore and trusts with a series (EMBASSY.RR). Null: not a share or fund of NSE. */
export function appSymbol(name) {
  const s = name.replace(/\.RR$/, "").replace(/_/g, "-");
  return SYMBOL_RE.test(s) ? (APP_NAME[s] ?? s) : null;
}

/** The last day of the month `back` months before the one that `sec` is in. */
export function monthEnd(sec, back) {
  const d = new Date(sec * 1000);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - back + 1, 0)).toISOString().slice(0, 10);
}

/** TradingView's lists, newest first, as { period, ends, item, value }. */
export function statements(r) {
  const out = [];
  const add = (period, item, list, back) => (list ?? []).forEach((v, i) => {
    const months = back(i);
    if (Number.isFinite(v) && Number.isFinite(months)) out.push({ period, ends: monthEnd(period === "year" ? r.fiscal_period_end_fy : r.fiscal_period_end_fq, months), item, value: v });
  });
  const years = r.fiscal_period_fy_h ?? [];
  for (const item of YEAR_ITEMS) {
    if (r.fiscal_period_end_fy) add("year", item, r[`${item}_fy_h`], (i) => (years[0] - years[i]) * 12);
    if (r.fiscal_period_end_fq) add("quarter", item, r[`${item}_fq_h`], (i) => i * 3);
  }
  return out;
}

function company(r) {
  const symbol = appSymbol(r.name);
  if (!symbol || !(r.time > 0)) return null;
  const inr = r.fundamental_currency_code === "INR"; // anything else would be off by the exchange rate
  return {
    symbol,
    name: r.description ?? "",
    kind: r.type === "fund" ? "fund" : "stock",
    sector: r.sector ?? "",
    industry: r.industry ?? "",
    isin: r.isin ?? "",
    indexes: [...new Set((r.indexes ?? []).map((i) => i.name))],
    nextResults: r.earnings_release_next_date ? istDay(r.earnings_release_next_date) : null,
    // No date of the last statement: the figures were not asked for.
    facts: inr && r.fiscal_period_end_fq !== undefined ? Object.fromEntries(Object.entries(FACTS).map(([k, f]) => [k, num(r[f])])) : null,
    statements: inr ? statements(r) : [],
    dividend: r.dividend_ex_date_recent && r.dividend_amount_recent > 0 ? { day: istDay(r.dividend_ex_date_recent), value: r.dividend_amount_recent } : null,
    bar: { day: istDay(r.time), open: r.open, high: r.high, low: r.low, close: r.close, volume: r.volume ?? 0 },
    previousClose: Number.isFinite(r.change_abs) ? r.close - r.change_abs : null,
  };
}

/**
 * NSE's corporate actions that Yahoo lacks. A bonus and a split of one day, of which Yahoo gives one: shares after for one
 * before. A rights issue on its ex-date: new shares for each one held, and their price. NSE gives the face value of today,
 * so the price is right for new issues only.
 */
export function nseActions(rows) {
  const days = new Map();
  const rights = [];
  for (const { symbol, subject, exDate, faceVal } of rows) {
    const key = `${appSymbol(symbol)}|${new Date(`${exDate} UTC`).toISOString().slice(0, 10)}`;
    days.set(key, `${days.get(key) ?? ""} ${subject}`);
    const r = subject.match(/rights?\D*?(\d+)\s*:\s*(\d+)\s*@\s*prem\w*\D*?(\d+(?:\.\d+)?)/i);
    const [name, day] = key.split("|");
    if (r && name !== "null" && faceVal > 0) rights.push({ symbol: name, day, kind: "rights", value: r[1] / r[2] }, { symbol: name, day, kind: "rights_price", value: Number((Number(r[3]) + Number(faceVal)).toFixed(2)) });
  }
  return [...rights, ...[...days].flatMap(([key, text]) => {
    const bonus = text.match(/bonus\D*?(\d+)\s*:\s*(\d+)/i);
    const split = text.match(/split.*?\bR[se]\.?\s*(\d+(?:\.\d+)?).*?\bR[se]\.?\s*(\d+(?:\.\d+)?)/i);
    const [symbol, day] = key.split("|");
    return bonus && split && symbol !== "null" ? [{ symbol, day, kind: "bonus", value: 1 + bonus[1] / bonus[2] }, { symbol, day, kind: "split", value: split[1] / split[2] }] : [];
  })];
}

/** NSE's past issues → the issue price of an IPO, on the day of its listing. */
export const ipoPrices = (rows) =>
  rows.flatMap(({ symbol, issuePrice, listingDate, securityType }) => {
    const [value, day, name] = [Number(String(issuePrice ?? "").replace(/,/g, "")), Date.parse(`${listingDate} UTC`), appSymbol(symbol)];
    return name && value > 0 && Number.isFinite(day) && securityType !== "DEBT" ? [{ symbol: name, day: new Date(day).toISOString().slice(0, 10), kind: "ipo_price", value }] : [];
  });

export const goodBar = (b) => [b.open, b.high, b.low, b.close].every((x) => Number.isFinite(x) && x > 0) && b.high >= b.low;

/** Overnight moves of two thirds or more: a split the source did not adjust for, or a long pause in trading. */
export const gaps = (bars) => bars.filter((b, i) => i > 0 && Math.abs(Math.log(b.close / bars[i - 1].close)) > 0.51).length;

/** TradingView's candles, after Yahoo's of the days before them, put on the same scale. */
export function joined(yahoo, tv) {
  const same = yahoo.find((b) => b.day === tv[0].day);
  if (!same) return null;
  const f = tv[0].close / same.close;
  return [...yahoo.filter((b) => b.day < tv[0].day).map((b) => ({ day: b.day, open: b.open * f, high: b.high * f, low: b.low * f, close: b.close * f, volume: b.volume / f })), ...tv];
}

export function createCompanySources({ fetchImpl = globalThis.fetch, tvUrl } = {}) {
  const scraper = createCandleSources({ yahoo: async () => [], tvUrl, fetchImpl });
  const get = (url, init = {}) => fetchImpl(url, { ...init, headers: { ...HEADERS, ...init.headers }, signal: AbortSignal.timeout(TIMEOUT_MS) });

  return {
    /** Every company of NSE; without `figures` only names, prices and dividends. */
    async companies({ figures = true } = {}) {
      const columns = figures ? FIELDS : DAILY_FIELDS;
      const body = JSON.stringify({ columns, range: [0, 10_000], filter: [{ left: "exchange", operation: "equal", right: "NSE" }], sort: { sortBy: "market_cap_basic", sortOrder: "desc" } });
      const res = await get(LISTING_URL, { method: "POST", body, headers: { "Content-Type": "application/json" } });
      if (!res.ok) throw new Error(`TradingView answered ${res.status}`);
      const { data = [] } = await res.json();
      const out = new Map();
      for (const { d } of data) {
        const c = company(Object.fromEntries(columns.map((f, i) => [f, d[i]])));
        if (c && !out.has(c.symbol)) out.set(c.symbol, c);
      }
      return [...out.values()];
    },

    /**
     * Daily candles and events from `from` (s) on, oldest first; null when Yahoo does not know the symbol.
     * An error with `busy` means Yahoo wants a pause.
     */
    async history(symbol, from = 0) {
      const ticker = symbol.startsWith("^") ? symbol : `${RENAMED[symbol] ?? symbol}.NS`;
      const res = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&period1=${from}&period2=${Math.floor(Date.now() / 1000)}&events=div,splits`);
      if (res.status === 404) return null;
      if (!res.ok) throw Object.assign(new Error(`Yahoo answered ${res.status}`), { busy: res.status === 429 || res.status >= 500 });
      const r = (await res.json()).chart?.result?.[0];
      if (!r) return null;
      const q = r.indicators?.quote?.[0] ?? {};
      const days = new Map(); // Yahoo can add a second, live candle for today
      (r.timestamp ?? []).forEach((t, i) => {
        const bar = { day: istDay(t), open: q.open?.[i], high: q.high?.[i], low: q.low?.[i], close: q.close?.[i], volume: q.volume?.[i] ?? 0 };
        if (goodBar(bar)) days.set(bar.day, bar);
      });
      return {
        bars: [...days.values()],
        actions: [
          ...Object.values(r.events?.dividends ?? {}).map((e) => ({ day: istDay(e.date), kind: "dividend", value: e.amount })),
          ...Object.values(r.events?.splits ?? {}).map((e) => ({ day: istDay(e.date), kind: "split", value: e.numerator / e.denominator })),
        ].filter((a) => Number.isFinite(a.value) && a.value > 0),
      };
    },

    /** Yahoo's history with its unadjusted splits taken from the tv-scraper container; as it was when that does not help. */
    async repaired(symbol, bars) {
      const before = gaps(bars);
      if (!before) return bars;
      // Asked for more candles than there are, the container never answers.
      const tv = await scraper.tradingview(symbol, "1d", Math.max(1, Math.min(TV_MAX_CANDLES, Math.floor(bars.length * 0.97)))).catch(() => []);
      const better = tv.length ? joined(bars, tv.map(({ time, ...b }) => ({ ...b, day: istDay(time) }))) : null;
      return better && gaps(better) < before ? better : bars;
    },

    /** Bonus issues with a split, rights issues and IPOs, `from` to `to`. NSE answers only with the cookies of its page. */
    async nseActions(from, to) {
      const date = (iso) => iso.split("-").reverse().join("-");
      const page = await get(ACTIONS_PAGE);
      await page.arrayBuffer();
      const Cookie = page.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
      const read = async (path) => {
        const res = await get(`https://www.nseindia.com/api/${path}`, { headers: { Cookie, Referer: ACTIONS_PAGE } });
        if (!res.ok) throw new Error(`NSE answered ${res.status}`);
        return res.json();
      };
      const actions = await read(`corporates-corporateActions?index=equities&from_date=${date(from)}&to_date=${date(to)}`);
      const ipos = ipoPrices(await read("public-past-issues"));
      return [...nseActions(actions.filter((r) => r.series !== "GS" && r.exDate !== "-")), ...ipos.filter((r) => r.day >= from && r.day <= to)];
    },

    /** Symbol → day it was listed. */
    async listingDates() {
      const out = new Map();
      for (const url of NSE_FILES) {
        const res = await get(url);
        if (!res.ok) throw new Error(`NSE answered ${res.status}`);
        for (const line of (await res.text()).split(/\r?\n/).slice(1)) {
          const date = line.match(/,(\d{1,2})-([A-Za-z]{3})-(\d{2,4}),/);
          const symbol = appSymbol(line.split(",")[0].trim());
          if (!date || !symbol) continue;
          const year = date[3].length === 2 ? `20${date[3]}` : date[3];
          const t = Date.parse(`${date[1]} ${date[2]} ${year} UTC`);
          if (Number.isFinite(t)) out.set(symbol, new Date(t).toISOString().slice(0, 10));
        }
      }
      return out;
    },
  };
}
