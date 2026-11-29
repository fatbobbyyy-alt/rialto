"use strict";
const e = process.env;
const num = (v, d) => (v !== undefined && v !== "" && !isNaN(+v) ? +v : d);
module.exports = {
  PORT: num(e.PORT, 3000),
  PROD: e.NODE_ENV === "production" || !!e.RENDER,
  SECRET: e.SESSION_SECRET || "dev-secret-change-me-please",
  REDIS_URL: (e.UPSTASH_REDIS_REST_URL || "").replace(/\/$/, ""),
  REDIS_TOKEN: e.UPSTASH_REDIS_REST_TOKEN || "",
  ACCOUNTS: e.ACCOUNTS || "demo:demo12345",
  RESET_PASSWORDS: e.RESET_PASSWORDS === "1",
  VAPID_PUBLIC: e.VAPID_PUBLIC_KEY || "",
  VAPID_PRIVATE: e.VAPID_PRIVATE_KEY || "",
  VAPID_SUBJECT: e.VAPID_SUBJECT || "mailto:admin@example.com",
  PROVIDER: (e.DATA_PROVIDER || "auto").toLowerCase(),
  FEE_TAKER: num(e.FEE_TAKER, 0.0005),
  FEE_MAKER: num(e.FEE_MAKER, 0.0002),
  UNIVERSE: num(e.BOT_UNIVERSE, 30),
};
