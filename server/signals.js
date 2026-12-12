"use strict";
// Бот сигналов v2: 6 трендовых стратегий (1h/4h), фильтр старших ТФ, комиссии и проскальзывание учтены в R.
const mk = require("./market");
const R = require("./redis");
const { sleep } = require("./util");

const TFS = mk.TFS;
const STR = { tp: "Trend Pullback", ob: "Trend Breakout", sq: "Volatility Squeeze", smc: "SMC Retest", ls: "Liquidity Sweep", bb: "RS Leader" };
const HTF = { "15m": ["1h", "4h"], "1h": ["4h", "1D"], "4h": ["1D", "1D"] };
const SIGTF = ["1h", "4h"], SCAN_TF = ["1D", "4h", "1h"];
const COST = 0.0012; // 2 × taker 0.05% + проскальзывание ≈ 0.12% от цены входа
const MIN_SCORE = 5.5;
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
// индекс последней закрытой свечи ряда на момент tc (без заглядывания в будущее)
function idxAt(A, tf, tc) { let lo = 0, hi = A.length - 1, j = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (A[m].t + TFS[tf] <= tc) { j = m; lo = m + 1; } else hi = m - 1; } return j; }
function htfS(s, tf, tc) {
  return HTF[tf].map((h) => {
    const A = mk.cached(s, h); if (!A || A.length < 80) return 0;
    const j = idxAt(A, h, tc); return j < 60 ? 0 : trendAt(indiC(s, h, A), A, j);
  });
}
// относительная сила монеты к BTC (24ч и 7д) и тренд BTC на 4h
function rsOf(s, tc) {
  if (s === "BTC") return null;
  const A = mk.cached(s, "1h"), B = mk.cached("BTC", "1h"), B4 = mk.cached("BTC", "4h");
  if (!A || !B || !B4 || A.length < 200 || B.length < 200 || B4.length < 80) return null;
  const ja = idxAt(A, "1h", tc), jb = idxAt(B, "1h", tc), j4 = idxAt(B4, "4h", tc);
  if (ja < 170 || jb < 170 || j4 < 60) return null;
  const r = (X, j, k) => X[j].c / X[j - k].c - 1;
  return { d: (r(A, ja, 24) - r(B, jb, 24)) * 100, w: (r(A, ja, 168) - r(B, jb, 168)) * 100, bt: trendAt(indiC("BTC", "4h", B4), B4, j4) };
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
function regOf(a, I, n) { const p = I.atr[n] / a[n].c, arr = []; for (let k = Math.max(20, n - 100); k < n; k++) arr.push(I.atr[k] / a[k].c); return { p, q: arr.length ? arr.filter((v) => v < p).length / arr.length : 0.5 }; }
const regime = (I, a, i) => { const r = regOf(a, I, i).q; return r < 0.2 ? "low" : r > 0.9 ? "exp" : r > 0.7 ? "high" : "normal"; };

/* ---------- стратегии ---------- */
function cands(s, tf, a, i) {
  const I = indiC(s, tf, a), c = a[i], at = I.atr[i], out = [];
  if (i < 60 || !at || !c.v) return out;
  const tc = c.t + TFS[tf], T = htfS(s, tf, tc), tr = trendAt(I, a, i), vr = c.v / I.vma[i], rs = I.rsi[i], rp = I.rsi[i - 1], cl = (c.c - c.l) / ((c.h - c.l) || 1);
  const up = T[0] > 0 && T[1] >= 0, dn = T[0] < 0 && T[1] <= 0; // старшие ТФ согласны: обязательное условие, а не бонус
  const mkS = (strat, d, sl, loc, mom, swp, t1, t2) => {
    const L = d === "L" ? 1 : -1, e = c.c, R_ = Math.abs(e - sl);
    if ((L > 0 ? sl >= e : sl <= e) || R_ < at * 0.6 || R_ > at * 4) return;
    const fR = (COST * e) / R_; if (fR > 0.15) return; // слишком узкий стоп: комиссии съедают результат
    if (t1 && (L > 0 ? t1 <= e : t1 >= e)) return;
    const tp1 = t1 || e + L * R_ * 1.5; let tp2 = t2 || e + L * R_ * 2.5;
    if (Math.abs(tp2 - e) > R_ * 5) tp2 = e + L * R_ * 5;
    const rr = Math.abs(tp2 - e) / R_; if (rr < 1.5) return;
    const a1 = T[0] * L, a2 = T[1] * L, st = L > 0 ? cl : 1 - cl, bo = L > 0 ? c.c > c.o : c.c < c.o;
    const P = [
      ["Тренд " + HTF[tf][0], a1 > 0 ? 2 : a1 === 0 ? 0.7 : -1.5, 2],
      ["Структура " + HTF[tf][1], a2 > 0 ? 1.5 : a2 === 0 ? 0.5 : -0.5, 1.5],
      ["Импульс (RSI)", mom, 1],
      ["Объём", vr > 1.5 ? 1 : vr > 1.1 ? 0.5 : 0, 1],
      ["Локация и зона", loc, 1.5],
      ["Риск/прибыль 1:" + rr.toFixed(1), rr >= 3 ? 1.5 : rr >= 2.5 ? 1 : rr >= 2 ? 0.6 : 0.3, 1.5],
      ["Волатильность", at / c.c > 0.0008 && at / c.c < 0.03 ? 0.5 : 0, 0.5],
      ["Свеча и снятие ликвидности", (bo && st > 0.65 ? 0.7 : bo ? 0.3 : 0) + (swp ? 0.3 : 0), 1],
    ];
    const pen = (regime(I, a, i) === "low" ? 0.8 : 0) + (L < 0 ? 0.5 : 0); // шорты против положительного дрейфа крипты требуют больше подтверждений
    const raw = Math.max(0, Math.min(10, P.reduce((x, q) => x + q[1], 0) - pen)), score = Math.round(Math.pow(raw / 10, 1.6) * 100) / 10;
    if (score < MIN_SCORE) return;
    out.push({ s, tf, strat, d, e, sl, tp1, tp2, t1R: Math.abs(tp1 - e) / R_, rr, fR, score, raw, P, al: [a1, a2], idx: i, t: tc, ts: Date.now(), st: "act", n: 0 });
  };
  const e20 = I.e20[i], e50 = I.e50[i], lo4 = Math.min(...a.slice(i - 3, i + 1).map((x) => x.l)), hi4 = Math.max(...a.slice(i - 3, i + 1).map((x) => x.h));
  const hh = Math.max(...a.slice(i - 20, i).map((x) => x.h)), ll = Math.min(...a.slice(i - 20, i).map((x) => x.l));
  const dl = (x) => (x.d != null ? x.d : x.v * ((x.c - x.o) / ((x.h - x.l) || 1)));
  const fx = (st, d, sl, loc, mom, swp) => { const L = d === "L" ? 1 : -1, R_ = Math.abs(c.c - sl); mkS(st, d, sl, loc, mom, swp, c.c + L * R_, c.c + L * 2 * R_); };

  // 1. Trend Pullback: откат к EMA20 в подтверждённом тренде
  if (up && tr > 0 && c.l <= e20 * 1.0015 && c.c > e20 && c.c > c.o && rs > 40 && rs < 62) mkS("tp", "L", Math.min(lo4, e50) - at * 0.15, e20 - c.l > at * 0.15 ? 1.5 : 0.8, rs > rp && rs < 60 ? 1 : 0.5, false);
  if (dn && tr < 0 && c.h >= e20 * 0.9985 && c.c < e20 && c.c < c.o && rs < 60 && rs > 38) mkS("tp", "S", Math.max(hi4, e50) + at * 0.15, c.h - e20 > at * 0.15 ? 1.5 : 0.8, rs < rp && rs > 40 ? 1 : 0.5, false);

  // 2. Trend Breakout: пробой 20-свечного канала (Donchian) по тренду, стоп 2.2 ATR, цели 1R и 3R
  if (up && tr > 0 && c.c > hh && c.c > c.o && vr > 1.2 && c.c - hh < 1.2 * at && rs < 75) { const q = 2.2 * at; mkS("ob", "L", c.c - q, 1.3, rs > 55 ? 1 : 0.5, false, c.c + q, c.c + 3 * q); }
  if (dn && tr < 0 && c.c < ll && c.c < c.o && vr > 1.3 && hh && ll - c.c < 1.2 * at && rs > 25) { const q = 2.2 * at; mkS("ob", "S", c.c + q, 1.3, rs < 45 ? 1 : 0.5, false, c.c - q, c.c - 3 * q); }

  // 3. Volatility Squeeze: сжатие Bollinger в нижних 20% за 100 свечей, расширяющая свеча на объёме, старшие ТФ не против
  if (i >= 125) {
    const w = (k) => I.bw[k] / I.sma[k], ws = []; for (let k = i - 100; k < i; k++) ws.push(w(k)); ws.sort((x, y) => x - y);
    let mw = 1e9; for (let k = i - 12; k < i; k++) mw = Math.min(mw, w(k));
    if (mw <= ws[20] && Math.abs(c.c - c.o) > 0.9 * at && vr > 1.3) {
      if (c.c > hh && c.c > c.o && T[0] >= 0 && T[1] >= 0) mkS("sq", "L", Math.min(I.sma[i], c.c - 1.2 * at), 1.3, rs > 55 && rs < 78 ? 1 : 0.4, false);
      if (c.c < ll && c.c < c.o && T[0] <= 0 && T[1] <= 0) mkS("sq", "S", Math.max(I.sma[i], c.c + 1.2 * at), 1.3, rs < 45 && rs > 22 ? 1 : 0.4, false);
    }
  }

  // 4. SMC Retest: слом структуры (BOS) + возврат в order block, только по тренду старших ТФ
  for (const L of [1, -1]) {
    if (L > 0 ? !up : !dn) continue;
    const b = bosFind(a, I, i, L); if (!b) continue; const o = a[b.k]; let fv = 0;
    for (let k = b.k + 1; k <= b.j; k++) { const A = a[k - 1], B = a[k + 1]; if (B && (L > 0 ? B.l > A.h : B.h < A.l)) fv = 1; }
    if (L > 0 && c.l <= o.h && c.c >= o.l && c.c > c.o && i - b.j >= 2) mkS("smc", "L", o.l - at * 0.15, (c.l <= (o.l + o.h) / 2 ? 1.2 : 0.7) + (fv ? 0.3 : 0), rs < 65 && rs > 38 ? 1 : 0.4, b.sw);
    if (L < 0 && c.h >= o.l && c.c <= o.h && c.c < c.o && i - b.j >= 2) mkS("smc", "S", o.h + at * 0.15, (c.h >= (o.l + o.h) / 2 ? 1.2 : 0.7) + (fv ? 0.3 : 0), rs > 35 && rs < 62 ? 1 : 0.4, b.sw);
  }

  // 5. Liquidity Sweep: снятие экстремума 20 свечей и возврат, только по тренду (покупка проливов в росте)
  if (T[0] > 0 && c.l < ll && c.c > ll && c.c > c.o && vr > 1.3 && dl(c) >= 0) fx("ls", "L", c.l - at * 0.1, 1.4, rs < 45 ? 1 : 0.5, true);
  if (T[0] < 0 && T[1] < 0 && c.h > hh && c.c < hh && c.c < c.o && vr > 1.3 && dl(c) <= 0) fx("ls", "S", c.h + at * 0.1, 1.4, rs > 55 ? 1 : 0.5, true);

  // 6. RS Leader: откат к EMA20 у монеты, опережающей (или отстающей от) BTC; тренд BTC не против
  const q = rsOf(s, tc);
  if (q) {
    if (q.d > 1.5 && q.w > 0 && q.bt >= 0 && tr > 0 && c.l <= e20 * 1.002 && c.c > e20 && c.c > c.o) mkS("bb", "L", Math.min(lo4, e50) - at * 0.15, 1.4, 1, false);
    if (q.d < -1.5 && q.w < 0 && q.bt <= 0 && tr < 0 && c.h >= e20 * 0.998 && c.c < e20 && c.c < c.o) mkS("bb", "S", Math.max(hi4, e50) + at * 0.15, 1.4, 1, false);
  }
  return out;
}

/* ---------- исход сигнала (50% на TP1, стоп в безубыток, остаток к TP2; издержки вычтены) ---------- */
const rTP2 = (g) => 0.5 * g.t1R + 0.5 * g.rr - g.fR, rBE = (g) => 0.5 * g.t1R - g.fR, rSL = (g) => -1 - g.fR;
function resolve(g, a, lastClosed) {
  const L = g.d === "L" ? 1 : -1; let h1 = 0;
  for (let k = g.idx + 1; k <= lastClosed && k <= g.idx + 40; k++) {
    const x = a[k], hit = (v) => (L > 0 ? x.h >= v : x.l <= v), lw = (v) => (L > 0 ? x.l <= v : x.h >= v);
    if (!h1) {
      if (lw(g.sl)) { g.st = "sl"; g.r = rSL(g); return; }
      if (hit(g.tp2)) { g.st = "tp2"; g.r = rTP2(g); return; }
      if (hit(g.tp1)) h1 = 1;
    } else {
      if (hit(g.tp2)) { g.st = "tp2"; g.r = rTP2(g); return; }
      if (lw(g.e)) { g.st = "be"; g.r = rBE(g); return; }
    }
  }
  g.h1 = h1;
  if (lastClosed - g.idx > 10) { if (h1) { g.st = "be"; g.r = rBE(g); } else g.st = "exp"; } else g.st = h1 ? "tp1" : "act";
}
function statsOf(list) {
  const f = (l) => { const n = l.length, w = l.filter((g) => g.r > 0), sw = w.reduce((a, g) => a + g.r, 0), sl = -l.filter((g) => g.r < 0).reduce((a, g) => a + g.r, 0); return { n, wr: n ? (w.length / n) * 100 : 0, avg: n ? l.reduce((a, g) => a + g.r, 0) / n : 0, pf: sl ? sw / sl : sw ? 9.99 : 0 }; };
  const RS = list.filter((g) => g.r != null);
  return { all: f(RS), st: Object.keys(STR).map((k) => [STR[k], f(RS.filter((g) => g.strat === k))]), sc: [["5.5–6.4", 5.5, 6.5], ["6.5–7.9", 6.5, 8], ["8.0–10", 8, 11]].map((b) => [b[0], f(RS.filter((g) => g.score >= b[1] && g.score < b[2]))]) };
}
async function backtest() {
  const hist = [], seed = [], u = mk.universe();
  for (const s of u) {
    for (const tf of SIGTF) {
      const a = mk.cached(s, tf); if (!a || a.length < 130) continue;
      const last = {}, lc = a.length - 2;
      for (let i = 60; i <= lc; i++) for (const g of cands(s, tf, a, i)) { const k = g.strat + g.d; if (last[k] != null && i - last[k] < 12) continue; last[k] = i; resolve(g, a, lc); hist.push(g); if (!seeded && i >= lc - 2 && (g.st === "act" || g.st === "tp1")) seed.push(g); }
      await new Promise((r) => setImmediate(r)); // отдаём event loop: приём цен не должен блокироваться
    }
  }
  if (!seeded) {
    seeded = true;
    for (const g of seed.sort((x, y) => x.t - y.t)) { if (SIG.some((x) => x.s === g.s && x.tf === g.tf && x.strat === g.strat && x.d === g.d && Math.abs(x.t - g.t) < 12 * TFS[g.tf])) continue; g.id = ++SID; g.ts = Date.now(); SIG.unshift(g); }
    ver++; dirtyS = true;
  }
  BT = statsOf(hist); BT.n = hist.length; log("бэктест (с комиссиями): сигналов", hist.length, "| винрейт", BT.all.wr.toFixed(0) + "%", "| средний результат", BT.all.avg.toFixed(3) + "R", "| PF", BT.all.pf.toFixed(2));
  for (const [n, x] of BT.st) log("  ", n.padEnd(20), "n=" + x.n, "wr=" + x.wr.toFixed(0) + "%", "avg=" + x.avg.toFixed(3) + "R", "pf=" + x.pf.toFixed(2));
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
    for (const tf of SCAN_TF) {
      const b = Math.floor(now / TFS[tf]) * TFS[tf];
      if ((lastScan[tf] || 0) >= b || now - b < 8000) continue;
      lastScan[tf] = b;
      await scanTF(tf);
      const a0 = mk.cached(mk.universe()[0], tf);
      if (a0 && a0[a0.length - 1].t < b) lastScan[tf] = b - 1;
    }
  } catch (e) { console.error("[signals] scan", e.message); } finally { scanning = false; }
}
function tick() {
  let ch = 0;
  for (const g of SIG) {
    if (!live(g)) continue;
    const q = mk.price(g.s); if (!q) continue;
    const L = g.d === "L"; g.n = age(g); g.dR = (L ? q - g.e : g.e - q) / Math.abs(g.e - g.sl);
    if (!g.late && !g.h1 && (g.dR > 0.4 || g.dR < -0.6)) { g.late = g.dR > 0 ? "Цена ушла к цели" : "Цена у стоп-лосса"; ch = 1; }
    const fR = g.fR || 0, t1R = g.t1R || 1.5;
    if (!g.h1) {
      if (L ? q <= g.sl : q >= g.sl) { g.st = "sl"; g.r = -1 - fR; ch = 1; }
      else if (L ? q >= g.tp2 : q <= g.tp2) { g.st = "tp2"; g.r = 0.5 * t1R + 0.5 * g.rr - fR; ch = 1; }
      else if (L ? q >= g.tp1 : q <= g.tp1) { g.h1 = 1; g.st = "tp1"; ch = 1; }
      else if (g.n > 12) { g.st = "exp"; ch = 1; }
    } else if (L ? q >= g.tp2 : q <= g.tp2) { g.st = "tp2"; g.r = 0.5 * t1R + 0.5 * g.rr - fR; ch = 1; }
    else if (L ? q <= g.e : q >= g.e) { g.st = "be"; g.r = 0.5 * t1R - fR; ch = 1; }
  }
  if (ch) { dirtyS = true; ver++; }
}
async function init() {
  const saved = (await R.get("rialto:sigs")) || [];
  SIG = saved.filter((g) => STR[g.strat]); SID = SIG.reduce((m, g) => Math.max(m, g.id || 0), 0); // сигналы удалённых стратегий отбрасываем
  setInterval(() => { if (dirtyS) { dirtyS = false; R.set("rialto:sigs", SIG.slice(0, 500)); } }, 30000);
}
async function start() {
  const u = mk.universe(); log("загрузка истории для", u.length, "инструментов…");
  for (const tf of SCAN_TF) { for (const s of u) { try { await mk.klines(s, tf, 500, 0); } catch (e) { log("klines", s, tf, e.message); } await sleep(120); } lastScan[tf] = Math.floor(Date.now() / TFS[tf]) * TFS[tf]; }
  await backtest();
  setInterval(scan, 10000);
  setInterval(() => backtest().catch(() => {}), 6 * 3600 * 1000);
}
function listFor(a, sizeFn, opened) {
  const dec = (g) => ({ ...g, z: sizeFn(a, g), opened: opened.has(g.id) });
  const active = SIG.filter((g) => live(g) && !g.late && g.n <= 12).slice(0, 60).map(dec);
  const hist = SIG.filter((g) => (g.r != null && !live(g)) || (g.late && live(g))).slice(0, 40).map((g) => ({ ...g, opened: opened.has(g.id) }));
  return { active, hist, stats: { bt: BT, lv: statsOf(SIG) } };
}
module.exports = { regime, STR, init, start, tick, listFor, indi, ema, get: (id) => SIG.find((g) => g.id === id), ver: () => ver, onSignal: (f) => cbs.push(f), live };
