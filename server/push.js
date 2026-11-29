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
  if (!wp || !a.push || !a.push.length) return;
  const body = JSON.stringify(payload);
  for (const sub of a.push.slice()) {
    try { await wp.sendNotification(sub, body, { TTL: 3600, urgency: "high" }); }
    catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) { a.push = a.push.filter((x) => x.endpoint !== sub.endpoint); if (onGone) onGone(a); }
      else console.error("[push]", e.statusCode || e.message);
    }
  }
}
module.exports = { enabled, send, publicKey: cfg.VAPID_PUBLIC };
