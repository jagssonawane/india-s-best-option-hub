import { kiteCliUrl } from "../brokers/zerodhaClient.mjs";

const FIRST_PAUSE_MS = 5000;
const CLI_LONGEST_PAUSE_MS = 60_000;

/**
 * The same feed through the Kite CLI service: one line of JSON per tick. It never gives up: after a new
 * login the next attempt works, and without one the service answers by itself, without asking Kite.
 * Not brokerFetch: that is for broker hosts and ends every request after some seconds; this one stays open.
 */
export function createCliFeed({ onTick, onStatus }) {
  const refs = new Map(); // token -> ref
  let abort = null;
  let closed = false;
  let delay = FIRST_PAUSE_MS;
  let timer = null;

  async function read(signal) {
    const res = await fetch(`${kiteCliUrl()}/stream?tokens=${[...refs.keys()].join()}`, { signal, redirect: "error" });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? `HTTP ${res.status}`);
    let rest = "";
    let live = false;
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const t = JSON.parse(line);
        if (t.error) throw new Error(t.error);
        const ref = refs.get(String(t.instrument_token));
        if (!ref || !(t.last_price > 0)) continue;
        if (!live) { live = true; onStatus({ connected: true }); }
        onTick({
          token: String(t.instrument_token), exchange: ref.exchange, ltp: t.last_price, open: t.open, high: t.high, low: t.low, close: t.close,
          volume: t.volume, oi: t.oi, bid: t.depth?.buy?.[0]?.price || null, ask: t.depth?.sell?.[0]?.price || null,
        });
      }
    }
    throw new Error("The feed ended");
  }

  function connect() {
    clearTimeout(timer);
    abort?.abort();
    if (closed || !refs.size) return;
    const mine = (abort = new AbortController());
    const since = Date.now();
    read(mine.signal).catch((e) => {
      if (mine !== abort || closed) return; // replaced by a newer one
      onStatus({ connected: false, reason: `Kite CLI: ${e?.message === "fetch failed" ? "the service is not running" : String(e?.message ?? e).slice(0, 120)}` });
      if (Date.now() - since > CLI_LONGEST_PAUSE_MS) delay = FIRST_PAUSE_MS; // it did work for a while
      timer = setTimeout(connect, delay * (1 + Math.random() / 2));
      delay = Math.min(delay * 2, CLI_LONGEST_PAUSE_MS);
    });
  }

  return {
    subscribe(list = []) {
      const before = refs.size;
      for (const ref of list) if (/^\d+$/.test(String(ref?.token ?? ""))) refs.set(String(ref.token), ref);
      if (refs.size !== before) connect();
    },
    unsubscribe(list = []) {
      if (list.filter((ref) => refs.delete(String(ref?.token))).length) connect();
    },
    close() {
      closed = true;
      clearTimeout(timer);
      abort?.abort();
    },
  };
}
