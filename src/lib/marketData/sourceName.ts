import { getBrokerInfo } from "@/lib/brokerConfig";

const SOURCE_NAME: Record<string, string> = { nse: "NSE", bse: "BSE", yahoo: "Yahoo", tradingview: "TradingView", cache: "Cache", sample: "Sample", kitecli: "Zerodha", database: "Local DB", stored: "Saved candles", none: "Offline" };

/** Display name of a data source: an exchange, a saved copy, or any broker by its id without its API's name ("Zerodha (Kite)" → "Zerodha"). */
export function sourceDisplayName(source: string): string {
  return SOURCE_NAME[source] ?? getBrokerInfo(source)?.name.replace(/ \(.*\)$/, "") ?? source.toUpperCase();
}
