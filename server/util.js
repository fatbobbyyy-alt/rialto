"use strict";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function req(url, { timeout = 9000, headers, text } = {}) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), timeout);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { "user-agent": "Mozilla/5.0 Rialto", accept: "application/json,text/xml,*/*", ...headers } });
    if (!r.ok) { const e = new Error("HTTP " + r.status + " " + url.split("?")[0]); e.status = r.status; throw e; }
    return text ? await r.text() : await r.json();
  } finally { clearTimeout(t); }
}
const getJSON = (u, o) => req(u, o);
const getText = (u, o) => req(u, { ...o, text: true });
module.exports = { sleep, getJSON, getText };
