"use strict";
// Бот сигналов: индикаторы, 4 стратегии, мультитаймфреймовое подтверждение, оценка 0–10, бэктест на истории биржи.
const mk = require("./market");
const R = require("./redis");
const { sleep } = require("./util");

const TFS = mk.TFS;
const STR = { tp: "Trend Pullback", smc: "SMC Retest", sq: "Squeeze Breakout", rr: "Range Reversion" };
const HTF = { "15m": ["1h", "4h"], "1h": ["4h", "1D"], "4h": ["1D", "1D"] };
const SIGTF = ["15m", "1h", "4h"];
let SIG = [], BT = null, SID = 0, ver = 0, dirtyS = false, scanning = false, seeded = false;
const lastScan = {}, cbs = [], ICH = new Map();
const log = (...a) => console.log("[signals]", ...a);

/* ---------- индикаторы ---------- */
const ema = (a, k) => { let e = a[0].c; return a.map((c) => (e += (c.c - e) * 2 / (k + 1))); };
function indi(a) {
  const n = a.length, c = a.map((x) => x.c), rsi = Array(n).fill(50), atr = Array(n).fill(0), vma = [], sma = [], bw = [], sh = Array(n).fill(0), sl = Array(n).fill(0);
  let ag = 0, al = 0, at = 0;
  for (let i = 1; i < n; i++) {
    const d = c[i] - c[i - 1], g = Math.max(d, 0), l = Math.max(-d, 0), tr = Math.max(a[i].h - a[i].l, Math.abs(a[i].h - c[i - 1]), Math.abs(a[i].l - c[i - 1]));
    if (i <= 14) { ag += g / 14; al += l / 14; at += tr / 14; } else { ag = (ag * 13 + g) / 14; al = (al * 13 + l) / 14; at = (at * 13 + tr) / 14; }
    rsi[i] = al ? 100 - 100 / (1 + ag / al) : 100; atr[i] = at;
  }
  for (let i = 0; i < n; i++) {
    const k = Math.min(20, i + 1); let sm = 0, v = 0;
    for (let j = i - k + 1; j <= i; j++) { sm += c[j]; v += a[j].v; }
    const m = sm / k; let q = 0;
    for (let j = i - k + 1; j <= i; j++) q += (c[j] - m) ** 2;
    sma[i] = m; vma[i] = v / k || 1; bw[i] = 2 * Math.sqrt(q / k);
  }
  for (let i = 3; i < n - 3; i++) { let h = 1, l = 1; for (let j = i - 3; j <= i + 3; j++) { if (a[j].h > a[i].h) h = 0; if (a[j].l < a[i].l) l = 0; } sh[i] = h; sl[i] = l; }
  return { n, e20: ema(a, 20), e50: ema(a, 50), rsi, atr, vma, sma, bw, sh, sl };
}
function indiC(s, tf, a) {
  const k = s + "|" + tf, last = a[a.length - 1].t; let r = ICH.get(k);
  if (!r || r.I.n !== a.length || r.t !== last) { r = { I: indi(a), t: last }; ICH.set(k, r); }
  return r.I;
}
const trendAt = (I, a, i) => { const e5 = I.e50[i], e2 = I.e20[i], c = a[i].c, k = e5 - I.e50[Math.max(0, i - 5)]; return c > e5 && e2 > e5 && k > 0 ? 1 : c < e5 && e2 < e5 && k < 0 ? -1 : 0; };
// Тренд старших ТФ строго по времени: берётся последняя ЗАКРЫТАЯ свеча старшего ТФ на момент закрытия сигнальной свечи.
function htfS(s, tf, tc) {
  return HTF[tf].map((h) => {
    const A = mk.cached(s, h); if (!A || A.length < 80) return 0;
    const I = indiC(s, h, A); let lo = 0, hi = A.length - 1, j = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (A[m].t + TFS[h] <= tc) { j = m; lo = m + 1; } else hi = m - 1; }
    return j < 60 ? 0 : trendAt(I, A, j);
  });
}
function bosFind(a, I, i, L) {
  for (let j = i - 2; j >= Math.max(8, i - 18); j--) {
    let h = -1;
    for (let k = j - 4; k > j - 40 && k > 3; k--) { if (L > 0 ? I.sh[k] : I.sl[k]) { h = k; break; } }
    if (h < 0) continue;
    const lv = L > 0 ? a[h].h : a[h].l;
    if (L > 0 ? a[j].c > lv && a[j - 1].c <= lv : a[j].c < lv && a[j - 1].c >= lv) {
      let k = j - 1; while (k > h && (L > 0 ? a[k].c >= a[k].o : a[k].c <= a[k].o)) k--;
      if (k <= h) return null;
      const rc = a.slice(j - 12, j), ol = a.slice(Math.max(0, j - 30), j - 12);
      const sw = ol.length && (L > 0 ? Math.min(...rc.map((x) => x.l)) < Math.min(...ol.map((x) => x.l)) : Math.max(...rc.map((x) => x.h)) > Math.max(...ol.map((x) => x.h)));
      return { j, k, sw };
    }
  }
  return null;
}

