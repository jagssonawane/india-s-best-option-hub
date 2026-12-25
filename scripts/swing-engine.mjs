/**
 * Starts the swing engine (services/market-lab) for the "Swing trading" pages.
 *   node scripts/swing-engine.mjs           start it, unless one already answers
 *   node scripts/swing-engine.mjs --setup   create its Python environment, download prices, run the backtest
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../services/market-lab/", import.meta.url));
const win = process.platform === "win32";
const PY = `${DIR}.venv/${win ? "Scripts/python.exe" : "bin/python"}`;

function run(cmd, args) {
  const r = spawnSync(cmd, args, { cwd: DIR, stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`Swing engine setup stopped: ${r.error?.message ?? `"${cmd} ${args.join(" ")}" failed`}`);
    process.exit(1);
  }
}

if (process.argv.includes("--setup")) {
  if (!existsSync(PY)) run(win ? "python" : "python3", ["-m", "venv", ".venv"]);
  run(PY, ["-m", "pip", "install", "-q", "-r", "requirements.txt"]);
  run(PY, ["-m", "lab.setup"]);
  process.exit(0);
}

const port = process.env.SWING_PORT || "8810";
const running = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false);
if (running) {
  console.log(`Swing engine already running on port ${port}; using it.`);
} else if (!existsSync(PY)) {
  console.log("Swing engine not set up, so the Swing trading pages have no data. Run once: npm run swing:setup");
} else {
  const child = spawn(PY, ["-u", "app.py"], { cwd: DIR, stdio: "inherit", env: { ...process.env, PORT: port } });
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => child.kill(sig));
  child.on("exit", (code) => process.exit(code ?? 0));
}
