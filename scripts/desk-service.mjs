/**
 * Starts the desk service (services/desk): stock screen, AI scan and forex.
 *   node scripts/desk-service.mjs           start it, unless one already answers
 *   node scripts/desk-service.mjs --setup   create its Python environment
 *   node scripts/desk-service.mjs --mt5     also fetch the Windows Python that reads MetaTrader 5 through its own Wine (Mac)
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const DIR = fileURLToPath(new URL("../services/desk/", import.meta.url));
const win = process.platform === "win32";
const PY = `${DIR}.venv/${win ? "Scripts/python.exe" : "bin/python"}`;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: DIR, stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`Desk service setup stopped: ${r.error?.message ?? `"${cmd} ${args.join(" ")}" failed`}`);
    process.exit(1);
  }
}

if (process.argv.includes("--setup") || process.argv.includes("--mt5")) {
  if (!existsSync(PY)) run(win ? "python" : "python3", ["-m", "venv", ".venv"]);
  run(PY, ["-m", "pip", "install", "-q", "-r", "requirements.txt"]);
  if (process.argv.includes("--mt5")) {
    run("mkdir", ["-p", ".mt5/dl", ".mt5/python/site"]);
    run("curl", ["-fsSL", "-o", ".mt5/dl/python.zip", "https://www.python.org/ftp/python/3.11.9/python-3.11.9-embed-amd64.zip"]);
    run("unzip", ["-qo", ".mt5/dl/python.zip", "-d", ".mt5/python"]);
    run(PY, ["-m", "pip", "install", "-q", "--upgrade", "--no-deps", "--only-binary=:all:", "--platform", "win_amd64", "--python-version", "3.11", "--implementation", "cp", "--target", ".mt5/python/site", "MetaTrader5==5.0.6231", "numpy==1.26.4"]);
    writeFileSync(`${DIR}.mt5/python/python311._pth`, "python311.zip\n.\nsite\n");
  }
  process.exit(0);
}

const port = process.env.DESK_PORT || "8811";
const running = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
if (running) {
  console.log(`Desk service already running on port ${port}; using it.`);
} else if (!existsSync(PY)) {
  console.log("Desk service not set up, so the strategy screener, AI scan and Forex pages have no data. Run once: npm run desk:setup");
} else {
  // Only the database settings: the broker keys in .env are none of its business.
  const file = fileURLToPath(new URL("../.env", import.meta.url));
  const dotenv = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const db = Object.fromEntries(Object.entries(dotenv).filter(([k]) => k.startsWith("CLICKHOUSE_")));
  const child = spawn(PY, ["-u", "app.py"], { cwd: DIR, stdio: "inherit", env: { ...db, ...process.env, PORT: port } });
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
  child.on("exit", (code) => process.exit(code ?? 0));
}