/* ---------- стратегии ---------- */
function cands(s, tf, a, i) {
  const I = indiC(s, tf, a), c = a[i], at = I.atr[i], out = [];
  if (i < 60 || !at || !c.v) return out;
  const tc = c.t + TFS[tf], T = htfS(s, tf, tc), tr = trendAt(I, a, i), vr = c.v / I.vma[i], rs = I.rsi[i], rp = I.rsi[i - 1], cl = (c.c - c.l) / ((c.h - c.l) || 1);
  const mkS = (strat, d, sl, loc, mom, swp, t1, t2) => {
    const L = d === "L" ? 1 : -1, e = c.c, R_ = Math.abs(e - sl);
    if ((L > 0 ? sl >= e : sl <= e) || R_ < at * 0.5 || R_ > at * 4) return;
    if (t1 && (L > 0 ? t1 <= e : t1 >= e)) return;
    const tp1 = t1 || e + L * R_ * 1.5; let tp2 = t2 || e + L * R_ * 2.5;
    if (Math.abs(tp2 - e) > R_ * 5) tp2 = e + L * R_ * 5;
    const rr = Math.abs(tp2 - e) / R_;
    if (rr < 1.2) return;
    const a1 = T[0] * L, a2 = T[1] * L, st = L > 0 ? cl : 1 - cl, bo = L > 0 ? c.c > c.o : c.c < c.o;
    const P = [
      ["Тренд " + HTF[tf][0], a1 > 0 ? 2 : a1 === 0 ? 0.7 : -1.5, 2],
      ["Структура " + HTF[tf][1], a2 > 0 ? 1.5 : a2 === 0 ? 0.5 : -0.5, 1.5],
      ["Импульс (RSI)", mom, 1],
      ["Объём", vr > 1.5 ? 1 : vr > 1.1 ? 0.5 : 0, 1],
      ["Локация и зона", loc, 1.5],
      ["Риск/прибыль 1:" + rr.toFixed(1), rr >= 3 ? 1.5 : rr >= 2.5 ? 1 : rr >= 2 ? 0.6 : rr >= 1.5 ? 0.3 : 0, 1.5],
      ["Волатильность", at / c.c > 0.0008 && at / c.c < 0.03 ? 0.5 : 0, 0.5],
      ["Свеча и снятие ликвидности", (bo && st > 0.65 ? 0.7 : bo ? 0.3 : 0) + (swp ? 0.3 : 0), 1],
    ];
    const raw = Math.max(0, Math.min(10, P.reduce((x, q) => x + q[1], 0))), score = Math.round(Math.pow(raw / 10, 1.6) * 100) / 10;
    out.push({ s, tf, strat, d, e, sl, tp1, tp2, rr, score, raw, P, al: [a1, a2], idx: i, t: tc, ts: Date.now(), st: "act", n: 0 });
  };
  const e20 = I.e20[i], e50 = I.e50[i], lo4 = Math.min(...a.slice(i - 3, i + 1).map((x) => x.l)), hi4 = Math.max(...a.slice(i - 3, i + 1).map((x) => x.h));
  // 1. Trend Pullback
  if (tr > 0 && c.l <= e20 * 1.0015 && c.c > e20 && c.c > c.o && rs > 40 && rs < 62) mkS("tp", "L", Math.min(lo4, e50) - at * 0.15, e20 - c.l > at * 0.15 ? 1.5 : 0.8, rs > rp && rs < 60 ? 1 : 0.5, false);
  if (tr < 0 && c.h >= e20 * 0.9985 && c.c < e20 && c.c < c.o && rs < 60 && rs > 38) mkS("tp", "S", Math.max(hi4, e50) + at * 0.15, c.h - e20 > at * 0.15 ? 1.5 : 0.8, rs < rp && rs > 40 ? 1 : 0.5, false);
  // 2. SMC Retest (BOS + order block)
  for (const L of [1, -1]) {
    const b = bosFind(a, I, i, L); if (!b) continue; const o = a[b.k];
    if (L > 0 && c.l <= o.h && c.c >= o.l && c.c > c.o && i - b.j >= 2) mkS("smc", "L", o.l - at * 0.15, c.l <= (o.l + o.h) / 2 ? 1.5 : 0.8, rs < 65 && rs > 38 ? 1 : 0.4, b.sw);
    if (L < 0 && c.h >= o.l && c.c <= o.h && c.c < c.o && i - b.j >= 2) mkS("smc", "S", o.h + at * 0.15, c.h >= (o.l + o.h) / 2 ? 1.5 : 0.8, rs > 35 && rs < 62 ? 1 : 0.4, b.sw);
  }
  // 3. Squeeze Breakout
  if (i >= 125) {
    const w = (k) => I.bw[k] / I.sma[k]; let mw = 1e9;
    for (let k = i - 12; k < i; k++) mw = Math.min(mw, w(k));
    const ws = []; for (let k = i - 120; k < i; k++) ws.push(w(k)); ws.sort((x, y) => x - y);
    if (mw <= ws[30]) {
      const hi = Math.max(...a.slice(i - 20, i).map((x) => x.h)), lo = Math.min(...a.slice(i - 20, i).map((x) => x.l));
      if (c.c > hi && c.c > c.o && vr > 1.2) mkS("sq", "L", Math.min(I.sma[i], c.c - 1.2 * at), (c.c - hi) / at > 0.3 ? 1.3 : 0.7, rs > 55 && rs < 78 ? 1 : 0.4, false);
      if (c.c < lo && c.c < c.o && vr > 1.2) mkS("sq", "S", Math.max(I.sma[i], c.c + 1.2 * at), (lo - c.c) / at > 0.3 ? 1.3 : 0.7, rs < 45 && rs > 22 ? 1 : 0.4, false);
    }
  }
  // 4. Range Reversion
  if (Math.abs(I.e50[i] - I.e50[i - 20]) < at * 2.5) {
    const sm = I.sma[i], bw = I.bw[i], q = a[i - 1];
    if (q.l < I.sma[i - 1] - I.bw[i - 1] && c.c > sm - bw && I.rsi[i - 1] < 36 && rs > rp && c.c > c.o) mkS("rr", "L", Math.min(q.l, c.l) - at * 0.2, I.sma[i - 1] - I.bw[i - 1] - q.l > at * 0.3 ? 1.5 : 0.8, I.rsi[i - 1] < 30 ? 1 : 0.5, false, sm, sm + bw);
    if (q.h > I.sma[i - 1] + I.bw[i - 1] && c.c < sm + bw && I.rsi[i - 1] > 64 && rs < rp && c.c < c.o) mkS("rr", "S", Math.max(q.h, c.h) + at * 0.2, q.h - (I.sma[i - 1] + I.bw[i - 1]) > at * 0.3 ? 1.5 : 0.8, I.rsi[i - 1] > 70 ? 1 : 0.5, false, sm, sm - bw);
  }
  return out;
}

