/**
 * HTTP in front of Zerodha's official `kite` program (https://github.com/zerodha/kite-cli), read-only.
 * Runs in the container `optionhub-kite` (docker-compose.kite.yml); only the proxy talks to it.
 *
 *   GET /health               { ok, version, session: { state, reason, checkedAt } }
 *   GET /kite/<path>?<query>  one Kite API read (PATHS below) in Kite's own envelope
 *   GET /stream?tokens=1,2    live ticks, one JSON object per line, until the caller hangs up
 *
 * There is no route for an order or any other change: only `kite request get` and `kite stream ticks` run.
 * Signing in needs a person at a terminal (`kite auth login`), so this service never does it; it reads the
 * session that login saved. Kite ends every session at about 06:00 IST.
 *
 * It asks Kite like one person at a screen, far below Kite's limits, whatever the app does: one request at a
 * time with an uneven pause, one answer shared by all who ask the same, a limit per day, and a rest when Kite
 * complains. A caller that gets 429 goes on to its next source. Candles of every stock are not read here at
 * all: that is the background job's work, from other sources.
 */
import { execFile, spawn } from "node:child_process";
import { stat } from "node:fs/promises";
import http from "node:http";
import { createInterface } from "node:readline";

/** The reads the app makes, and for how long one answer serves everybody. */
const PATHS = [
  [/^\/quote(\/(ltp|ohlc))?$/, () => 8000 + Math.random() * 7000],
  [/^\/instruments\/historical\/\d{1,12}\/(minute|(3|5|10|15|30|60)minute|day)$/, () => 60_000],
  [/^\/(user\/(profile|margins)|portfolio\/(holdings|positions)|orders|trades)$/, () => 60_000],
];
const QUERY = { i: /^[A-Z]{2,4}:[A-Z0-9&_. -]{1,40}$/, from: /^[\d: -]{10,19}$/, to: /^[\d: -]{10,19}$/, oi: /^[01]$/, continuous: /^[01]$/ };
const MAX_INSTRUMENTS = 500;
const MAX_WAITING = 6; // about 15 s; whoever asks after that is better served elsewhere
/** Kite allows a quote request every second; this is one every 2.5 s on average, and never evenly. */
const humanGap = () => 1500 + Math.random() * 2000;
const DAY_LIMIT = 5000; // shortcut: counted in memory, so a restart starts again at 0
const CLOSED_TTL_MS = 30 * 60_000; // prices do not move outside the session
const REST_MS = { refused: 5 * 60_000, failed: 30_000 }; // doubled after each further one
const LONGEST_REST_MS = 60 * 60_000;
const MAX_STREAMS = 2; // Kite allows 3 connections; one stays free for the `kite` screen
const RUN_TIMEOUT_MS = 15_000;
const SESSION_CHECK_MS = 30 * 60_000;
const HOSTS = /^(localhost|127\.0\.0\.1|host\.docker\.internal|kite-cli)(:\d+)?$/i;

const istDate = (ms) => new Date(ms + 330 * 60_000);
/** Weekdays 09:00 to 15:45 IST. shortcut: a holiday counts as a session; the app's pages do not poll then. */
function inSession(ms) {
  const d = istDate(ms);
  const minute = d.getUTCHours() * 60 + d.getUTCMinutes();
  return d.getUTCDay() % 6 !== 0 && minute >= 540 && minute < 945;
}

const failure = (status, type, message) => ({ status, body: { status: "error", error_type: type, message } });
const signedOut = (message) => failure(403, "TokenException", message);

/** What `kite` printed for an error, as the HTTP answer Kite itself would have given. */
export function errorAnswer(stdout, fallback = "The kite program failed") {
  let error = {};
  try { error = JSON.parse(stdout).error ?? {}; } catch { /* not JSON: a crash or a refused argument */ }
  const message = String(error.message ?? fallback).slice(0, 300);
  if (error.type === "MissingSession" || error.type === "TokenException" || /session expired|not logged in|kite auth login/i.test(message)) return signedOut("Not signed in, or the session has ended");
  const status = Number(/HTTP (\d{3})/.exec(message)?.[1]);
  return failure(status >= 400 ? status : 502, error.type ?? "Error", message);
}

