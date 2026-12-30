/**
 * On-disk state of the background engine, under the proxy's cache dir (.cache/engine/ by default):
 *
 *   secrets.json   Telegram bot token + chat id and the webhook URL. Mode 0600 in a 0700 folder,
 *                  written atomically. Never sent to a client: status() returns masked values only.
 *   state.json     The synced rule set, the paper book and the on/off switch (0600 too: rules can
 *                  carry private notes). Survives a proxy restart.
 *   trades.json    Every trade alert that was sent and how it ended (performance.mjs), kept for a year.
 *   option-trades.json   The paper trades in options of the NK F&O Screener (optionTrades.mjs), kept for a year.
 *   log/<yyyy-mm-dd>.ndjson   The trigger log, one file per IST day, 30-day retention.
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync, promises as fsp } from "node:fs";
import { join } from "node:path";

const IST_MS = 330 * 60_000;
export const istDateOf = (ms) => new Date(ms + IST_MS).toISOString().slice(0, 10);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Write `data` as JSON with owner-only permissions (tmp file + rename, then chmod for old files). */
export function writePrivateJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data), { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, file);
  try { chmodSync(file, 0o600); } catch { /* not supported (Windows) */ }
}

export function createEngineStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch { /* best effort */ }
  const secretsFile = join(dir, "secrets.json");
  const stateFile = join(dir, "state.json");
  const tradesFile = join(dir, "trades.json");
  const optionTradesFile = join(dir, "option-trades.json");
  const logDir = join(dir, "log");
  mkdirSync(logDir, { recursive: true, mode: 0o700 });

  let secrets = readJson(secretsFile) ?? {};
  return {
    dir,
    secretsFile,
    logDir,
    /** The raw secrets (server side only). */
    secrets: () => ({ ...secrets }),
    setSecrets(patch) {
      const next = { ...secrets };
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === "") delete next[k];
        else next[k] = v;
      }
      writePrivateJson(secretsFile, next);
      secrets = next;
    },
    loadState: () => readJson(stateFile),
    loadTrades: () => readJson(tradesFile),
    saveTrades: (trades) => writePrivateJson(tradesFile, trades),
    loadOptionTrades: () => readJson(optionTradesFile),
    saveOptionTrades: (data) => writePrivateJson(optionTradesFile, data),
    saveState(state) {
      writePrivateJson(stateFile, state);
    },
  };
}

// ── Trigger log ──

/**
 * Append-only NDJSON trigger log. Every entry gets a `seq` that is unique and increasing (epoch ms,
 * bumped by one on a tie), which is the pagination cursor of GET /api/x/engine/log?since=.
 */
export function createTriggerLog(logDir, { retentionDays = 30, now = () => Date.now() } = {}) {
  let lastSeq = 0;
  let prunedOn = "";
  const fileFor = (ms) => join(logDir, `${istDateOf(ms)}.ndjson`);

  async function prune() {
    const today = istDateOf(now());
    if (prunedOn === today) return 0;
    prunedOn = today;
    const cutoff = istDateOf(now() - retentionDays * 86_400_000);
    let removed = 0;
    let files = [];
    try { files = await fsp.readdir(logDir); } catch { return 0; }
    for (const f of files) {
      const m = /^(\d{4}-\d{2}-\d{2})\.ndjson$/.exec(f);
      if (m && m[1] < cutoff) {
        try { await fsp.unlink(join(logDir, f)); removed++; } catch { /* in use */ }
      }
    }
    return removed;
  }

  async function append(entry) {
    const t = now();
    const seq = Math.max(t, lastSeq + 1);
    lastSeq = seq;
    const line = { seq, ...entry };
    await fsp.appendFile(fileFor(seq), `${JSON.stringify(line)}\n`, { encoding: "utf8", mode: 0o600 });
    prune().catch(() => undefined);
    return line;
  }

  /**
   * Entries with seq > since, oldest first, at most `limit`. `next` is the cursor for the next page
   * (null when there is nothing more). With `newest`, the last `limit` entries instead of the first. `types` keeps only those
   * message types; `updates: false` leaves out the scanners' regular updates, which come every few minutes.
   */
  async function read({ since = 0, limit = 100, newest = false, types = null, updates = true } = {}) {
    const lim = Math.min(500, Math.max(1, Math.floor(limit) || 100));
    const from = Math.max(since, now() - retentionDays * 86_400_000);
    let files = [];
    try { files = (await fsp.readdir(logDir)).filter((f) => /^\d{4}-\d{2}-\d{2}\.ndjson$/.test(f)).sort(); } catch { files = []; }
    const firstDay = istDateOf(from);
    const fits = (e) => (!types || types.includes(e.type)) && (updates || !/_update$/.test(e.type ?? ""));
    const out = [];
    let more = false;
    for (const f of files) {
      if (f.slice(0, 10) < firstDay) continue;
      let text = "";
      try { text = await fsp.readFile(join(logDir, f), "utf8"); } catch { continue; }
      for (const raw of text.split("\n")) {
        if (!raw) continue;
        let e;
        try { e = JSON.parse(raw); } catch { continue; }
        if (!(typeof e?.seq === "number") || e.seq <= since || !fits(e)) continue;
        if (out.length >= lim) {
          more = true;
          if (!newest) break;
          out.shift();
        }
        out.push(e);
      }
      if (more && !newest) break;
    }
    out.sort((a, b) => a.seq - b.seq);
    return { entries: out, next: more && !newest ? out[out.length - 1].seq : null };
  }

  return { append, read, prune };
}
