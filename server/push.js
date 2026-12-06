"use strict";
const cfg = require("./config");
let wp = null;
try {
  wp = require("web-push");
  if (cfg.VAPID_PUBLIC && cfg.VAPID_PRIVATE) wp.setVapidDetails(cfg.VAPID_SUBJECT, cfg.VAPID_PUBLIC, cfg.VAPID_PRIVATE);
  else { wp = null; console.warn("[push] VAPID-ключи не заданы: push отключены"); }
} catch (e) { wp = null; }
const enabled = () => !!wp;
async function send(a, payload, onGone) {
  const r = { sent: 0, failed: 0, errors: [] };
  if (!wp) { r.errors.push("на сервере не заданы VAPID-ключи"); return r; }
  if (!a.push || !a.push.length) { r.errors.push("нет подключённых устройств"); return r; }
  const body = JSON.stringify(payload);
  for (const sub of a.push.slice()) {
    try { await wp.sendNotification(sub, body, { TTL: 3600, urgency: "high" }); r.sent++; }
    catch (e) {
      r.failed++; r.errors.push(((e.statusCode || "") + " " + String(e.body || e.message || "")).trim().slice(0, 140));
      if (e.statusCode === 404 || e.statusCode === 410) { a.push = a.push.filter((x) => x.endpoint !== sub.endpoint); if (onGone) onGone(a); }
      else console.error("[push]", e.statusCode || e.message, String(e.body || "").slice(0, 200));
    }
  }
  return r;
}
module.exports = { enabled, send, publicKey: cfg.VAPID_PUBLIC };
