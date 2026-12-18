"use strict";
// Рыночные данные: Binance Futures (WebSocket + REST), автоматический запасной вариант Bybit, режим mock для проверки без интернета.
const cfg = require("./config");
const { getJSON, sleep } = require("./util");

const TFS = { "1m": 6e4, "5m": 3e5, "15m": 9e5, "1h": 36e5, "4h": 144e5, "1D": 864e5 };
const M = {};            // база -> { p, mk, o, h, l, qv, fr, nf }
const LIQ = [];          // недавние ликвидации
let ALL = new Set(), SYMS = [], PV = null, provName = "", ready = false, touched = 0, switching = false;
const log = (...a) => console.log("[market]", ...a);
const baseOf = (x) => (x && x.endsWith("USDT") && ALL.has(x.slice(0, -4)) ? x.slice(0, -4) : null);
const ent = (s) => M[s] || (M[s] = { p: 0, mk: 0, o: 0, h: 0, l: 0, qv: 0, fr: 0, nf: 0 });
const resort = () => { SYMS = Object.keys(M).filter((s) => ALL.has(s) && M[s].p > 0).sort((a, b) => M[b].qv - M[a].qv); };
const nextFunding = () => { const n = new Date(), h = Math.floor(n.getUTCHours() / 8) * 8 + 8; return Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), h); };

/* ---------- Binance ---------- */
const BN = {
  name: "binance", base: "https://fapi.binance.com", fails: 0, last: 0, sock: null, cAt: 0, dead: false, timers: [], restOn: 0,
  iv: { "1m": "1m", "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d" },
  async init() {
    const ex = await getJSON(this.base + "/fapi/v1/exchangeInfo");
    ALL = new Set(ex.symbols.filter((x) => x.contractType === "PERPETUAL" && x.quoteAsset === "USDT" && x.status === "TRADING").map((x) => x.baseAsset));
    await this.poll();
  },
  async poll() {
    const [t, p] = await Promise.all([getJSON(this.base + "/fapi/v1/ticker/24hr"), getJSON(this.base + "/fapi/v1/premiumIndex")]);
    for (const x of t) { const s = baseOf(x.symbol); if (!s) continue; const e = ent(s); e.p = +x.lastPrice; e.o = +x.openPrice; e.h = +x.highPrice; e.l = +x.lowPrice; e.qv = +x.quoteVolume; }
    for (const x of p) { const s = baseOf(x.symbol); if (!s) continue; const e = ent(s); e.mk = +x.markPrice; e.fr = +x.lastFundingRate; e.nf = +x.nextFundingTime; }
    touched = Date.now(); resort();
  },
  start() {
    this.dead = false; this.last = Date.now(); this.ws();
    // Сторожевой таймер. Сокет считается зависшим, только если он открыт и молчит 20 с, или не открылся за 25 с.
    // Сразу после перезапуска у нового сокета есть время подключиться (раньше он закрывался раньше, чем успевал).
    this.timers.push(setInterval(() => this.watch(), 5000), setInterval(() => this.poll().catch(() => {}), 60000));
  },
  stop() { this.dead = true; this.timers.forEach(clearInterval); this.timers = []; try { if (this.sock) this.sock.close(); } catch { /* ignore */ } this.sock = null; },
  watch() {
    if (this.dead) return;
    const n = Date.now(), s = this.sock;
    if (!s) this.ws();
    else if (s.readyState === 1 && n - this.last > 20000) { log("сокет открыт, но данных нет 20 с: переподключение"); this.reset(); }
    else if (s.readyState === 0 && n - this.cAt > 25000) { log("подключение не завершилось за 25 с: повтор"); this.reset(); }
    // пока сокет не восстановился, цены обновляются по REST (не чаще раза в 10 с)
    if (n - this.last > 15000 && n - this.restOn > 10000) { this.restOn = n; this.poll().catch((e) => log("REST:", e.message)); }
  },
  reset() {
    this.fails++; const s = this.sock; this.sock = null;
    try { if (s) s.close(); } catch { /* ignore */ }
    this.last = Date.now(); // новый сокет получает время на подключение
    if (this.fails >= 6) failover();
    else setTimeout(() => this.ws(), Math.min(15000, 1000 * this.fails));
  },
  ws() {
    if (this.sock || this.dead) return;
    let w;
    try { w = new WebSocket("wss://fstream.binance.com/stream?streams=!markPrice@arr@1s/!miniTicker@arr/!forceOrder@arr"); } catch (e) { this.fails++; setTimeout(() => this.ws(), 5000); return; }
    this.sock = w; this.cAt = Date.now();
    w.onopen = () => { this.fails = 0; this.last = Date.now(); log("Binance WebSocket подключён"); };
    w.onmessage = (ev) => { try { this.msg(JSON.parse(ev.data)); } catch { /* ignore */ } };
    w.onerror = () => {};
    w.onclose = () => { if (this.sock === w) { this.sock = null; if (!this.dead) { this.fails++; if (this.fails >= 6) failover(); else setTimeout(() => this.ws(), Math.min(15000, 1000 * this.fails)); } } };
  },
  msg(m) {
    const d = m.data;
    if (m.stream === "!miniTicker@arr" || m.stream === "!markPrice@arr@1s") { this.last = Date.now(); touched = this.last; }
    if (m.stream === "!markPrice@arr@1s") { for (const x of d) { const s = baseOf(x.s); if (!s) continue; const e = ent(s); e.mk = +x.p; e.fr = +x.r; e.nf = x.T; } }
    else if (m.stream === "!miniTicker@arr") { for (const x of d) { const s = baseOf(x.s); if (!s) continue; const e = ent(s); e.p = +x.c; e.o = +x.o; e.h = +x.h; e.l = +x.l; e.qv = +x.q; } }
    else if (m.stream === "!forceOrder@arr") {
      const o = d && d.o; if (!o) return; const s = baseOf(o.s); if (!s) return;
      const pr = +o.ap || +o.p; LIQ.push({ t: o.T || Date.now(), s, side: o.S === "SELL" ? "L" : "S", usd: pr * +o.q, p: pr });
      if (LIQ.length > 6000) LIQ.splice(0, 1000);
    }
  },
  async klines(s, tf, limit) {
    const r = await getJSON(`${this.base}/fapi/v1/klines?symbol=${s}USDT&interval=${this.iv[tf]}&limit=${Math.min(limit, 1500)}`);
    return r.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[7], d: 2 * +k[10] - +k[7] }));
  },
  async depth(s, l = 50) { const r = await getJSON(`${this.base}/fapi/v1/depth?symbol=${s}USDT&limit=${l}`); return { bids: r.bids.map((x) => [+x[0], +x[1]]), asks: r.asks.map((x) => [+x[0], +x[1]]) }; },
  async trades(s) { const r = await getJSON(`${this.base}/fapi/v1/trades?symbol=${s}USDT&limit=30`); return r.reverse().map((x) => ({ t: x.time, p: +x.price, q: +x.qty, s: x.isBuyerMaker ? -1 : 1 })); },
  async oi(s) { const r = await getJSON(`${this.base}/fapi/v1/openInterest?symbol=${s}USDT`); return +r.openInterest * (M[s] ? M[s].mk || M[s].p : 0); },
  async ls(s) { const r = await getJSON(`${this.base}/futures/data/globalLongShortAccountRatio?symbol=${s}USDT&period=1h&limit=1`); return r[0] ? { long: +r[0].longAccount, short: +r[0].shortAccount } : null; },
  async oiHist(s) { const r = await getJSON(`${this.base}/futures/data/openInterestHist?symbol=${s}USDT&period=1h&limit=168`); return r.map((x) => [x.timestamp, +x.sumOpenInterestValue]); },
};

