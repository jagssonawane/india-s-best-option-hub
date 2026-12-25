/**
 * Keeps company data in ClickHouse: once a day after 18:30 IST, and at the start when the last run is older.
 *   docker compose -f docker-compose.clickhouse.yml up -d company-sync
 *   node --env-file=.env server/company/main.mjs --once    one run, without Docker
 */
import { createCompanySources } from "./sources.mjs";
import { createCompanyStore } from "./store.mjs";
import { createCompanySync, isDue } from "./sync.mjs";

const { CLICKHOUSE_URL: url, CLICKHOUSE_USER: user, CLICKHOUSE_PASSWORD: password, TV_SCRAPER_URL: tvUrl } = process.env;
if (!url) {
  console.error("Set CLICKHOUSE_URL, CLICKHOUSE_USER and CLICKHOUSE_PASSWORD.");
  process.exit(1);
}
const log = (m) => console.log(`${new Date().toISOString()} [company] ${m}`);
const store = createCompanyStore({ url, user, password });
const sync = createCompanySync({ store, sources: createCompanySources({ tvUrl }), log });

if (process.argv.includes("--once")) process.exit((await sync.run()).problem ? 1 : 0);

const CHECK_MS = 5 * 60_000;
const RETRY_MS = 30 * 60_000; // after a failed run, or when Yahoo asked for a pause
let triedAt = 0;
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => process.exit(0));
for (;;) {
  try {
    await store.prepare();
    const last = await store.lastRun();
    if (Date.now() - triedAt >= RETRY_MS && (last?.waiting > 0 || isDue(last, Date.now()))) {
      await sync.run();
      triedAt = Date.now();
    }
  } catch (e) {
    log(e.message);
  }
  await new Promise((r) => setTimeout(r, CHECK_MS));
}
