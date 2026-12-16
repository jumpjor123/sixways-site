/* Sixways funnel counter — Cloudflare Worker variant.
 *
 * Same API and privacy contract as server.js:
 *   POST /api/count?e=<event>                -> 204, increments today's bucket
 *        (events: the funnel names below plus the vitals bucket names
 *         inp_*, lcp_*, cls_* and the solve-time names win_* — see EVENTS)
 *   GET  /api/counts?k=<key>             -> JSON, last 30 days + totals
 *        (requires the COUNTS_KEY secret; without it the route is 404)
 *
 * Storage: a Workers KV namespace bound as COUNTS, one key per UTC day
 * ("2026-11-30") holding { "visit": n, "play": n, "store": n, "test": n, "shared": n, ... }.
 * The "shared" event (2026-11-30, share-link launch) counts a landing
 * that dealt a shared board — the event name and nothing else: never
 * which code, never any identifier.
 * The "win_*" events (2026-12-05, solve-time capture) count a ranked
 * win in the WEB player only, bucketed by the game's own elapsed
 * clock — the event name and nothing else: never which board, never
 * the time itself. The native apps send nothing, as before.
 * The "complete" event (2026-12-16, conversion instrumentation)
 * counts EVERY board completion in the web player — ranked or
 * unranked (guided starter, all-links floor, fallback boards) —
 * once per board, at the moment the result is recorded; daily
 * replays and restored boards fire nothing. The "share" event
 * (same date) counts a click on either share control (win-card
 * "Share Result", menu "Share This Puzzle") — the click itself,
 * never whether the share sheet completed; "shared" remains the
 * inbound side (a landing that dealt a shared board).
 * The "c1_*" events (STAGED on branch c1-winscreen-prompt, not yet
 * live) are the C1 win-screen-prompt experiment's arm-tagged twins
 * of play / show / store / share — see C1-STAGING.md.
 * The worker never reads or stores IPs, user agents or referrers.
 *
 * Deploy sketch (see README.md): create a KV namespace, bind it as
 * COUNTS, and route this worker on sixways.app/api/* (needs the zone
 * on Cloudflare) — or put it on a subdomain and set
 * window.SIXWAYS_COUNT_ENDPOINT before assets/count.js loads.
 */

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
  // event per metric per rating bucket — the beacon carries the
  // bucketed event name and nothing else (never the metric value).
  "inp_good", "inp_mid", "inp_poor",
  "lcp_good", "lcp_mid", "lcp_poor",
  "cls_good", "cls_mid", "cls_poor"].concat(WIN_EVENTS);
const READ_ORIGIN = "https://sixways.app";

function today() {
  return new Date().toISOString().slice(0, 10);
}

function blank() {
  const b = {};
  EVENTS.forEach((e) => { b[e] = 0; });
  return b;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/count" &&
        (request.method === "POST" || request.method === "GET")) {
      const event = url.searchParams.get("e");
      if (!EVENTS.includes(event)) return new Response(null, { status: 400 });
      const day = today();
      const current = (await env.COUNTS.get(day, "json")) || blank();
      // (… || 0): a bucket written before a new event existed has
      // no key for it — undefined + 1 would store NaN/null.
      current[event] = (current[event] || 0) + 1;
      ctx.waitUntil(env.COUNTS.put(day, JSON.stringify(current)));
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/api/counts" && request.method === "GET" &&
        env.COUNTS_KEY && url.searchParams.get("k") === env.COUNTS_KEY) {
      const days = [];
      const now = new Date();
      for (let i = 29; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
        const key = d.toISOString().slice(0, 10);
        const c = (await env.COUNTS.get(key, "json")) || blank();
        const row = { date: key };
        EVENTS.forEach((e) => { row[e] = c[e] || 0; });
        days.push(row);
      }
      const totals = blank();
      days.forEach((d) => EVENTS.forEach((e) => { totals[e] += d[e]; }));
      return new Response(JSON.stringify({ days, totals }), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": READ_ORIGIN
        }
      });
    }

    return new Response(null, { status: 404 });
  }
};