/* ---------- Bybit ---------- */
const BY = {
  name: "bybit", base: "https://api.bybit.com", timers: [],
  iv: { "1m": "1", "5m": "5", "15m": "15", "1h": "60", "4h": "240", "1D": "D" },
  async init() { await this.poll(); },
  async poll() {
    const r = await getJSON(this.base + "/v5/market/tickers?category=linear");
    const L = r.result.list.filter((x) => /^[A-Z0-9]+USDT$/.test(x.symbol));
    ALL = new Set(L.map((x) => x.symbol.slice(0, -4)));
    for (const x of L) { const e = ent(x.symbol.slice(0, -4)); e.p = +x.lastPrice; e.mk = +x.markPrice; e.o = +x.prevPrice24h; e.h = +x.highPrice24h; e.l = +x.lowPrice24h; e.qv = +x.turnover24h; e.fr = +x.fundingRate; e.nf = +x.nextFundingTime; e.oiv = +x.openInterestValue; }
    touched = Date.now(); resort();
  },
  start() { this.timers.push(setInterval(() => this.poll().catch((e) => log("Bybit REST:", e.message)), 2000)); },
  async klines(s, tf, limit) {
    const r = await getJSON(`${this.base}/v5/market/kline?category=linear&symbol=${s}USDT&interval=${this.iv[tf]}&limit=${Math.min(limit, 1000)}`);
    return r.result.list.slice().reverse().map((k) => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[6] }));
  },
  async depth(s, l = 50) { const r = await getJSON(`${this.base}/v5/market/orderbook?category=linear&symbol=${s}USDT&limit=${Math.min(l, 200)}`); return { bids: r.result.b.map((x) => [+x[0], +x[1]]), asks: r.result.a.map((x) => [+x[0], +x[1]]) }; },
  async trades(s) { const r = await getJSON(`${this.base}/v5/market/recent-trade?category=linear&symbol=${s}USDT&limit=30`); return r.result.list.map((x) => ({ t: +x.time, p: +x.price, q: +x.size, s: x.side === "Buy" ? 1 : -1 })); },
  async oi(s) { return M[s] ? M[s].oiv || 0 : 0; },
  async ls(s) { const r = await getJSON(`${this.base}/v5/market/account-ratio?category=linear&symbol=${s}USDT&period=1h&limit=1`); const x = r.result.list[0]; return x ? { long: +x.buyRatio, short: +x.sellRatio } : null; },
  async oiHist(s) { const r = await getJSON(`${this.base}/v5/market/open-interest?category=linear&symbol=${s}USDT&intervalTime=1h&limit=168`); const p = M[s] ? M[s].p : 1; return r.result.list.slice().reverse().map((x) => [+x.timestamp, +x.openInterest * p]); },
};