/** `kite` arguments for a request path and query, or null when it is not one of the allowed reads. */
export function readArgs(path, params) {
  const kind = PATHS.find(([re]) => re.test(path));
  const query = [...params];
  if (!kind || query.some(([k, v]) => !Object.hasOwn(QUERY, k) || !QUERY[k].test(v)) || params.getAll("i").length > MAX_INSTRUMENTS) return null;
  return { live: path.startsWith("/quote"), ttl: kind[1](), args: ["--json", "request", "get", path, ...query.flatMap(([k, v]) => ["-q", `${k}=${v}`])] };
}

export function createKiteService({ bin = "kite", config = process.env.KITE_CONFIG, now = Date.now, gap = humanGap, dayLimit = DAY_LIMIT } = {}) {
  const answers = new Map(); // session file + address → { at, ttl, live, answer: Promise }
  let nextAt = 0;
  let waiting = 0;
  let used = { day: "", count: 0 };
  let rest = { until: 0, times: 0, reason: null };
  let streams = 0;
  let version = null;
  let session = { state: "unknown", reason: null, checkedAt: null };
  let refusedFile = null; // the session file Kite refused: not asked again until a new login changes it

  const run = (args) => new Promise((done) => {
    execFile(bin, args, { timeout: RUN_TIMEOUT_MS, maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => done({ error, stdout }));
  });
  /** Changes with every login; null without a session file. */
  const sessionFile = async () => (config ? stat(config).then((s) => `${s.mtimeMs}:${s.size}`, () => null) : "none");

  function usage() {
    const day = istDate(now()).toISOString().slice(0, 10);
    if (used.day !== day) used = { day, count: 0 };
    return { today: used.count, limit: dayLimit, restingUntil: rest.until > now() ? rest.until : null };
  }

  /** Why Kite must not be asked now, or null. */
  function hold() {
    const u = usage();
    if (u.restingUntil) return `Kite is left alone for a while: ${rest.reason}`;
    return u.today >= dayLimit ? "Today's limit of requests to Kite is reached" : null;
  }

  /** Waits for this request's turn; the reason when it gets none. */
  async function turn() {
    if (waiting >= MAX_WAITING) return "Too many requests are waiting for Kite";
    const at = Math.max(now(), nextAt);
    nextAt = at + gap();
    waiting++;
    if (at > now()) await new Promise((r) => setTimeout(r, at - now()));
    waiting--;
    const reason = hold();
    if (!reason) used.count++;
    return reason;
  }

  /** Kite's complaints (too many requests, access refused) and outages make the service wait, longer each time. */
  function watch({ status, body }) {
    const refused = status === 429 || (status === 403 && body.error_type !== "TokenException");
    if (!refused && status < 500) {
      if (status === 200) rest = { until: 0, times: 0, reason: null };
      return;
    }
    const pause = Math.min((refused ? REST_MS.refused : REST_MS.failed) * 2 ** rest.times, LONGEST_REST_MS);
    rest = { until: now() + pause, times: rest.times + 1, reason: body.message };
  }

  function note(file, answer) {
    const out = answer.status === 403 && answer.body.error_type === "TokenException";
    if (out) refusedFile = file;
    else refusedFile = null;
    if (out || answer.status === 200) session = { state: out ? "signed-out" : "ready", reason: out ? answer.body.message : null, checkedAt: now() };
    else session = { ...session, reason: answer.body.message, checkedAt: now() };
  }

  async function read(path, params) {
    const request = readArgs(path, params);
    if (!request) return failure(400, "InputException", "Not one of the reads this service offers");
    const file = await sessionFile();
    if (file === null || file === refusedFile) {
      const answer = signedOut(file === null ? "Nobody has signed in yet" : "Not signed in, or the session has ended");
      note(file, answer);
      return answer;
    }
    const key = `${file} ${path}?${params}`;
    const hit = answers.get(key);
    if (hit && now() - hit.at < (hit.live && !inSession(now()) ? CLOSED_TTL_MS : hit.ttl)) return hit.answer;
    for (const [k, a] of answers) if (now() - a.at > CLOSED_TTL_MS) answers.delete(k);
    const entry = { at: now(), ttl: request.ttl, live: request.live, answer: ask(request, file) };
    answers.set(key, entry);
    const answer = await entry.answer;
    if (answer.status !== 200) answers.delete(key);
    else entry.at = now();
    return answer;
  }

  async function ask(request, file) {
    const reason = hold() ?? (await turn());
    if (reason) return failure(429, "NetworkException", reason);
    const { error, stdout } = await run(request.args);
    let answer;
    if (error) answer = error.killed ? failure(504, "NetworkException", "Kite did not answer in time") : errorAnswer(stdout, error.code === "ENOENT" ? "The kite program is missing" : undefined);
    else {
      try { answer = { status: 200, body: JSON.parse(stdout).response }; } catch { answer = failure(502, "DataException", "Kite's answer could not be read"); }
    }
    watch(answer);
    note(file, answer);
    return answer;
  }

  async function health() {
    version ??= (await run(["--version"])).stdout.trim().split(" ").pop() || null;
    const file = await sessionFile();
    const stale = session.checkedAt === null || now() - session.checkedAt > SESSION_CHECK_MS || (session.state === "signed-out" && file !== refusedFile);
    if (stale) await read("/user/profile", new URLSearchParams());
    return { ok: true, version, session, usage: usage() };
  }

  function stream(tokens, res, file) {
    streams++;
    res.writeHead(200, { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" });
    res.flushHeaders();
    const child = spawn(bin, ["--json", "stream", "ticks", "--mode", "full", "--limit", "0", "--timeout-seconds", "0", "--tokens", tokens.join()], { stdio: ["ignore", "pipe", "ignore"] });
    let printed = "";
    createInterface({ input: child.stdout }).on("line", (line) => {
      if (line.startsWith('{"')) res.write(`${line}\n`); // a tick; an error is printed over several lines
      else printed = `${printed}${line}\n`.slice(-2000);
    });
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      streams--;
      const answer = errorAnswer(printed, "The live feed stopped");
      if (answer.status === 403 || answer.status === 429) { // not for a plain hang-up
        watch(answer);
        note(file, answer);
      }
      res.end(`${JSON.stringify({ error: answer.body.message })}\n`);
    };
    child.on("error", end);
    child.on("close", end);
    res.on("close", () => child.kill());
  }

  return http.createServer({ maxHeaderSize: 64 * 1024 }, async (req, res) => { // 500 instruments make a long address
    const send = ({ status, body }) => res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(body));
    try {
      // The proxy sends no Origin. A web page that finds this port must not read the account.
      if (req.headers.origin || !HOSTS.test(req.headers.host ?? "")) return send(failure(403, "PermissionException", "Only the Option Hub proxy may ask"));
      if (req.method !== "GET") return send(failure(405, "InputException", "Read only"));
      const url = new URL(req.url, "http://localhost");
      if (url.pathname === "/health") return send({ status: 200, body: await health() });
      if (url.pathname.startsWith("/kite/")) return send(await read(url.pathname.slice(5), url.searchParams));
      if (url.pathname === "/stream") {
        const tokens = (url.searchParams.get("tokens") ?? "").split(",");
        if (tokens.length > 1000 || !tokens.every((t) => /^\d{1,10}$/.test(t))) return send(failure(400, "InputException", "tokens must be instrument numbers"));
        if (streams >= MAX_STREAMS) return send(failure(429, "NetworkException", "Too many live feeds are open"));
        const file = await sessionFile();
        if (file === null || file === refusedFile) return send(signedOut("Not signed in, or the session has ended"));
        if (hold()) return send(failure(429, "NetworkException", hold()));
        return stream(tokens, res, file);
      }
      return send(failure(404, "InputException", "Unknown address"));
    } catch (e) {
      console.error(`[kite] ${String(e?.message ?? e).slice(0, 200)}`);
      if (!res.headersSent) send(failure(500, "GeneralException", "The Kite service hit an error"));
    }
  });
}
