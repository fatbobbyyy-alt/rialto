"use strict";
const crypto = require("crypto");
const { SECRET, PROD } = require("./config");
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString("hex");
const newSalt = () => crypto.randomBytes(16).toString("hex");
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const mac = (b) => crypto.createHmac("sha256", SECRET).update(b).digest("base64url");
function sign(p) { const b = Buffer.from(JSON.stringify(p)).toString("base64url"); return b + "." + mac(b); }
function verify(t) {
  if (!t) return null;
  const [b, s] = String(t).split(".");
  if (!b || !s || !same(mac(b), s)) return null;
  try { const p = JSON.parse(Buffer.from(b, "base64url")); return p.exp > Date.now() ? p : null; } catch { return null; }
}
function cookies(h) {
  const o = {};
  for (const c of String(h || "").split(";")) { const i = c.indexOf("="); if (i > 0) o[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim()); }
  return o;
}
const cookieSet = (t) => `rialto=${encodeURIComponent(t)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${PROD ? "; Secure" : ""}`;
const cookieClear = () => `rialto=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${PROD ? "; Secure" : ""}`;
const tries = new Map();
function throttle(ip) {
  const n = Date.now(), a = (tries.get(ip) || []).filter((t) => n - t < 60000);
  if (a.length >= 8) return false;
  a.push(n); tries.set(ip, a); return true;
}
module.exports = { hashPw, newSalt, same, sign, verify, cookies, cookieSet, cookieClear, throttle };
