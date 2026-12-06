"use strict";
// Виртуальная торговля: аккаунты, позиции, лимитные ордера, SL/TP, ликвидации по mark price, funding, комиссии, проскальзывание по реальному стакану.
const cfg = require("./config");
const R = require("./redis");
const A = require("./auth");
const mk = require("./market");
const push = require("./push");

const ACC = new Map(), dirty = new Set(), changed = new Set(), EQH = new Map(), eqDirty = new Set();
let META = { fund: 0 }, notifier = () => {}, SNAP = {};
const dirOf = (d) => (d === "L" ? 1 : -1);
const price = (s) => mk.price(s);
const DEF = () => ({ on: 1, auto: 0, min: 5, push: 0, ptrade: 1, risk: 1, maxp: 3, daily: 5, strat: { tp: 1, smc: 1, sq: 1, rr: 1, ls: 1, ob: 1, bb: 1, vx: 1, sr: 1, dv: 1 }, tf: { "15m": 1, "1h": 1, "4h": 1 } });
const touch = (a) => { dirty.add(a.id); changed.add(a.id); };
const liq = (e, d, l) => e * (1 - dirOf(d) * (1 / l - 0.005));
const upnl = (p, q) => p.m * p.l * (q / p.e - 1) * dirOf(p.d);
const equity = (a) => a.bal + a.pos.reduce((x, p) => x + upnl(p, price(p.s) || p.e), 0);
const avail = (a) => a.bal - a.pos.reduce((x, p) => x + p.m, 0) - a.ord.reduce((x, o) => x + o.m, 0);
const fmt = (v) => (v >= 100 ? v.toFixed(2) : v >= 1 ? v.toFixed(3) : v.toPrecision(4));
const usd = (v) => (v >= 0 ? "+$" : "−$") + Math.abs(v).toFixed(2);

async function init() {
  META = (await R.get("rialto:meta")) || META;
  const list = cfg.ACCOUNTS.split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const i = x.indexOf(":"); return [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1)]; }).filter((x) => x[0] && x[1]);
  if (!list.length) throw new Error("ACCOUNTS пуст: задайте логины и пароли");
  for (const [i, [id, pw]] of list.entries()) {
    let a = await R.get("rialto:acct:" + id);
    if (!a) {
      const salt = A.newSalt();
      a = { id, name: id, salt, hash: A.hashPw(pw, salt), admin: i === 0, startBal: 50000, bal: 50000, chosen: false, pos: [], ord: [], his: [], uid: 0, set: DEF(), push: [], created: Date.now(), fundTotal: 0 };
      dirty.add(id);
    } else if (cfg.RESET_PASSWORDS) { a.salt = A.newSalt(); a.hash = A.hashPw(pw, a.salt); dirty.add(id); }
    a.set = Object.assign(DEF(), a.set || {}); a.set.strat = Object.assign(DEF().strat, a.set.strat); a.set.tf = Object.assign(DEF().tf, a.set.tf);
    ACC.set(id, a);
    EQH.set(id, (await R.get("rialto:eq:" + id)) || [[Date.now(), a.bal]]);
  }
  setInterval(flush, 3000);
  setInterval(eqSnap, 10 * 60 * 1000);
  console.log("[engine] аккаунтов:", ACC.size);
}
function flush() {
  for (const id of dirty) { const a = ACC.get(id); if (a) R.set("rialto:acct:" + id, a); }
  dirty.clear();
  for (const id of eqDirty) R.set("rialto:eq:" + id, EQH.get(id));
  eqDirty.clear();
}
function eqSnap() {
  if (!mk.isReady()) return;
  for (const a of ACC.values()) { const h = EQH.get(a.id); h.push([Date.now(), +equity(a).toFixed(2)]); if (h.length > 1500) h.splice(0, h.length - 1500); eqDirty.add(a.id); }
}
const get = (id) => ACC.get(String(id).toLowerCase());
function login(id, pw) { const a = get(id); if (!a) return null; return A.same(A.hashPw(pw, a.salt), a.hash) ? a : null; }
const pub = (a) => ({ fees: a.fees || 0, fund: a.fundTotal || 0, name: a.name, admin: a.admin, startBal: a.startBal, bal: a.bal, chosen: !!a.chosen, pos: a.pos, ord: a.ord, his: a.his.slice(0, 150), set: a.set });
function evt(a, msg, kind) {
  notifier(a.id, msg);
  if (a.set.ptrade && a.push.length) push.send(a, { title: "Rialto", body: msg, tag: "trade-" + (kind || ""), url: "/" }, () => dirty.add(a.id));
}

