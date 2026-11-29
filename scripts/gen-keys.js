// Генерация VAPID-ключей для push и секрета сессий. Запуск: node scripts/gen-keys.js (зависимости не нужны).
const crypto = require("crypto");
const ecdh = crypto.createECDH("prime256v1");
ecdh.generateKeys();
const b64 = (b) => Buffer.from(b).toString("base64url");
console.log("VAPID_PUBLIC_KEY=" + b64(ecdh.getPublicKey()));
console.log("VAPID_PRIVATE_KEY=" + b64(ecdh.getPrivateKey()));
console.log("SESSION_SECRET=" + crypto.randomBytes(48).toString("base64url"));
