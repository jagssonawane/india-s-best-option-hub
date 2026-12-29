/** A made-up portfolio to try the pages with. The trades are invented; the prices are real NSE prices of those days, before later splits. */
import { mergeTxns, type NewTxn, type Portfolio } from "./store";

export const DEMO_ID = "demo";

/**
 * Day, side, stock, shares, price. Between them they need every rule of the reports: a purchase before 2018, splits and
 * bonuses, an intraday trade, short-term and long-term gains and losses, a gold fund, dividends and open losses.
 */
const TRADES = `
2016-11-15 BUY RELIANCE 40 939.2
2017-06-20 BUY HDFCBANK 30 1686.4
2018-05-14 BUY YESBANK 200 344.8
2019-09-05 BUY ITC 300 244.25
2020-04-07 BUY INFY 60 639.0
2020-05-20 BUY TATASTEEL 100 283.0
2020-11-10 BUY IRCTC 30 1374.25
2021-02-03 BUY SBIN 150 335.95
2021-08-02 SELL TATASTEEL 60 1410.0
2021-12-15 SELL YESBANK 200 13.75
2022-01-10 BUY GOLDBEES 1000 41.07
2022-06-20 BUY NIFTYBEES 300 167.31
2022-09-05 BUY TITAN 20 2627.35
2023-01-16 SELL RELIANCE 15 2329.7
2023-03-20 BUY CDSL 50 951.3
2023-08-11 BUY WIPRO 150 413.0
2023-11-06 BUY HAL 40 1934.75
2024-01-08 SELL INFY 20 1522.8
2024-02-12 BUY HAL 10 2846.05
2024-04-15 SELL IRCTC 75 1029.5
2024-06-04 BUY SBIN 100 897
2024-06-04 SELL SBIN 100 775.2
2024-07-22 BUY MARUTI 8 12641.25
2024-09-23 SELL HAL 20 4437.95
2024-11-18 BUY ASIANPAINT 40 2483.7
2025-03-04 SELL CDSL 40 1116.25
2025-05-12 BUY TCS 25 3620.4
2025-08-18 BUY SUNPHARMA 60 1632.7
2025-11-10 BUY LT 25 3918.5
2026-01-12 SELL ITC 100 338.4
2026-02-16 BUY ICICIBANK 80 1411.6
2026-04-20 SELL GOLDBEES 400 125.0
2026-05-18 BUY DIXON 5 10780.0
2026-06-15 SELL TITAN 10 4283.5
2026-07-20 SELL TCS 10 2251.1
2026-08-17 BUY INFY 30 1139.9
2026-09-15 SELL DIXON 2 13180.0
2026-10-12 SELL HAL 10 4760.0
2026-11-09 BUY SBIN 50 1042.0
2026-11-23 SELL WIPRO 100 187.29
`;

const round = (v: number) => Math.round(v * 100) / 100;

export function demoPortfolio(): Portfolio {
  const trades = TRADES.trim().split("\n").map((line): NewTxn => {
    const [date, side, symbol, qty, price] = line.split(" ");
    const value = Number(qty) * Number(price);
    // Delivery with a broker that takes no brokerage: stamp duty on a purchase, the depository's fee on a sale, exchange and SEBI fees with GST.
    const charges = value * 0.0000307 * 1.18 + (side === "BUY" ? value * 0.00015 : 15.93);
    return { symbol, side: side as "BUY" | "SELL", qty: Number(qty), price: Number(price), date, charges: round(charges), stt: Math.round(value * 0.001), source: "demo" };
  });
  return { id: DEMO_ID, name: "Demo portfolio", txns: mergeTxns([], trades).txns, events: {} };
}