/* ---------- исполнение ---------- */
async function fillPx(s, d, n) {
  const p = price(s), L = d === "L";
  let ob = null; try { ob = await mk.depth(s, 100); } catch { /* fallback ниже */ }
  const side = ob && (L ? ob.asks : ob.bids);
  if (!side || !side.length) return p * (1 + dirOf(d) * 0.0003);
  let rem = n, cost = 0, qty = 0;
  for (const [pr, q] of side) { const v = pr * q, t = Math.min(rem, v); cost += t; qty += t / pr; rem -= t; if (rem <= 0) break; }
  if (rem > 0) { const pr = side[side.length - 1][0] * (1 + dirOf(d) * 0.001); cost += rem; qty += rem / pr; }
  return cost / qty;
}
function checkLevels(a, d, e, sl, tp) {
  const L = d === "L";
  if (sl && (L ? sl >= e : sl <= e)) throw new Error("Stop loss должен быть " + (L ? "ниже" : "выше") + " цены входа");
  if (tp && (L ? tp <= e : tp >= e)) throw new Error("Take profit должен быть " + (L ? "выше" : "ниже") + " цены входа");
}
async function openPos(a, o, src) {
  const s = String(o.s || "").toUpperCase(), d = o.d === "S" ? "S" : "L", m = +o.m, l = Math.floor(+o.l);
  if (!mk.has(s) || !price(s)) throw new Error("Инструмент недоступен");
  if (!(m > 0)) throw new Error("Укажите маржу");
  if (!(l >= 1 && l <= mk.maxLev(s))) throw new Error("Плечо для " + s + " от 1 до " + mk.maxLev(s));
  const n = m * l, e = await fillPx(s, d, n), fee = n * cfg.FEE_TAKER;
  if (m + fee > avail(a)) throw new Error("Недостаточно свободной маржи");
  checkLevels(a, d, e, +o.sl || 0, +o.tp || 0);
  a.bal -= fee; a.fees = (a.fees || 0) + fee;
  const p = { fee0: fee, id: ++a.uid, s, d, e, m, l, sl: +o.sl || 0, tp: +o.tp || 0, be: +o.be || 0, bd: 0, lq: liq(e, d, l), t: Date.now(), src: src || "", sig: o.sig || 0 };
  a.pos.push(p); touch(a);
  evt(a, `Открыта позиция: ${d === "L" ? "Long" : "Short"} ${s} ×${l} по ${fmt(e)}`, "open");
  return p;
}
function placeLimit(a, o) {
  const s = String(o.s || "").toUpperCase(), d = o.d === "S" ? "S" : "L", m = +o.m, l = Math.floor(+o.l), e = +o.e, q = price(s);
  if (!mk.has(s) || !q) throw new Error("Инструмент недоступен");
  if (!(m > 0) || !(e > 0)) throw new Error("Укажите маржу и цену");
  if (!(l >= 1 && l <= mk.maxLev(s))) throw new Error("Плечо для " + s + " от 1 до " + mk.maxLev(s));
  if (d === "L" ? e >= q : e <= q) throw new Error("Лимитная цена должна быть " + (d === "L" ? "ниже" : "выше") + " рынка");
  if (m > avail(a)) throw new Error("Недостаточно свободной маржи");
  checkLevels(a, d, e, +o.sl || 0, +o.tp || 0);
  const ord = { id: ++a.uid, s, d, e, m, l, sl: +o.sl || 0, tp: +o.tp || 0, t: Date.now() };
  a.ord.push(ord); touch(a); return ord;
}
function closeCore(a, p, frac, why, exit) {
  const n = p.m * p.l * frac, pnl = n * (exit / p.e - 1) * dirOf(p.d), fee = n * cfg.FEE_TAKER, f0 = (p.fee0 || 0) * frac, net = pnl - fee - f0;
  a.bal += pnl - fee; a.fees = (a.fees || 0) + fee; p.fee0 = (p.fee0 || 0) - f0;
  a.his.unshift({ s: p.s, d: p.d, l: p.l, e: p.e, x: exit, p: net, why: frac < 0.999 && why === "Закрыто вручную" ? "Частичное закрытие" : why, t: Date.now(), sig: p.sig || 0, src: p.src || "" });
  if (a.his.length > 300) a.his.length = 300;
  if (frac >= 0.999) a.pos.splice(a.pos.indexOf(p), 1); else p.m *= 1 - frac;
  touch(a);
  evt(a, `${p.s}: ${why} · ${usd(net)}`, "close");
}
async function closePos(a, id, frac) {
  const p = a.pos.find((x) => x.id === +id); if (!p) throw new Error("Позиция не найдена");
  frac = Math.min(1, Math.max(0.01, +frac || 1));
  const exit = await fillPx(p.s, p.d === "L" ? "S" : "L", p.m * p.l * frac);
  if (!a.pos.includes(p)) return; // успел сработать стоп
  closeCore(a, p, frac, "Закрыто вручную", exit);
}
function modify(a, id, sl, tp) {
  const p = a.pos.find((x) => x.id === +id); if (!p) throw new Error("Позиция не найдена");
  const q = price(p.s), L = p.d === "L"; sl = +sl || 0; tp = +tp || 0;
  if (sl && (L ? sl >= q : sl <= q)) throw new Error("Stop loss по другую сторону от текущей цены");
  if (tp && (L ? tp <= q : tp >= q)) throw new Error("Take profit по другую сторону от текущей цены");
  p.sl = sl; p.tp = tp; touch(a);
}
function cancel(a, id) { const i = a.ord.findIndex((o) => o.id === +id); if (i < 0) throw new Error("Ордер не найден"); a.ord.splice(i, 1); touch(a); }

