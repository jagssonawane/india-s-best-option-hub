import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** Where answers, alerts and trades are kept. Tests get a folder of their own: their invented prices must never reach the app's. */
export const CACHE_ROOT = process.env.VITEST ? join(tmpdir(), `option-hub-test-${process.pid}`) : resolve(import.meta.dirname, "../../.cache");
try { mkdirSync(CACHE_ROOT, { recursive: true }); } catch { /* read-only disk: nothing is kept */ }
