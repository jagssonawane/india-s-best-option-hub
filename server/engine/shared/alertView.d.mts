export interface AlertItem {
  /** The NSE symbol or currency pair, whose chart can be opened. */
  symbol: string | null;
  /** A sector. */
  name?: string;
  /** What happened or what to do: "Buy 28,035.00 at 12:00". */
  lead: string;
  tone: "up" | "down" | null;
  /** [label, value]; the label can be empty. */
  facts: Array<[label: string, value: string]>;
  notes: string[];
}
export type AlertRow = { heading: string } | { text: string } | { item: AlertItem };
export interface AlertText {
  type?: string;
  title: string;
  message: string;
}
export function alertView(e: AlertText): { title: string; rows: AlertRow[] };
export function telegramHtml(e: AlertText, time?: string): string;
export function visible(html: string): string;
