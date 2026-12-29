/**
 * Chart pictures of the scanner's stocks, for Telegram. A hidden browser draws them with the app's own
 * chart library from candles it is handed; the page has no network. Without a browser `drawCharts`
 * throws and the caller sends plain text. CHROMIUM_PATH names the browser of the Docker image.
 */
import { readFile } from "node:fs/promises";
import { clock, sessionBars } from "./shared/intradayScan.mjs";
import { SCAN_NAMES, price } from "./scanReport.mjs";

const LIBRARY = new URL("../../node_modules/lightweight-charts/dist/lightweight-charts.standalone.production.js", import.meta.url);
const NO_BROWSER = "No browser to draw with. Install Google Chrome, or run: npx playwright install chromium";
const LIMIT_MS = 60_000; // ten charts took 18 s in Docker on a busy computer
const IST_SEC = 19_800; // the library writes times as UTC
const BARS = 80;
/** The dark theme of src/index.css. */
const COLOR = { up: "#04b485", down: "#ff643d", level: "#8aa4ff", vwap: "#f5b83d" };

/** What to draw for one row of scanDay(): `bars` are 5-minute candles that may start some days earlier. */
export function chartOf(row, { detail, bars, day, nowSec }) {
  const L = row.levels;
  const from = Date.parse(`${day}T00:00:00+05:30`) / 1000;
  const at = (endMinute) => from + (endMinute - 5) * 60 + IST_SEC;
  const long = row.scanner === "r1r3";
  const closed = bars.filter((b) => b.time + 300 <= nowSec).sort((a, b) => a.time - b.time);
  // A stock of the list has no signal yet.
  const markers = row.signalAt === null ? [] : [{ time: at(row.signalAt), below: long, color: long ? COLOR.up : COLOR.down, text: long ? "Buy" : "Sell" }];
  if (row.partialAt !== null) markers.push({ time: at(row.partialAt), below: !long, color: COLOR.level, text: "R3" });
  if (row.scanner === "r1r3" && row.endedAt !== null && row.exit !== null)
    markers.push({ time: at(row.endedAt), below: !long, color: COLOR.level, text: "Exit" });
  return {
    symbol: row.symbol,
    title: `${SCAN_NAMES[row.scanner]}, ${row.signalAt === null ? "on the list, no signal yet" : `signal at ${clock(row.signalAt)}`}`,
    detail,
    candles: closed.slice(-BARS).map(({ time, open, high, low, close }) => ({ time: time + IST_SEC, open, high, low, close })),
    vwap: sessionBars(bars, day, nowSec).filter((b) => b.vwap !== null).map((b) => ({ time: at(b.end), value: b.vwap })),
    lines: [
      ...(row.entry !== null ? [{ label: "Entry", price: row.entry, color: "#ffffff" }] : []),
      ...(row.stop !== null ? [{ label: "Stop", price: row.stop, color: COLOR.down }] : []),
      ...(long ? ["r2", "r3"] : ["s1", "s2", "s3"]).map((k) => ({ label: k.toUpperCase(), price: L[k], color: COLOR.level })),
    ],
    markers,
  };
}

/** What to draw for one idea of the forex playbook, on 5-minute candles in unix seconds. */
export function ideaChart(s, bars) {
  const long = s.side > 0;
  const at = s.filled ?? s.at - 300;
  const candles = bars.slice(-BARS).map(({ time, open, high, low, close }) => ({ time: time + IST_SEC, open, high, low, close }));
  return {
    symbol: s.sym,
    title: `${s.strat}, ${long ? "buy" : "sell"}, 5-minute candles`,
    detail: `Entry ${s.entry.toFixed(s.digits)}, stop ${s.stop.toFixed(s.digits)}, exits ${s.tp1.toFixed(s.digits)} and ${s.tp2.toFixed(s.digits)}`,
    digits: s.digits,
    candles,
    vwap: [],
    lines: [
      { label: "Entry", price: s.entry, color: "#ffffff" },
      { label: "Stop", price: s.stop, color: COLOR.down },
      { label: "Half out", price: s.tp1, color: COLOR.up },
      { label: "Rest out", price: s.tp2, color: COLOR.up },
      ...[...new Set(s.gap ?? s.level ?? [])].map((price, i) => ({ label: `${s.gap ? "FVG" : "Level"} ${i ? "top" : "bottom"}`, price, color: COLOR.level })),
    ],
    // The library refuses a marker outside the candles.
    markers: candles.some((c) => c.time === at + IST_SEC) ? [{ time: at + IST_SEC, below: long, color: long ? COLOR.up : COLOR.down, text: long ? "Buy" : "Sell" }] : [],
  };
}