/* ---------- тик (раз в секунду) ---------- */
function tickAcc(a) {
  for (const o of a.ord.slice()) {
    const q = price(o.s); if (!q) continue;
    if ((o.d === "L" && q <= o.e) || (o.d === "S" && q >= o.e)) {
      const f0 = o.m * o.l * cfg.FEE_MAKER; a.ord.splice(a.ord.indexOf(o), 1); a.bal -= f0; a.fees = (a.fees || 0) + f0;
      a.pos.push({ ...o, fee0: f0, lq: liq(o.e, o.d, o.l), be: 0, bd: 0, t: Date.now(), src: "лимит" }); touch(a);
      evt(a, `Лимитный ордер исполнен: ${o.d === "L" ? "Long" : "Short"} ${o.s} по ${fmt(o.e)}`, "fill");
    }
  }
  for (const p of a.pos.slice()) {
    const q = price(p.s), k = mk.mark(p.s); if (!q) continue; const L = p.d === "L";
    if (L ? k <= p.lq : k >= p.lq) {
      a.bal -= p.m; a.pos.splice(a.pos.indexOf(p), 1);
      a.his.unshift({ s: p.s, d: p.d, l: p.l, e: p.e, x: p.lq, p: -(p.m + (p.fee0 || 0)), why: "Ликвидация", t: Date.now(), sig: p.sig || 0, src: p.src || "" }); touch(a);
      evt(a, `${p.s}: ликвидация, −$${p.m.toFixed(2)}`, "liq");
    } else if (p.sl && (L ? q <= p.sl : q >= p.sl)) closeCore(a, p, 1, "Stop loss", q * (1 - dirOf(p.d) * 0.0002));
    else if (p.tp && (L ? q >= p.tp : q <= p.tp)) closeCore(a, p, 1, "Take profit", q * (1 - dirOf(p.d) * 0.0002));
    else if (p.be && !p.bd && (L ? q >= p.be : q <= p.be)) { closeCore(a, p, 0.5, "Take profit 1", q * (1 - dirOf(p.d) * 0.0002)); p.sl = p.e; p.bd = 1; touch(a); evt(a, `${p.s}: стоп перенесён в безубыток`, "be"); }
  }
}
function fundTick() {
  const n = new Date(), slot = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate(), Math.floor(n.getUTCHours() / 8) * 8), since = n - slot;
  if (since > 90000) for (const s of mk.symbols().slice(0, 400)) SNAP[s] = mk.M[s].fr; // снимок ставки до расчёта
  if ((META.fund || 0) >= slot) return;
  META.fund = slot; R.set("rialto:meta", META);
  if (since > 15 * 60 * 1000) return; // после долгого простоя не списываем задним числом
  for (const a of ACC.values()) {
    let tot = 0;
    for (const p of a.pos) { const r = SNAP[p.s] != null ? SNAP[p.s] : mk.M[p.s].fr, f = p.m * p.l * r * dirOf(p.d); a.bal -= f; tot += f; }
    if (a.pos.length) { a.fundTotal = (a.fundTotal || 0) + tot; touch(a); evt(a, `Funding: ${usd(-tot)}`, "fund"); }
  }
}
function tick() { for (const a of ACC.values()) { try { tickAcc(a); } catch (e) { console.error("[engine] tick", a.id, e); } } fundTick(); }

