/* Sixways funnel counter — the server half of assets/count.js.
 *
 * Dependency-free Node (>= 18). Run it on any host the site owner
 * controls, behind the site's own origin (e.g. reverse-proxied at
 * /api/) or on a counter subdomain.
 *
 *   POST /api/count?e=<event>            -> 204, increments today's bucket
 *        (funnel events visit/play/store/test/shared plus the vitals
 *         bucket names inp_*, lcp_*, cls_* — see EVENTS)
 *   GET  /api/counts                     -> JSON, last 30 days + totals
 *
 * Privacy contract:
 *   - stores ONLY daily aggregate counts per event name;
 *   - never reads, logs or stores IP addresses, user agents, referrers
 *     or any other request metadata — the event name in the query
 *     string is the only input ever looked at;
 *   - sets no cookies; keeps no per-visitor state of any kind.
 *
 * Counts live in counts.json next to this file (override with the
 * COUNTS_FILE env var). Format:
 *   { "2026-11-30": { "visit": 12, "play": 5, "inp_good": 3 }, ... }
 * Days are UTC.
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const EVENTS = ["visit", "play", "store", "test", "shared",
  // Field performance vitals (2026-12-05, assets/vitals.js): one
  // event per metric per rating bucket; the beacon carries the
  // bucketed event name and nothing else (never the metric value).
  "inp_good", "inp_mid", "inp_poor",
  "lcp_good", "lcp_mid", "lcp_poor",
  "cls_good", "cls_mid", "cls_poor"];
const FILE = process.env.COUNTS_FILE || path.join(__dirname, "counts.json");
const PORT = process.env.PORT || 8787;
const READ_ORIGIN = process.env.READ_ORIGIN || "https://sixways.app";

let counts = {};
try {
  counts = JSON.parse(fs.readFileSync(FILE, "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
}

let writeChain = Promise.resolve();
function persist() {
  writeChain = writeChain.then(async () => {
    const tmp = FILE + ".tmp";
    await fs.promises.writeFile(tmp, JSON.stringify(counts, null, 1));
    await fs.promises.rename(tmp, FILE);
  });
  return writeChain;
}

function today() {
  return new Date().toISOString().slice(0, 10); // UTC YYYY-MM-DD
}

function last30() {
  const days = [];
  const now = new Date();
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    const key = d.toISOString().slice(0, 10);
    const c = counts[key] || {};
    const row = { date: key };
    EVENTS.forEach((e) => { row[e] = c[e] || 0; });
    days.push(row);
  }
  const totals = {};
  EVENTS.forEach((e) => { totals[e] = 0; });
  days.forEach((d) => { EVENTS.forEach((e) => { totals[e] += d[e]; }); });
  return { days, totals };
}

const server = http.createServer((req, res) => {
  // Deliberately nothing from req.headers / req.socket is ever read:
  // the event name in the URL is the only input this service takes.
  let url;
  try { url = new URL(req.url, "http://counter.invalid"); }
  catch (e) { res.writeHead(400); res.end(); return; }

  if (url.pathname === "/api/count" && (req.method === "POST" || req.method === "GET")) {
    const event = url.searchParams.get("e");
    if (!EVENTS.includes(event)) { res.writeHead(400); res.end(); return; }
    const day = today();
    if (!counts[day]) counts[day] = {};
    counts[day][event] = (counts[day][event] || 0) + 1;
    persist().catch(() => { /* a lost write loses one count, nothing more */ });
    res.writeHead(204);
    res.end();
    return;
  }

  if (url.pathname === "/api/counts" && req.method === "GET") {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": READ_ORIGIN
    });
    res.end(JSON.stringify(last30()));
    return;
  }

  res.writeHead(404);
  res.end();
});

server.listen(PORT, () => {
  console.log("sixways counter listening on :" + PORT + " (counts file: " + FILE + ")");
});