/* ---------- исход сигнала по истории (план: 50% на TP1, стоп в безубыток, остаток к TP2) ---------- */
function resolve(g, a, lastClosed) {
  const L = g.d === "L" ? 1 : -1; let h1 = 0;
  for (let k = g.idx + 1; k <= lastClosed && k <= g.idx + 40; k++) {
    const x = a[k], hit = (v) => (L > 0 ? x.h >= v : x.l <= v), lw = (v) => (L > 0 ? x.l <= v : x.h >= v);
    if (!h1) {
      if (lw(g.sl)) { g.st = "sl"; g.r = -1; return; }
      if (hit(g.tp2)) { g.st = "tp2"; g.r = 0.75 + 0.5 * g.rr; return; }
      if (hit(g.tp1)) h1 = 1;
    } else {
      if (hit(g.tp2)) { g.st = "tp2"; g.r = 0.75 + 0.5 * g.rr; return; }
      if (lw(g.e)) { g.st = "be"; g.r = 0.75; return; }
    }
  }
  g.h1 = h1;
  if (lastClosed - g.idx > 10) { if (h1) { g.st = "be"; g.r = 0.75; } else g.st = "exp"; } else g.st = h1 ? "tp1" : "act";
}
function statsOf(list) {
  const f = (l) => { const n = l.length, w = l.filter((g) => g.r > 0), sw = w.reduce((a, g) => a + g.r, 0), sl = -l.filter((g) => g.r < 0).reduce((a, g) => a + g.r, 0); return { n, wr: n ? (w.length / n) * 100 : 0, avg: n ? l.reduce((a, g) => a + g.r, 0) / n : 0, pf: sl ? sw / sl : sw ? 9.99 : 0 }; };
  const RS = list.filter((g) => g.r != null);
  return { all: f(RS), st: Object.keys(STR).map((k) => [STR[k], f(RS.filter((g) => g.strat === k))]), sc: [["5.0–6.4", 5, 6.5], ["6.5–7.9", 6.5, 8], ["8.0–10", 8, 11]].map((b) => [b[0], f(RS.filter((g) => g.score >= b[1] && g.score < b[2]))]) };
}
async function backtest() {
  const hist = [], seed = [], u = mk.universe();
  for (const s of u) {
    for (const tf of SIGTF) {
      const a = mk.cached(s, tf); if (!a || a.length < 130) continue;
      const last = {}, lc = a.length - 2;
      for (let i = 60; i <= lc; i++) for (const g of cands(s, tf, a, i)) { const k = g.strat + g.d; if (last[k] != null && i - last[k] < 12) continue; last[k] = i; resolve(g, a, lc); hist.push(g); if (!seeded && i >= lc - 2 && (g.st === "act" || g.st === "tp1")) seed.push(g); }
    }
    await new Promise((r) => setImmediate(r));
  }
  if (!seeded) { // при первом запуске показываем свежие сигналы последних свечей, чтобы лента не была пустой
    seeded = true;
    for (const g of seed.sort((x, y) => x.t - y.t)) { if (SIG.some((x) => x.s === g.s && x.tf === g.tf && x.strat === g.strat && x.d === g.d && Math.abs(x.t - g.t) < 12 * TFS[g.tf])) continue; g.id = ++SID; g.ts = Date.now(); SIG.unshift(g); }
    ver++; dirtyS = true;
  }
  BT = statsOf(hist); BT.n = hist.length; log("бэктест готов: сигналов", hist.length, "| винрейт", BT.all.wr.toFixed(0) + "%", "| средний результат", BT.all.avg.toFixed(2) + "R");
}