/* ---------- сигналы ---------- */
function sizeFor(a, g) {
  const eq = equity(a), slp = Math.abs(g.e - g.sl) / g.e, lv = Math.max(1, Math.min(25, mk.maxLev(g.s), Math.floor(1 / (2 * slp + 0.005))));
  const risk = (eq * a.set.risk) / 100; let n = risk / slp, m = n / lv; const cap = Math.max(0, avail(a)) * 0.4;
  if (m > cap) { m = cap; n = m * lv; }
  return { lev: lv, m, n, risk: n * slp };
}
const visFor = (a, g) => a.set.on && a.set.strat[g.strat] && a.set.tf[g.tf] && g.score >= a.set.min;
async function openFromSignal(a, g, auto) {
  if (!g || g.late || (g.st !== "act" && g.st !== "tp1")) throw new Error("Сигнал потерял актуальность");
  const z = sizeFor(a, g); if (z.m < 10) throw new Error("Недостаточно свободной маржи");
  if (auto) {
    const day = a.his.filter((h) => h.t > Date.now() - 864e5).reduce((x, h) => x + h.p, 0);
    if (a.pos.filter((p) => p.src === "бот").length >= a.set.maxp || a.pos.some((p) => p.s === g.s) || day <= (-equity(a) * a.set.daily) / 100) return null;
  }
  const q = price(g.s), L = g.d === "L"; if (L ? q <= g.sl : q >= g.sl) throw new Error("Цена уже за уровнем стоп-лосса");
  return openPos(a, { s: g.s, d: g.d, m: z.m, l: z.lev, sl: g.sl, tp: g.tp2, be: g.tp1, sig: g.id }, auto ? "бот" : "сигнал");
}
function onSignal(g) {
  for (const a of ACC.values()) {
    if (!visFor(a, g)) continue;
    if (a.set.push && a.push.length) push.send(a, { title: `${g.d === "L" ? "Long" : "Short"} ${g.s} · ${g.score.toFixed(1)}/10`, body: `${g.tf} · вход ${fmt(g.e)} · SL ${fmt(g.sl)} · TP ${fmt(g.tp2)}`, tag: "sig-" + g.id, url: "/#signals" }, () => dirty.add(a.id));
    if (a.set.auto) openFromSignal(a, g, true).catch((e) => console.error("[auto]", a.id, e.message));
  }
}
const openedSet = (a) => new Set([...a.pos, ...a.ord, ...a.his].map((x) => x.sig).filter(Boolean));

/* ---------- настройки и аккаунт ---------- */
function setSettings(a, b) {
  const s = a.set, f = (v) => (v ? 1 : 0), cl = (v, lo, hi, d) => (isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  s.on = f(b.on); s.auto = f(b.auto); s.push = f(b.push); s.ptrade = f(b.ptrade !== undefined ? b.ptrade : s.ptrade);
  s.min = cl(b.min, 3, 10, s.min); s.risk = cl(b.risk, 0.25, 3, s.risk); s.maxp = Math.round(cl(b.maxp, 1, 8, s.maxp)); s.daily = cl(b.daily, 1, 15, s.daily);
  for (const k of Object.keys(s.strat)) if (b.strat && k in b.strat) s.strat[k] = f(b.strat[k]);
  for (const k of Object.keys(s.tf)) if (b.tf && k in b.tf) s.tf[k] = f(b.tf[k]);
  touch(a);
}
function reset(a, bal) {
  bal = Math.round(+bal); if (!(bal >= 10000 && bal <= 100000)) throw new Error("Баланс от 10 000 до 100 000");
  a.startBal = a.bal = bal; a.fees = 0; a.fundTotal = 0; a.pos = []; a.ord = []; a.his = []; a.chosen = true; EQH.set(a.id, [[Date.now(), bal]]); eqDirty.add(a.id); touch(a);
}
function changePw(a, oldPw, newPw) {
  if (!A.same(A.hashPw(oldPw, a.salt), a.hash)) throw new Error("Текущий пароль неверен");
  if (String(newPw).length < 8) throw new Error("Новый пароль: не менее 8 символов");
  a.salt = A.newSalt(); a.hash = A.hashPw(newPw, a.salt); touch(a);
}
function addPush(a, sub) { if (!sub || !sub.endpoint) throw new Error("Некорректная подписка"); a.push = a.push.filter((x) => x.endpoint !== sub.endpoint); a.push.push(sub); if (a.push.length > 5) a.push.shift(); touch(a); }
function delPush(a, ep) { a.push = a.push.filter((x) => x.endpoint !== ep); touch(a); }
function leaderboard() {
  return [...ACC.values()].map((a) => { const eq = equity(a), w = a.his.filter((h) => h.p > 0).length; return { name: a.name, eq, ret: (eq / a.startBal - 1) * 100, trades: a.his.length, wr: a.his.length ? (w / a.his.length) * 100 : 0, open: a.pos.length }; }).sort((x, y) => y.ret - x.ret);
}
module.exports = { init, get, login, pub, tick, equity, avail, openPos, placeLimit, closePos, modify, cancel, sizeFor, openFromSignal, onSignal, openedSet, setSettings, reset, changePw, addPush, delPush, leaderboard,
  eqHist: (id) => EQH.get(id) || [], takeChanged: () => { const c = [...changed]; changed.clear(); return c; }, setNotifier: (f) => { notifier = f; }, accounts: () => [...ACC.values()] };
