"use strict";
// Данные вкладки «Анализ» и «Новости»: всё реальное, источники указаны в README.
const mk = require("./market");
const sg = require("./signals");
const { getJSON, getText, sleep } = require("./util");

const C = new Map();
async function cache(k, ms, fn) { const c = C.get(k); if (c && Date.now() - c.ts < ms) return c.v; try { const v = await fn(); C.set(k, { v, ts: Date.now() }); return v; } catch (e) { if (c) return c.v; throw e; } }
const safe = async (fn) => { try { return await fn(); } catch { return null; } };

/* ---------- аналитика ---------- */
async function bundle() {
  return cache("an", 60000, async () => {
    const u = mk.universe(30), out = { t: Date.now(), prov: mk.provider() };
    out.fng = await safe(() => cache("fng", 1800000, async () => { const r = await getJSON("https://api.alternative.me/fng/?limit=1"); return { v: +r.data[0].value, txt: r.data[0].value_classification }; }));
    out.dom = await safe(() => cache("dom", 600000, async () => { const r = await getJSON("https://api.coingecko.com/api/v3/global"); return +r.data.market_cap_percentage.btc; }));
    // ликвидации за 24ч (только Binance)
    const since = Date.now() - 864e5, L = mk.LIQ.filter((x) => x.t > since);
    out.liq = { L: L.filter((x) => x.side === "L").reduce((a, x) => a + x.usd, 0), S: L.filter((x) => x.side === "S").reduce((a, x) => a + x.usd, 0), n: L.length, top: L.slice().sort((a, b) => b.usd - a.usd).slice(0, 6).map((x) => ({ s: x.s, side: x.side, usd: Math.round(x.usd), t: x.t })), ok: mk.provider() !== "bybit" };
    out.oi = await safe(() => mk.oiHist("BTC"));
    // скринер, ATR, корреляции из кэша часовых свечей
    const rows = [], atr = [];
    for (const s of u) {
      const a = mk.cached(s, "1h"); if (!a || a.length < 60) continue;
      const I = sg.indi(a), n = a.length - 2, e = mk.M[s];
      rows.push({ s, p: e.p, c: e.o ? (e.p / e.o - 1) * 100 : 0, qv: e.qv, fr: e.fr, rsi: I.rsi[n] });
      atr.push({ s, v: (I.atr[n] / a[n].c) * 100 });
    }
    out.scr = rows; out.atr = atr.sort((x, y) => y.v - x.v).slice(0, 7);
    const cs = u.slice(0, 7), R = cs.map((s) => { const a = mk.cached(s, "1h"); if (!a || a.length < 170) return null; const x = a.slice(-169, -1).map((c) => c.c); return x.slice(1).map((v, i) => Math.log(v / x[i])); });
    if (R.every(Boolean)) {
      const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
      const corr = (x, y) => { const mx = mean(x), my = mean(y); let sxy = 0, sx = 0, sy = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; } return sxy / Math.sqrt(sx * sy || 1); };
      out.corr = { s: cs, m: R.map((x) => R.map((y) => +corr(x, y).toFixed(2))) };
    }
    // профиль объёма BTC
    const b = mk.cached("BTC", "1h");
    if (b && b.length > 100) {
      const w = b.slice(-200), lo = Math.min(...w.map((x) => x.l)), hi = Math.max(...w.map((x) => x.h)), N = 32, bins = Array(N).fill(0);
      for (const x of w) { const i = Math.min(N - 1, Math.floor(((x.h + x.l) / 2 - lo) / (hi - lo) * N)); bins[i] += x.v; }
      out.vp = { lo, hi, bins, poc: bins.indexOf(Math.max(...bins)) };
    }
    out.ls = [];
    for (const s of u.slice(0, 8)) { const r = await safe(() => mk.lsRatio(s)); if (r) out.ls.push({ s, long: r.long, short: r.short }); }
    return out;
  });
}
// Сезонность BTC: средняя часовая доходность по дням недели и часам UTC (до 1500 часовых свечей)
async function seasonality() {
  return cache("sea", 3600000, async () => {
    const a = await mk.klines("BTC", "1h", 1500, 3600000), sum = Array.from({ length: 7 }, () => Array(24).fill(0)), cnt = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const c of a.slice(0, -1)) { const d = new Date(c.t), wd = (d.getUTCDay() + 6) % 7, h = d.getUTCHours(); sum[wd][h] += (c.c / c.o - 1) * 100; cnt[wd][h]++; }
    const m = sum.map((r, i) => r.map((v, j) => (cnt[i][j] ? v / cnt[i][j] : 0)));
    return { m, max: Math.max(...m.flat().map(Math.abs)) || 1, n: a.length };
  });
}

