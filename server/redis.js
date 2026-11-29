"use strict";
// Минимальный клиент Upstash Redis по REST. Без переменных окружения работает в памяти (данные пропадут при перезапуске).
const { REDIS_URL, REDIS_TOKEN } = require("./config");
const ok = !!(REDIS_URL && REDIS_TOKEN);
const mem = new Map();
if (!ok) console.warn("[redis] UPSTASH_* не заданы: данные хранятся только в памяти и пропадут при перезапуске");
async function cmd(...a) {
  const r = await fetch(REDIS_URL, { method: "POST", headers: { Authorization: "Bearer " + REDIS_TOKEN, "content-type": "application/json" }, body: JSON.stringify(a) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
async function get(k) {
  if (!ok) return mem.has(k) ? JSON.parse(mem.get(k)) : null;
  try { const v = await cmd("GET", k); return v ? JSON.parse(v) : null; } catch (e) { console.error("[redis] get", k, e.message); return null; }
}
async function set(k, v) {
  const s = JSON.stringify(v);
  if (!ok) { mem.set(k, s); return; }
  try { await cmd("SET", k, s); } catch (e) { console.error("[redis] set", k, e.message); }
}
module.exports = { get, set, ok };
