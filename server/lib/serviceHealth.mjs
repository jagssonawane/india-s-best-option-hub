/**
 * Checks the services Option Hub depends on every 15 minutes and remembers since when each one is up or down.
 * shortcut: kept in memory, so "since" restarts with the proxy; save it to disk if that history matters.
 */
export const HEALTH_INTERVAL_MS = 15 * 60_000;
/** `npm run dev` starts the Python services together with the proxy: give them time to open their ports. */
const FIRST_CHECK_MS = 30_000;
/** "Check now" cannot ask the services more often than this. */
const MIN_GAP_MS = 10_000;

/** Throws unless `url` answers. `anyStatus`: for a service without a health route, any HTTP answer will do. `json`: return the answer. */
export async function ping(url, { anyStatus = false, json = false, timeoutMs = 5000, fetchImpl = fetch } = {}) {
  let res;
  try {
    res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new Error("Not answering");
  }
  if (!res.ok && !anyStatus) throw new Error(`Answered with an error (HTTP ${res.status})`);
  if (json) return res.json();
  await res.body?.cancel();
}

/** An address without the user name and password it may carry. */
export const shownUrl = (url) => (URL.canParse(url) ? new URL(url).origin : "Invalid address");

/**
 * `services`: [{ id, name, use, where, check }]. `check` throws when the service is down and may return
 * `{ off: true }` (not set up) or a newer `where`; a null `check` also means not set up.
 */
export function createServiceHealth(services, { now = Date.now } = {}) {
  const rows = services.map(({ id, name, use, where = null, check }) => ({ id, name, use, where, status: check ? "unknown" : "off", since: null, error: null }));
  let checkedAt = null;
  let nextCheckAt = null;
  let running = null;
  let timer = null;

  async function checkOne(service, row) {
    if (!service.check) return;
    let error = null;
    let found;
    try {
      found = await service.check();
    } catch (e) {
      error = String(e?.message || "Not answering").slice(0, 160);
    }
    const status = error !== null ? "down" : found?.off ? "off" : "up";
    if (found?.where) row.where = found.where;
    if (status !== row.status) Object.assign(row, { status, since: now() });
    row.error = error;
  }

  function check() {
    if (checkedAt !== null && now() - checkedAt < MIN_GAP_MS) return Promise.resolve();
    return (running ??= Promise.all(services.map((s, i) => checkOne(s, rows[i])))
      .then(() => { checkedAt = now(); })
      .finally(() => { running = null; }));
  }

  function schedule(delay) {
    nextCheckAt = now() + delay;
    timer = setTimeout(() => {
      schedule(HEALTH_INTERVAL_MS);
      void check();
    }, delay);
    timer.unref?.();
  }

  return {
    check,
    start: () => { if (!timer) schedule(FIRST_CHECK_MS); },
    stop: () => { clearTimeout(timer); timer = null; },
    status: () => ({ checkedAt, nextCheckAt, intervalMs: HEALTH_INTERVAL_MS, services: rows.map((r) => ({ ...r })) }),
  };
}
