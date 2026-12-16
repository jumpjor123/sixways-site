/* Sixways funnel counter — the server half of assets/count.js.
 *
 * Dependency-free Node (>= 18). Run it on any host the site owner
 * controls, behind the site's own origin (e.g. reverse-proxied at
 * /api/) or on a counter subdomain.
 *
 *   POST /api/count?e=<event>            -> 204, increments today's bucket
 *        (funnel events visit/play/complete/store/test/shared/share
 *         plus the vitals bucket names inp_*, lcp_*, cls_* and the
 *         solve-time names win_* — see EVENTS)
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

// Solve-time capture (2026-12-05, web player only): one event per
// ranked win, fired by play/index.html at the moment the result is
// recorded. Free Play (shared-board plays included, at their size
// and tier): win_<size>_<tier>_<bucket>; Daily Race:
// win_daily_<bucket>. Buckets are the game's own elapsed clock in
// seconds — lt60 / 60to120 / 120to300 / 300to600 / gt600 — so the
// beacon carries a bucket name and nothing else: never a board,
// never a time value, never an identifier. Unranked boards (the
// guided starter, all-links-floor and fallback boards) and daily
// replays fire nothing. Built programmatically so the 65 names
// cannot drift by a typo; worker.js and server.js build the
// identical list.
//
// The "complete" and "share" events (2026-12-16, conversion
// instrumentation) sit in the plain EVENTS list below: "complete"
// counts every board completion in the web player (ranked or
// unranked, once per board, at the moment the result is recorded;
// daily replays and restored boards fire nothing), and "share"
// counts a click on either share control — the click itself,
// never whether the share sheet completed. "shared" remains the
// inbound side (a landing that dealt a shared board).
//
// The "c1_*" events (STAGED on branch c1-winscreen-prompt, not yet
// live) are the C1 win-screen-prompt experiment's arm-tagged twins
// of play / show / store / share — see C1-STAGING.md.
const WIN_BUCKETS = ["lt60", "60to120", "120to300", "300to600", "gt600"];
const WIN_EVENTS = [];
[36, 60, 90].forEach(function (n) {
  ["easy", "medium", "hard", "expert"].forEach(function (d) {
    WIN_BUCKETS.forEach(function (b) {
      WIN_EVENTS.push("win_" + n + "_" + d + "_" + b);
    });
  });
});
WIN_BUCKETS.forEach(function (b) { WIN_EVENTS.push("win_daily_" + b); });

const EVENTS = ["visit", "play", "complete", "store", "test", "shared", "share",
  // C1 experiment (STAGED on branch c1-winscreen-prompt, NOT LIVE):
  // arm-tagged twins of play / win-card exposure / store / share.
  // The arm ("c" control | "t" treatment) is a persistent on-device
  // flag; only its suffix rides the beacon, as an aggregate count —
  // the same event-name-only privacy contract as every other name.
  "c1_play_c", "c1_play_t", "c1_show_c", "c1_show_t",
  "c1_store_c", "c1_store_t", "c1_share_c", "c1_share_t",
  // Field performance vitals (2026-12-05, assets/vitals.js): one
  // event per metric per rating bucket; the beacon carries the
  // bucketed event name and nothing else (never the metric value).
  "inp_good", "inp_mid", "inp_poor",
  "lcp_good", "lcp_mid", "lcp_poor",
  "cls_good", "cls_mid", "cls_poor"].concat(WIN_EVENTS);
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