// Автоматическое переключение с Binance на Bybit, если сокет Binance не удаётся поднять 6 попыток подряд
async function failover() {
  if (switching || PV !== BN || cfg.PROVIDER === "binance") { if (PV === BN && cfg.PROVIDER === "binance") { BN.fails = 0; setTimeout(() => BN.ws(), 15000); } return; }
  switching = true;
  try {
    log("Binance недоступен, переключение на Bybit"); BN.stop();
    await BY.init(); PV = BY; provName = "bybit"; BY.start(); log("источник данных: bybit | инструментов:", ALL.size);
  } catch (e) {
    log("Bybit тоже недоступен:", e.message, "| возвращаемся к Binance"); BN.fails = 0; try { await BN.init(); BN.start(); } catch { setTimeout(() => { BN.fails = 0; BN.start(); }, 30000); }
  } finally { switching = false; }
}

/* ---------- Mock (только для проверки без интернета) ---------- */
const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
const MOCK = {
  name: "mock",
  async init() {
    const base = { BTC: 67000, ETH: 3500, SOL: 170, BNB: 600, XRP: 0.62, DOGE: 0.16, ADA: 0.45, AVAX: 36, LINK: 17, TON: 6.9, DOT: 7, LTC: 85, BCH: 420, ARB: 1.1, SUI: 1.8, INJ: 24, NEAR: 6, ATOM: 9, APT: 9, OP: 2.4, UNI: 9, AAVE: 100, FIL: 5, ETC: 27, TRX: 0.12, SHIB: 0.000018, PEPE: 0.000012, WLD: 3, TIA: 7, SEI: 0.4 };
    ALL = new Set(Object.keys(base)); let i = 0;
    for (const [s, p] of Object.entries(base)) { const e = ent(s); e.p = e.mk = e.o = p; e.h = p * 1.02; e.l = p * 0.98; e.qv = 1e10 / (1 + i++ * 0.6); e.fr = (Math.random() - 0.4) * 0.0004; e.nf = nextFunding(); }
    resort();
  },
  start() {
    setInterval(() => {
      touched = Date.now();
      for (const s of ALL) { const e = M[s], r = (Math.random() - 0.5) * 0.0012; e.p *= 1 + r; e.mk = e.p; e.h = Math.max(e.h, e.p); e.l = Math.min(e.l, e.p); e.nf = nextFunding(); }
      if (Math.random() < 0.3) { const a = [...ALL], s = a[Math.floor(Math.random() * a.length)]; LIQ.push({ t: Date.now(), s, side: Math.random() < 0.55 ? "L" : "S", usd: Math.random() * 2e6, p: M[s].p }); }
    }, 1000);
  },
  async klines(s, tf, limit) {
    const r = mulberry(hash(s + tf)), ms = TFS[tf], n = Math.min(limit, 1000), vo = 0.004 * Math.sqrt(ms / 36e5), a = [], last = Math.floor(Date.now() / ms) * ms;
    let c = 100;
    for (let i = 0; i < n; i++) { const o = c; c = o * (1 + (r() - 0.49) * vo + Math.sin(i / 17) * vo * 0.25); a.push({ t: last - (n - 1 - i) * ms, o, c, h: Math.max(o, c) * (1 + r() * vo * 0.4), l: Math.min(o, c) * (1 - r() * vo * 0.4), v: (0.3 + Math.abs(c / o - 1) / vo * 0.5 + r() * 0.4) * 1e6 }); }
    const f = M[s].p / a[n - 1].c; for (const k of a) { k.o *= f; k.c *= f; k.h *= f; k.l *= f; }
    return a;
  },
  async depth(s) { const p = M[s].p, b = [], a = []; for (let i = 1; i <= 50; i++) { a.push([p * (1 + i * 0.0002), Math.random() * 5e4 / p + 1]); b.push([p * (1 - i * 0.0002), Math.random() * 5e4 / p + 1]); } return { bids: b, asks: a }; },
  async trades(s) { const p = M[s].p; return Array.from({ length: 24 }, (_, i) => ({ t: Date.now() - i * 900, p: p * (1 + (Math.random() - 0.5) * 0.0004), q: Math.random() * 3e3 / p, s: Math.random() > 0.5 ? 1 : -1 })); },
  async oi(s) { return M[s].qv * 0.4; },
  async ls() { const l = 0.45 + Math.random() * 0.15; return { long: l, short: 1 - l }; },
  async oiHist(s) { let v = M[s].qv * 0.4; const t = Math.floor(Date.now() / 36e5) * 36e5; return Array.from({ length: 168 }, (_, i) => [t - (167 - i) * 36e5, (v *= 1 + (Math.random() - 0.48) * 0.01)]); },
};

