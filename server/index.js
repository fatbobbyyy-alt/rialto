"use strict";
const http = require("http"), fs = require("fs"), path = require("path"), zlib = require("zlib");
const { WebSocketServer } = require("ws");
const cfg = require("./config"), A = require("./auth"), mk = require("./market"), eng = require("./engine");
const sig = require("./signals"), an = require("./analysis"), push = require("./push");
const PUB = path.join(__dirname, "..", "public");

if (cfg.PROD && cfg.SECRET.startsWith("dev-secret")) console.warn("[!] SESSION_SECRET не задан — подпись сессий небезопасна. Задайте его в переменных окружения.");

/* ---------- статика ---------- */
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
const gz = new Map();
function serveStatic(req, res, url) {
  let p = url === "/" ? "/index.html" : url;
  const f = path.normalize(path.join(PUB, p));
  if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("Not found"); }
  const ext = path.extname(f), st = fs.statSync(f), type = MIME[ext] || "application/octet-stream";
  const h = { "content-type": type, "cache-control": ext === ".png" ? "public, max-age=86400" : "no-cache" };
  if (p === "/sw.js") h["service-worker-allowed"] = "/";
  let body = fs.readFileSync(f);
  if (/(html|javascript|css|json|svg)/.test(type) && /gzip/.test(req.headers["accept-encoding"] || "")) {
    const c = gz.get(f); if (c && c.m === st.mtimeMs) body = c.b; else { body = zlib.gzipSync(body); gz.set(f, { m: st.mtimeMs, b: body }); }
    h["content-encoding"] = "gzip";
  }
  res.writeHead(200, h); res.end(req.method === "HEAD" ? undefined : body);
}

/* ---------- API ---------- */
const routes = {};
const route = (m, p, fn, auth = true) => { routes[m + " " + p] = { fn, auth }; };
const bad = (msg, code = 400) => { const e = new Error(msg); e.status = code; return e; };
const needMarket = () => { if (!mk.isReady()) throw bad("Сервер подключается к бирже, подождите несколько секунд", 503); };
const state = (a) => ({ state: eng.pub(a) });