const PAGE = `<!doctype html><meta charset="utf-8"><style>
body{margin:0;background:#0b0e14;color:#e8ecf4;font:15px -apple-system,"Segoe UI",Roboto,sans-serif}
header{padding:16px 20px 10px}h1{margin:0;font-size:24px}p{margin:4px 0 0;color:#aab3c5}#detail{color:#e8ecf4}
#chart{width:960px;height:500px}</style>
<header><h1 id="symbol"></h1><p id="title"></p><p id="detail"></p></header><div id="chart"></div>`;

/* Runs inside the hidden page. */
/* global window, document, LightweightCharts */
function draw({ c, COLOR }) {
  for (const k of ["symbol", "title", "detail"]) document.getElementById(k).textContent = c[k];
  const box = document.getElementById("chart");
  window.drawn?.remove();
  const chart = (window.drawn = LightweightCharts.createChart(box, {
    width: 960,
    height: 500,
    layout: { background: { color: "#0b0e14" }, textColor: "#aab3c5", fontSize: 13 },
    grid: { vertLines: { color: "#171c27" }, horzLines: { color: "#171c27" } },
    rightPriceScale: { borderColor: "#2a3142" },
    timeScale: { borderColor: "#2a3142", timeVisible: true, rightOffset: 9 },
  }));
  const prices = c.lines.map((l) => l.price);
  const candles = chart.addSeries(LightweightCharts.CandlestickSeries, {
    upColor: COLOR.up, wickUpColor: COLOR.up, downColor: COLOR.down, wickDownColor: COLOR.down, borderVisible: false,
    ...(c.digits === undefined ? {} : { priceFormat: { type: "price", precision: c.digits, minMove: 10 ** -c.digits } }),
    lastValueVisible: false, priceLineVisible: false,
    // The levels stay in view even when the price is far from them.
    autoscaleInfoProvider: (original) => {
      const r = original()?.priceRange;
      return { priceRange: { minValue: Math.min(...prices, r?.minValue ?? Infinity), maxValue: Math.max(...prices, r?.maxValue ?? -Infinity) } };
    },
  });
  candles.setData(c.candles);
  for (const l of c.lines) candles.createPriceLine({ price: l.price, color: l.color, title: l.label, lineWidth: 1, lineStyle: 2, axisLabelVisible: true });
  if (c.vwap.length) chart.addSeries(LightweightCharts.LineSeries, { color: COLOR.vwap, lineWidth: 2, title: "VWAP", priceLineVisible: false }).setData(c.vwap);
  LightweightCharts.createSeriesMarkers(
    candles,
    c.markers.map((m) => ({ time: m.time, position: m.below ? "belowBar" : "aboveBar", shape: m.below ? "arrowUp" : "arrowDown", color: m.color, text: m.text })),
  );
  chart.timeScale().fitContent();
  // The library paints in the next frames.
  return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
}

/** One JPEG per chart, in order. Throws when any of them cannot be drawn within a minute. */
export async function drawCharts(charts) {
  // The proxy shuts itself down; Playwright must not end the process on Ctrl+C.
  const options = { timeout: 15_000, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) };
  const { chromium } = await import("playwright").catch(() => { throw new Error(NO_BROWSER); });
  // Playwright's Chromium, or the installed Google Chrome with an empty profile of its own.
  const browser = await chromium
    .launch(options)
    .catch(() => chromium.launch({ ...options, channel: "chrome" }))
    .catch(() => { throw new Error(NO_BROWSER); });
  let timer;
  const late = new Promise((_, no) => (timer = setTimeout(() => no(new Error("Drawing the charts took too long.")), LIMIT_MS)));
  const work = async () => {
    const page = await browser.newPage({ viewport: { width: 960, height: 610 }, deviceScaleFactor: 1.5, offline: true });
    await page.setContent(PAGE);
    await page.addScriptTag({ content: await readFile(LIBRARY, "utf8") });
    const out = [];
    for (const c of charts) {
      await page.evaluate(draw, { c, COLOR });
      out.push(await page.screenshot({ type: "jpeg", quality: 90 }));
    }
    return out;
  };
  try {
    return await Promise.race([work(), late]);
  } finally {
    clearTimeout(timer);
    await browser.close().catch(() => undefined);
  }
}
