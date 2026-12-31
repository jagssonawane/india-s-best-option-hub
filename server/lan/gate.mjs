/**
 * The entrance for other devices on the home network: a password, then the page and the proxy on one address.
 * Docker makes every client look like the host's own browser, so the proxy cannot tell them apart; this gate does.
 */
import http from "node:http";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "optionhub_lan";
const DAYS = 30;
const MAX_WRONG = 10;
const PROXY_PATH = /^\/(api\/|health$|health\?|ws$|ws\?)/;
const HOP = ["connection", "keep-alive", "transfer-encoding", "content-length", "access-control-allow-origin"];

const same = (a, b) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const loginPage = (note = "") => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Option Hub</title>
<style>:root{color-scheme:light dark}body{font:16px system-ui;display:grid;place-items:center;min-height:90vh;margin:0}form{display:grid;gap:12px;width:min(320px,86vw)}h1{font-size:22px;margin:0}input,button{font:inherit;padding:12px;border-radius:10px;border:1px solid GrayText}p{margin:0}</style>
<form method="post" action="/lan-login"><h1>Option Hub</h1><label for="p">Password</label><input id="p" name="password" type="password" autocomplete="current-password" required autofocus><button>Open</button><p role="alert">${note}</p></form></html>`;

export function createGate({ password, page, proxy }) {
  if (!password || password.length < 12) throw new Error("LAN_PASSWORD needs at least 12 characters");
  const sign = (until) => `${until}.${createHmac("sha256", password).update(`optionhub-lan:${until}`).digest("hex")}`;
  let wrong = 0;
  let since = 0;

  const signedIn = (req) => {
    const value = (req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const until = Number(value?.split(".")[0]);
    return until > Date.now() && same(value, sign(until));
  };
  const sameSite = (req) => req.headers.origin === `http://${req.headers.host}`;
  const html = (res, status, body, headers = {}) =>
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", ...headers }).end(body);

  /** Always with the site's own Origin: without one the proxy would take the request for a program on this computer. */
  const target = (req) => {
    const { cookie: _cookie, "accept-encoding": _encoding, ...headers } = req.headers;
    const base = new URL(PROXY_PATH.test(req.url) ? proxy : page);
    return { host: base.hostname, port: base.port, method: req.method, path: req.url, headers: { ...headers, host: base.host, origin: "http://localhost:4001" } };
  };

  function login(req, res) {
    if (!sameSite(req)) return html(res, 403, loginPage("Open this page directly and try again."));
    if (Date.now() - since > 60_000) { wrong = 0; since = Date.now(); }
    if (wrong >= MAX_WRONG) return html(res, 429, loginPage("Too many wrong passwords. Wait a minute."));
    let body = "";
    req.on("data", (d) => { body += d; if (body.length > 1024) req.destroy(); });
    req.on("end", () => {
      if (wrong >= MAX_WRONG || !same(new URLSearchParams(body).get("password") || "", password)) {
        wrong++;
        return html(res, 401, loginPage("Wrong password."));
      }
      const value = sign(Date.now() + DAYS * 864e5);
      res.writeHead(303, { Location: "/", "Set-Cookie": `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${DAYS * 86400}` }).end();
    });
  }

  const server = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/lan-login") return login(req, res);
    if (!signedIn(req)) {
      if (PROXY_PATH.test(req.url)) return res.writeHead(401, { "Content-Type": "application/json" }).end('{"error":"Password needed"}');
      return html(res, 401, loginPage());
    }
    if (req.headers.origin && !sameSite(req)) return res.writeHead(403).end();
    const up = http.request(target(req), (r) => {
      const headers = Object.fromEntries(Object.entries(r.headers).filter(([k]) => !HOP.includes(k)));
      if (!/^text\/html/.test(r.headers["content-type"] || "")) {
        res.writeHead(r.statusCode, headers);
        r.on("error", () => res.destroy());
        return r.pipe(res);
      }
      const parts = [];
      r.on("data", (d) => parts.push(d));
      r.on("error", () => res.destroy());
      // Tells the page to ask this address for data instead of "localhost", which on a phone is the phone.
      r.on("end", () => res.writeHead(r.statusCode, headers).end(Buffer.concat(parts).toString().replace("<head>", '<head><meta name="proxy-base" content="same-origin">')));
    });
    up.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
    res.on("close", () => up.destroy());
    req.pipe(up);
  });

  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    if (!signedIn(req) || !sameSite(req) || !PROXY_PATH.test(req.url)) return socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
    const up = http.request(target(req));
    up.on("error", () => socket.destroy());
    up.on("response", () => socket.destroy());
    up.on("upgrade", (r, far, farHead) => {
      far.on("error", () => socket.destroy());
      far.on("close", () => socket.destroy());
      socket.on("close", () => far.destroy());
      const lines = r.rawHeaders.reduce((out, v, i) => out + (i % 2 ? `${v}\r\n` : `${v}: `), "");
      socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines}\r\n`);
      if (farHead.length) socket.write(farHead);
      if (head.length) far.write(head);
      far.pipe(socket).pipe(far);
    });
    up.end();
  });
  return server;
}