route("POST", "/api/login", async (c) => {
  if (!A.throttle(c.ip)) throw bad("Слишком много попыток, подождите минуту", 429);
  const a = eng.login(String(c.body.login || "").trim().toLowerCase(), c.body.password || "");
  if (!a) throw bad("Неверный логин или пароль", 401);
  c.setCookie = A.cookieSet(A.sign({ id: a.id, exp: Date.now() + 30 * 864e5 }));
  return { ok: true, name: a.name };
}, false);
route("POST", "/api/logout", async (c) => { c.setCookie = A.cookieClear(); return { ok: true }; }, false);
route("GET", "/api/me", async (c) => ({ name: c.a.name, admin: c.a.admin, ready: mk.isReady(), prov: mk.provider(), push: push.enabled(), chosen: !!c.a.chosen }));
route("GET", "/api/state", async (c) => eng.pub(c.a));
route("GET", "/api/symbols", async () => { needMarket(); return { list: mk.list(200), prov: mk.provider() }; });
route("GET", "/api/sparks", async () => mk.sparks());
route("GET", "/api/klines", async (c) => {
  needMarket(); const s = String(c.q.get("s") || "").toUpperCase(), tf = c.q.get("tf") || "1h", lim = Math.min(1000, Math.max(50, +c.q.get("limit") || 500));
  const a = await mk.klines(s, tf, lim, 10000);
  return { k: a.map((x) => [x.t, x.o, x.h, x.l, x.c, x.v, x.d == null ? null : x.d]) };
});
route("GET", "/api/depth", async (c) => {
  needMarket(); const s = String(c.q.get("s") || "").toUpperCase(); if (!mk.has(s)) throw bad("Неизвестная пара");
  const d = await mk.depth(s, 50); return { b: d.bids.slice(0, 9), a: d.asks.slice(0, 9) };
});
route("GET", "/api/trades", async (c) => { needMarket(); const s = String(c.q.get("s") || "").toUpperCase(); if (!mk.has(s)) throw bad("Неизвестная пара"); return { t: (await mk.trades(s)).slice(0, 16) }; });
route("GET", "/api/info", async (c) => { needMarket(); const s = String(c.q.get("s") || "").toUpperCase(); if (!mk.has(s)) throw bad("Неизвестная пара"); return mk.info(s); });
route("GET", "/api/signals", async (c) => sig.listFor(c.a, eng.sizeFor, eng.openedSet(c.a)));
route("POST", "/api/signals/open", async (c) => { needMarket(); await eng.openFromSignal(c.a, sig.get(+c.body.id), false); return { ...state(c.a), msg: "Позиция по сигналу открыта" }; });
route("POST", "/api/order", async (c) => {
  needMarket(); const b = c.body;
  if (b.type === "l") { eng.placeLimit(c.a, b); return { ...state(c.a), msg: "Лимитный ордер выставлен" }; }
  const p = await eng.openPos(c.a, b, ""); return { ...state(c.a), msg: `${p.d === "L" ? "Long" : "Short"} ${p.s} открыт по ${p.e.toPrecision(6)}` };
});
route("POST", "/api/close", async (c) => { needMarket(); await eng.closePos(c.a, c.body.id, c.body.f); return { ...state(c.a), msg: "Позиция закрыта" }; });
route("POST", "/api/modify", async (c) => { eng.modify(c.a, c.body.id, c.body.sl, c.body.tp); return state(c.a); });
route("POST", "/api/cancel", async (c) => { eng.cancel(c.a, c.body.id); return { ...state(c.a), msg: "Ордер отменён" }; });
route("POST", "/api/reset", async (c) => { eng.reset(c.a, c.body.balance); return { ...state(c.a), msg: "Счёт сброшен" }; });
route("POST", "/api/settings", async (c) => { eng.setSettings(c.a, c.body || {}); return state(c.a); });
route("POST", "/api/password", async (c) => { eng.changePw(c.a, c.body.old, c.body.new); return { ok: true, msg: "Пароль изменён" }; });
route("GET", "/api/equity", async (c) => ({ h: eng.eqHist(c.a.id) }));
route("GET", "/api/leaderboard", async () => ({ list: eng.leaderboard() }));
route("GET", "/api/analysis", async () => { needMarket(); const [b, sea] = await Promise.all([an.bundle(), an.seasonality().catch(() => null)]); return { ...b, sea }; });
route("GET", "/api/rs", async () => { needMarket(); return { rows: an.rs() }; });
route("GET", "/api/news", async () => { const [n, cal] = await Promise.all([an.news().catch(() => []), an.calendar().catch(() => [])]); return { news: n, cal }; });
route("GET", "/api/push/key", async (c) => ({ key: push.publicKey, on: push.enabled(), devices: c.a.push.length }));
route("POST", "/api/push/test", async (c) => push.send(c.a, { title: "Rialto", body: "Тестовое уведомление: всё работает", tag: "test", url: "/" }, () => {}));
route("POST", "/api/push/sub", async (c) => { eng.addPush(c.a, c.body.sub); return { ok: true }; });
route("POST", "/api/push/unsub", async (c) => { eng.delPush(c.a, c.body.endpoint); return { ok: true }; });

const readBody = (req) => new Promise((ok, no) => { let d = ""; req.on("data", (x) => { d += x; if (d.length > 2e5) { no(bad("Слишком большой запрос", 413)); req.destroy(); } }); req.on("end", () => { try { ok(d ? JSON.parse(d) : {}); } catch { no(bad("Некорректный JSON")); } }); req.on("error", no); });
const userOf = (req) => { const p = A.verify(A.cookies(req.headers.cookie).rialto); return p ? eng.get(p.id) : null; };
const json = (res, code, o, extra) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...(extra || {}) }); res.end(JSON.stringify(o)); };

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x"), url = u.pathname;
  if (url === "/health") { res.writeHead(200, { "content-type": "text/plain" }); return res.end(req.method === "HEAD" ? undefined : "ok"); }
  if (!url.startsWith("/api/")) return serveStatic(req, res, url);
  const r = routes[req.method + " " + url];
  if (!r) return json(res, 404, { error: "Не найдено" });
  const ctx = { req, q: u.searchParams, ip: (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim(), body: {} };
  try {
    if (req.method === "POST") {
      const o = req.headers.origin; if (o) { try { if (new URL(o).host !== req.headers.host) throw 0; } catch { throw bad("Запрещено", 403); } }
      ctx.body = await readBody(req);
    }
    if (r.auth) { ctx.a = userOf(req); if (!ctx.a) throw bad("Нужен вход", 401); }
    const out = await r.fn(ctx);
    json(res, 200, out, ctx.setCookie ? { "set-cookie": ctx.setCookie } : null);
  } catch (e) {
    if (!e.status) console.error("[api]", url, e.message);
    json(res, e.status || 400, { error: e.message || "Ошибка" });
  }
});