/* ---------- живая работа ---------- */
const live = (g) => g.st === "act" || g.st === "tp1";
const age = (g) => Math.max(0, Math.floor((Date.now() - g.t) / TFS[g.tf]));
function add(g) { g.id = ++SID; SIG.unshift(g); if (SIG.length > 700) SIG.length = 700; dirtyS = true; ver++; for (const f of cbs) try { f(g); } catch (e) { console.error(e); } }
async function scanTF(tf) {
  const u = mk.universe();
  for (const s of u) { try { await mk.klines(s, tf, 500, 0); } catch { /* ignore */ } await sleep(110); }
  if (tf === "1D") return;
  for (const s of u) {
    const a = mk.cached(s, tf); if (!a || a.length < 70) continue;
    const i = a.length - 2;
    for (const g of cands(s, tf, a, i)) {
      if (SIG.some((x) => x.s === g.s && x.tf === g.tf && x.strat === g.strat && x.d === g.d && Math.abs(x.t - g.t) < 12 * TFS[tf])) continue;
      add(g);
    }
  }
}
async function scan() {
  if (scanning || !mk.isReady()) return; scanning = true;
  try {
    const now = Date.now();
    for (const tf of ["1D", "4h", "1h", "15m"]) {
      const b = Math.floor(now / TFS[tf]) * TFS[tf];
      if ((lastScan[tf] || 0) >= b || now - b < 8000) continue;
      lastScan[tf] = b;
      await scanTF(tf);
      const a0 = mk.cached(mk.universe()[0], tf);
      if (a0 && a0[a0.length - 1].t < b) lastScan[tf] = b - 1; // биржа ещё не отдала свежую свечу — повторим
    }
  } catch (e) { console.error("[signals] scan", e.message); } finally { scanning = false; }
}
// Статусы по тикам цены: TP1, TP2, стоп, безубыток, потеря актуальности.
function tick() {
  let ch = 0;
  for (const g of SIG) {
    if (!live(g)) continue;
    const q = mk.price(g.s); if (!q) continue;
    const L = g.d === "L"; g.n = age(g); g.dR = (L ? q - g.e : g.e - q) / Math.abs(g.e - g.sl);
    if (!g.late && !g.h1 && (g.dR > 0.4 || g.dR < -0.6)) { g.late = g.dR > 0 ? "Цена ушла к цели" : "Цена у стоп-лосса"; ch = 1; }
    if (!g.h1) {
      if (L ? q <= g.sl : q >= g.sl) { g.st = "sl"; g.r = -1; ch = 1; }
      else if (L ? q >= g.tp2 : q <= g.tp2) { g.st = "tp2"; g.r = 0.75 + 0.5 * g.rr; ch = 1; }
      else if (L ? q >= g.tp1 : q <= g.tp1) { g.h1 = 1; g.st = "tp1"; ch = 1; }
      else if (g.n > 12) { g.st = "exp"; ch = 1; }
    } else if (L ? q >= g.tp2 : q <= g.tp2) { g.st = "tp2"; g.r = 0.75 + 0.5 * g.rr; ch = 1; }
    else if (L ? q <= g.e : q >= g.e) { g.st = "be"; g.r = 0.75; ch = 1; }
  }
  if (ch) { dirtyS = true; ver++; }
}
async function init() {
  const saved = (await R.get("rialto:sigs")) || [];
  SIG = saved; SID = SIG.reduce((m, g) => Math.max(m, g.id || 0), 0);
  setInterval(() => { if (dirtyS) { dirtyS = false; R.set("rialto:sigs", SIG.slice(0, 500)); } }, 30000);
}
async function start() {
  const u = mk.universe(); log("загрузка истории для", u.length, "инструментов…");
  for (const tf of ["1D", "4h", "1h", "15m"]) { for (const s of u) { try { await mk.klines(s, tf, 500, 0); } catch (e) { log("klines", s, tf, e.message); } await sleep(120); } lastScan[tf] = Math.floor(Date.now() / TFS[tf]) * TFS[tf]; }
  await backtest();
  setInterval(scan, 10000);
  setInterval(() => backtest().catch(() => {}), 6 * 3600 * 1000);
}
// Список для пользователя: активные и история + расчёт размера под его риск.
function listFor(a, sizeFn, opened) {
  const dec = (g) => ({ ...g, z: sizeFn(a, g), opened: opened.has(g.id) });
  const active = SIG.filter((g) => live(g) && !g.late && g.n <= 12).slice(0, 60).map(dec);
  const hist = SIG.filter((g) => (g.r != null && !live(g)) || (g.late && live(g))).slice(0, 40).map((g) => ({ ...g, opened: opened.has(g.id) }));
  return { active, hist, stats: { bt: BT, lv: statsOf(SIG) } };
}
module.exports = { STR, init, start, tick, listFor, indi, ema, get: (id) => SIG.find((g) => g.id === id), ver: () => ver, onSignal: (f) => cbs.push(f), live };