/* ---------- Кэш ---------- */
const KL = new Map(), INF = new Map(), DC = new Map(), TC = new Map(), IC = new Map(), SPK = {};
const prune = () => { const old = [...KL.entries()].filter(([, v]) => Date.now() - v.ts > 36e5).sort((a, b) => a[1].ts - b[1].ts); for (const [k] of old.slice(0, 100)) KL.delete(k); };
async function klines(s, tf, limit = 500, maxAge = 15000) {
  if (!ALL.has(s) || !TFS[tf]) throw new Error("Неизвестная пара или таймфрейм");
  const k = s + "|" + tf, c = KL.get(k);
  if (c && Date.now() - c.ts < maxAge && c.limit >= limit) return c.a.slice(-limit);
  if (INF.has(k + limit)) return (await INF.get(k + limit)).slice(-limit);
  const pr = PV.klines(s, tf, limit).then((a) => { KL.set(k, { a, ts: Date.now(), limit }); if (KL.size > 500) prune(); return a; }).finally(() => INF.delete(k + limit));
  INF.set(k + limit, pr);
  return (await pr).slice(-limit);
}
const cached = (s, tf) => { const c = KL.get(s + "|" + tf); return c ? c.a : null; };
async function ttl(map, key, ms, fn) { const c = map.get(key); if (c && Date.now() - c.ts < ms) return c.v; const v = await fn(); map.set(key, { v, ts: Date.now() }); return v; }
const depth = (s, l = 50) => ttl(DC, s, 900, () => PV.depth(s, l));
const trades = (s) => ttl(TC, s, 1500, () => PV.trades(s));
const info = (s) => ttl(IC, s, 45000, async () => { const [oi, ls] = await Promise.all([PV.oi(s).catch(() => null), PV.ls(s).catch(() => null)]); return { oi, ls }; });
const oiHist = (s) => ttl(IC, "oih" + s, 600000, () => PV.oiHist(s));
const lsRatio = (s) => ttl(IC, "ls" + s, 300000, () => PV.ls(s));
async function sparkRefresh(n = 80) {
  const list = SYMS.slice(0, n);
  for (const s of list) { try { const a = await PV.klines(s, "1h", 48); SPK[s] = a.map((x) => x.c); } catch { /* ignore */ } await sleep(120); }
}

/* ---------- Публичный интерфейс ---------- */
const maxLev = (s) => { const i = SYMS.indexOf(s); return s === "BTC" || s === "ETH" ? 125 : i >= 0 && i < 20 ? 75 : i >= 0 && i < 60 ? 50 : 25; };
const price = (s) => (M[s] ? M[s].p : 0);
const mark = (s) => (M[s] ? M[s].mk || M[s].p : 0);
const list = (n = 150) => SYMS.slice(0, n).map((s) => { const e = M[s]; return { s, p: e.p, c: e.o ? +((e.p / e.o - 1) * 100).toFixed(2) : 0, qv: Math.round(e.qv), fr: e.fr, ml: maxLev(s) }; });
async function init() {
  const order = cfg.PROVIDER === "auto" ? [BN, BY] : cfg.PROVIDER === "bybit" ? [BY] : cfg.PROVIDER === "mock" ? [MOCK] : [BN];
  for (const p of order) {
    try { PV = p; await p.init(); provName = p.name; log("источник данных:", p.name, "| инструментов:", ALL.size); break; }
    catch (e) { log("источник", p.name, "недоступен:", e.message); PV = null; }
  }
  if (!PV) throw new Error("нет доступа ни к одной бирже (проверьте регион Render)");
  setInterval(resort, 15000); PV.start(); ready = true;
}
module.exports = { fresh: () => Date.now() - touched < 25000, TFS, M, LIQ, init, klines, cached, depth, trades, info, oiHist, lsRatio, sparkRefresh, price, mark, list, maxLev,
  has: (s) => ALL.has(s), symbols: () => SYMS, universe: (n = cfg.UNIVERSE) => SYMS.slice(0, n), sparks: () => SPK, isReady: () => ready, provider: () => provName };