/* ---------- новости ---------- */
const FEEDS = [["CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"], ["Cointelegraph", "https://cointelegraph.com/rss"], ["Decrypt", "https://decrypt.co/feed"], ["The Block", "https://www.theblock.co/rss.xml"]];
const dec = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const strip = (s) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
function parseRSS(xml, src) {
  const items = [], re = /<item[\s>][\s\S]*?<\/item>/g; let m;
  while ((m = re.exec(xml)) && items.length < 20) {
    const x = m[0], g = (t) => { const r = new RegExp("<" + t + "[^>]*>([\\s\\S]*?)</" + t + ">", "i").exec(x); return r ? r[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : ""; };
    const img = (/<media:content[^>]*url="([^"]+)"/i.exec(x) || /<media:thumbnail[^>]*url="([^"]+)"/i.exec(x) || /<enclosure[^>]*url="([^"]+)"[^>]*type="image/i.exec(x) || /<img[^>]*src="([^"]+)"/i.exec(x) || [])[1] || "";
    items.push({ title: dec(strip(g("title"))), link: g("link"), t: Date.parse(g("pubDate")) || Date.now(), desc: dec(strip(g("description") || g("content:encoded"))).slice(0, 240), img, src });
  }
  return items;
}
const BULL = /approv|surge|rall(y|ies)|record high|inflow|adopt|partnership|launch|upgrade|bullish|soar|jump|breakout|accumulat|rate cut|all-time high|gains?\b/gi;
const BEAR = /hack|exploit|\bban(s|ned)?\b|lawsuit|sues?\b|crash|plunge|outflow|liquidat|delay|reject|scam|fraud|bearish|sell-?off|drops?\b|tumbles?|slump|investigation|collapse|bankrupt/gi;
const ASSET = { BTC: /\bbitcoin\b|\bbtc\b/i, ETH: /\bether(eum)?\b|\beth\b/i, SOL: /\bsolana\b|\bsol\b/i, BNB: /\bbnb\b|binance coin/i, XRP: /\bxrp\b|ripple/i, DOGE: /\bdoge(coin)?\b/i, ADA: /cardano|\bada\b/i, AVAX: /avalanche|\bavax\b/i, LINK: /chainlink/i, TON: /toncoin|\bton\b/i, ARB: /arbitrum/i, SUI: /\bsui\b/i, INJ: /injective/i, DOT: /polkadot/i, LTC: /litecoin/i };
function tag(n) {
  const t = n.title + " " + n.desc, b = (t.match(BULL) || []).length, r = (t.match(BEAR) || []).length;
  n.tone = b > r ? "bull" : r > b ? "bear" : "neutral";
  n.assets = Object.keys(ASSET).filter((k) => ASSET[k].test(t) && mk.has(k)).slice(0, 4);
  return n;
}
async function news() {
  return cache("news", 300000, async () => {
    const all = [];
    await Promise.all(FEEDS.map(([src, url]) => safe(async () => { all.push(...parseRSS(await getText(url, { timeout: 8000 }), src)); })));
    const seen = new Set();
    return all.filter((n) => n.title && !seen.has(n.title) && seen.add(n.title)).sort((a, b) => b.t - a.t).slice(0, 24).map(tag);
  });
}
async function calendar() {
  return cache("cal", 1800000, async () => {
    const rows = [];
    for (const f of ["thisweek", "nextweek"]) { const r = await safe(() => getJSON(`https://nfs.faireconomy.media/ff_calendar_${f}.json`)); if (Array.isArray(r)) rows.push(...r); await sleep(200); }
    return rows.filter((x) => x.country === "USD" && (x.impact === "High" || x.impact === "Medium")).map((x) => ({ title: x.title, t: Date.parse(x.date), impact: x.impact, fc: x.forecast, pv: x.previous })).filter((x) => x.t > Date.now() - 36e5).sort((a, b) => a.t - b.t).slice(0, 8);
  });
}
// Относительная сила монет к BTC за 1ч / 4ч / 24ч / 7д (по кэшу часовых свечей топ-инструментов)
function rs() {
  const ret = (a, k) => (a.length > k + 1 ? (a[a.length - 2].c / a[a.length - 2 - k].c - 1) * 100 : null);
  const b = mk.cached("BTC", "1h"); if (!b) return [];
  const W = [1, 4, 24, 168], bb = W.map((k) => ret(b, k)), rows = [];
  for (const s of mk.universe()) {
    if (s === "BTC") continue; const a = mk.cached(s, "1h"); if (!a) continue;
    const v = W.map((k, i) => { const r = ret(a, k); return r == null || bb[i] == null ? null : +(r - bb[i]).toFixed(2); });
    if (v.every((x) => x != null)) rows.push({ s, v });
  }
  return rows;
}
module.exports = { bundle, seasonality, news, calendar, rs };
