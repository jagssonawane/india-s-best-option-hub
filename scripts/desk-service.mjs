/**
 * Starts the desk service (services/desk): stock screen, AI scan and forex.
 *   node scripts/desk-service.mjs           start it, unless one already answers
 *   node scripts/desk-service.mjs --setup   create its Python environment
 *   node scripts/desk-service.mjs --bridge  install the daemon that connects MetaTrader to the desk service in Docker (Mac)
 *   node scripts/desk-service.mjs --bridge-stop  remove it
 *   node scripts/desk-service.mjs --mt5     also fetch the Windows Python that reads MetaTrader 5 through its own Wine (Mac)
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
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

// The MetaTrader daemon: a macOS LaunchAgent, so it starts at login and again if it ever stops.
if (process.argv.includes("--bridge") || process.argv.includes("--bridge-stop")) {
  const label = "in.optionhub.mt5-bridge";
  const plist = `${homedir()}/Library/LaunchAgents/${label}.plist`;
  const log = `${homedir()}/Library/Logs/optionhub-mt5-bridge.log`;
  const domain = `gui/${process.getuid?.()}`;
  const launchctl = (...args) => spawnSync("launchctl", args, { stdio: "ignore" }).status === 0;
  if (process.platform !== "darwin") {
    console.error("The MetaTrader daemon needs a Mac: it uses MetaTrader's own Wine.");
    process.exit(1);
  }
  const start = process.argv.includes("--bridge");
  if (start && !existsSync(PY)) {
    console.error("Run once: npm run desk:mt5");
    process.exit(1);
  }
  launchctl("bootout", `${domain}/${label}`);
  for (let i = 0; i < 40 && launchctl("print", `${domain}/${label}`); i++) await sleep(250); // it leaves a moment later
  if (!start) {
    rmSync(plist, { force: true });
    console.log("MetaTrader daemon stopped and removed.");
    process.exit(0);
  }
  const x = (s) => `<string>${s.replaceAll("&", "&amp;").replaceAll("<", "&lt;")}</string>`;
  mkdirSync(dirname(plist), { recursive: true });
  writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key>${x(label)}
<key>ProgramArguments</key><array>${x(PY)}${x("-u")}${x(`${DIR}mt5_bridge.py`)}</array>
<key>WorkingDirectory</key>${x(DIR)}
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>StandardOutPath</key>${x(log)}
<key>StandardErrorPath</key>${x(log)}
</dict></plist>
`);
  let up = launchctl("bootstrap", domain, plist);
  for (let i = 0; up !== "yes" && i < 40; i++) {
    await sleep(500);
    // Any answer will do: 503 means "npm run dev" is using MetaTrader and the daemon waits.
    if (await fetch("http://127.0.0.1:8813/bridge", { signal: AbortSignal.timeout(2000) }).then(() => true, () => false)) up = "yes";
  }
  console.log(up === "yes" ? `MetaTrader daemon running; it starts again at every login. Log: ${log}` : `The MetaTrader daemon does not answer. If macOS asked for access to a folder, allow it and run this again. Log: ${log}`);
  process.exit(up === "yes" ? 0 : 1);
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
