/** Three ways to fill a portfolio: broker files, the connected broker, and single trades typed in. */
import { useId, useRef, useState, type ReactNode } from "react";
import { FileUp, Loader2, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Segmented } from "@/components/strategy/Segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fetchStocks, readBroker, syncBroker } from "@/lib/portfolio/api";
import { addHoldings, addTrades, cleanSymbol, readBrokerCsv, withSymbols, type Read } from "@/lib/portfolio/import";
import { addDays, type InfoMap } from "@/lib/portfolio/ledger";
import { newId, type Portfolio } from "@/lib/portfolio/store";
import type { PortfolioView } from "./usePortfolio";

const MAX_BYTES = 15 * 1024 * 1024;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children(id)}
    </div>
  );
}

/** `onUse`: an empty portfolio shows this panel by itself; it must stay for the result of the first import. */
export function AddData({ view, portfolio, onUse }: { view: PortfolioView; portfolio: Portfolio; onUse: () => void }) {
  const { today } = view;
  const broker = syncBroker();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [from, setFrom] = useState(addDays(today, -365));
  const blank = { symbol: "", side: "BUY" as "BUY" | "SELL", qty: "", price: "", date: today, charges: "" };
  const [form, setForm] = useState(blank);

  /** Trades first: they explain a part of the holdings. */
  const add = async (p: Portfolio, read: Read, source: string, out: string[]): Promise<Portfolio> => {
    const all = [...read.trades, ...read.holdings];
    let info: InfoMap = view.info;
    if (all.length)
      try {
        info = await fetchStocks({ symbols: [...new Set([...all.map((r) => r.symbol), ...p.txns.map((t) => t.symbol)])], isins: [...new Set(all.map((r) => r.isin).filter(Boolean))] });
      } catch (e) {
        out.push((e as Error).message);
      }
    const trades = withSymbols(read.trades, info);
    const holdings = withSymbols(read.holdings, info);
    const a = addTrades(p, trades.rows, info);
    const b = addHoldings(a.portfolio, holdings.rows, info, today, source);
    if (read.trades.length) out.push(`${plural(a.added, "new trade")}, ${a.known} already here.`);
    if (read.holdings.length) out.push(b.added ? `${plural(b.added, "holding")} added without a purchase date. Import the tradebook, or enter the date under Transactions, to see long-term and tax.` : "The holdings agree with the trades.");
    if (b.fewer.length) out.push(`The broker shows fewer shares than this portfolio for ${b.fewer.slice(0, 8).join(", ")}: a sale is missing here.`);
    if (read.derivatives) out.push(`${plural(read.derivatives, "row")} of futures, options or other markets left out. Import those in the Trade journal.`);
    const unknown = [...new Set([...trades.unknown, ...holdings.unknown])];
    if (unknown.length && info.size) out.push(`Not found on NSE, so without a price: ${unknown.slice(0, 8).join(", ")}${unknown.length > 8 ? ` and ${unknown.length - 8} more` : ""}.`);
    out.push(...read.issues.slice(0, 5), ...(read.issues.length > 5 ? [`${read.issues.length - 5} more lines could not be read.`] : []));
    return b.portfolio;
  };
  const run = async (job: (p: Portfolio, out: string[]) => Promise<Portfolio>) => {
    onUse();
    setBusy(true);
    const out: string[] = [];
    try {
      const next = await job(portfolio, out);
      if (next !== portfolio) view.update(portfolio.id, () => next);
    } catch (e) {
      out.push((e as Error).message);
    } finally {
      setNotes(out);
      setBusy(false);
    }
  };
  const readFiles = (files: File[]) =>
    run(async (p, out) => {
      for (const f of files) {
        if (files.length > 1) out.push(`${f.name}:`);
        if (f.size > MAX_BYTES) out.push("The file is larger than 15 MB. Export one year at a time.");
        else p = await add(p, readBrokerCsv(await f.text()), "file", out);
      }
      return p;
    });

  const qty = Number(form.qty);
  const price = Number(form.price);
  const valid = cleanSymbol(form.symbol) && qty > 0 && form.price !== "" && price >= 0 && form.date && form.date <= today && !(Number(form.charges) < 0);
  const addOne = () => {
    if (!valid) return;
    onUse();
    const symbol = cleanSymbol(form.symbol);
    view.update(portfolio.id, (p) => ({ ...p, txns: [...p.txns, { id: newId(), symbol, side: form.side, qty, price, date: form.date, charges: Number(form.charges) || 0, stt: 0, source: "typed" }] }));
    toast.success(`${form.side === "BUY" ? "Purchase" : "Sale"} of ${symbol} added`);
    setForm({ ...blank, date: form.date });
  };
  const field = (k: "symbol" | "qty" | "price" | "date" | "charges") => ({ value: form[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <section className="space-y-2">
        <h3 className="text-body font-semibold">Broker files</h3>
        <p className="text-body-sm text-muted-foreground">
          The equity tradebook as CSV gives dates, gains and tax. A holdings CSV gives only what you own now. The columns of Zerodha, Dhan, Upstox, Angel One, Groww, ICICI Direct, HDFC and similar files are recognised by their names.
        </p>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => file.current?.click()}>
          {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <FileUp aria-hidden="true" />} Choose CSV files
        </Button>
        <input
          ref={file}
          type="file"
          multiple
          accept=".csv,.txt,text/csv"
          className="hidden"
          aria-label="Broker CSV files"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) void readFiles(files);
          }}
        />
      </section>

      <section className="space-y-2">
        <h3 className="text-body font-semibold">Connected broker</h3>
        {broker ? (
          <>
            <p className="text-body-sm text-muted-foreground">
              {broker.history ? "Dhan gives your past trades with their charges, and your holdings." : `${broker.name} gives your holdings and today's trades. Use its tradebook file for older trades.`} Nothing is ordered or changed there.
            </p>
            <div className="flex flex-wrap items-end gap-2">
              {broker.history ? <Field label="Trades since">{(id) => <Input id={id} type="date" className="w-40" max={today} value={from} onChange={(e) => setFrom(e.target.value)} />}</Field> : null}
              <Button variant="outline" size="sm" disabled={busy || !from} onClick={() => void run(async (p, out) => add(p, await readBroker(from, today), broker.id, out))}>
                {busy ? <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <RefreshCw aria-hidden="true" />} Sync {broker.name}
              </Button>
            </div>
          </>
        ) : (
          <p className="text-body-sm text-muted-foreground">
            No broker is connected. Choose one in{" "}
            <Link to="/broker-settings" className="text-primary-ink underline-offset-4 hover:underline">
              Broker settings
            </Link>
            .
          </p>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-body font-semibold">One trade</h3>
        <form
          className="grid grid-cols-2 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addOne();
          }}
        >
          <Field label="NSE symbol">{(id) => <Input id={id} placeholder="INFY" autoCapitalize="characters" {...field("symbol")} />}</Field>
          <div className="grid gap-1.5">
            <Label>Side</Label>
            <Segmented value={form.side} options={[{ value: "BUY", label: "Buy" }, { value: "SELL", label: "Sell" }]} onChange={(side) => setForm({ ...form, side })} ariaLabel="Side" />
          </div>
          <Field label="Shares">{(id) => <Input id={id} type="number" min="0" step="any" {...field("qty")} />}</Field>
          <Field label="Price">{(id) => <Input id={id} type="number" min="0" step="any" {...field("price")} />}</Field>
          <Field label="Date">{(id) => <Input id={id} type="date" max={today} {...field("date")} />}</Field>
          <Field label="Charges without STT">{(id) => <Input id={id} type="number" min="0" step="any" {...field("charges")} />}</Field>
          <Button type="submit" size="sm" className="col-span-2 justify-self-start" disabled={!valid}>
            Add trade
          </Button>
        </form>
      </section>

      {notes.length ? (
        <ul role="status" className="space-y-1 rounded-tile bg-muted px-3 py-2 text-body-sm lg:col-span-3">
          {notes.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