/* ---------- WebSocket ---------- */
const wss = new WebSocketServer({ noServer: true }), clients = new Set();
server.on("upgrade", (req, sock, head) => {
  if (req.url.split("?")[0] !== "/ws") return sock.destroy();
  const a = userOf(req); if (!a) { sock.write("HTTP/1.1 401 Unauthorized\r\n\r\n"); return sock.destroy(); }
  wss.handleUpgrade(req, sock, head, (ws) => {
    const c = { ws, id: a.id, subs: new Set(), last: {} }; clients.add(c);
    ws.on("message", (m) => { try { const d = JSON.parse(m); if (d.t === "sub" && Array.isArray(d.s)) { c.subs = new Set(d.s.slice(0, 200).map(String)); c.last = {}; } } catch { /* ignore */ } });
    ws.on("close", () => clients.delete(c)); ws.on("error", () => {}); ws.isAlive = true; ws.on("pong", () => { ws.isAlive = true; });
  });
});
const sendTo = (id, o) => { const s = JSON.stringify(o); for (const c of clients) if (c.id === id && c.ws.readyState === 1) c.ws.send(s); };
eng.setNotifier((id, m) => sendTo(id, { t: "toast", m }));
setInterval(() => { for (const c of clients) { if (!c.ws.isAlive) { c.ws.terminate(); clients.delete(c); continue; } c.ws.isAlive = false; try { c.ws.ping(); } catch { /* ignore */ } } }, 25000);

let lastVer = -1, feedOk = true;
setInterval(() => {
  if (!mk.isReady()) return;
  const ok = mk.fresh();
  if (ok !== feedOk) { feedOk = ok; console.log("[feed]", ok ? "цены снова свежие" : "цены устарели, торговый движок приостановлен"); const s = JSON.stringify({ t: "feed", ok }); for (const c of clients) if (c.ws.readyState === 1) c.ws.send(s); }
  if (!ok) return;
  try { eng.tick(); sig.tick(); } catch (e) { console.error("[loop]", e); }
  for (const id of eng.takeChanged()) { const a = eng.get(id); if (a) sendTo(id, { t: "acct", d: eng.pub(a) }); }
  if (sig.ver() !== lastVer) { lastVer = sig.ver(); const s = JSON.stringify({ t: "sigs" }); for (const c of clients) if (c.ws.readyState === 1) c.ws.send(s); }
  for (const c of clients) {
    if (c.ws.readyState !== 1) continue; const d = {}; let n = 0;
    for (const s of c.subs) {
      const e = mk.M[s]; if (!e || !e.p) continue; const k = e.p + "|" + e.mk; if (c.last[s] === k) continue; c.last[s] = k;
      d[s] = [e.p, e.mk, e.o ? +((e.p / e.o - 1) * 100).toFixed(2) : 0, e.fr, e.h, e.l, Math.round(e.qv), e.nf]; n++;
    }
    if (n) c.ws.send(JSON.stringify({ t: "px", d }));
  }
}, 1000);

/* ---------- запуск ---------- */
process.on("unhandledRejection", (e) => console.error("[unhandled]", e));
(async () => {
  await eng.init(); await sig.init();
  server.listen(cfg.PORT, () => console.log("[server] http://localhost:" + cfg.PORT));
  for (let i = 1; ; i++) {
    try { await mk.init(); break; } catch (e) { console.error("[market]", e.message, "— повтор через 30 с"); await new Promise((r) => setTimeout(r, 30000)); }
  }
  sig.onSignal(eng.onSignal);
  mk.sparkRefresh(80).catch(() => {}); setInterval(() => mk.sparkRefresh(80).catch(() => {}), 15 * 60 * 1000);
  sig.start().catch((e) => console.error("[signals]", e));
})();
