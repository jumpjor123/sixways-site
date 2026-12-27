/* Sixways funnel counter — Cloudflare Worker variant.
 *
 * Same API and privacy contract as server.js:
 *   POST /api/count?e=<event>                -> 204, increments today's bucket
 *        (events: the funnel names below plus the vitals bucket names
 *         inp_*, lcp_*, cls_* and the solve-time names win_* — see EVENTS)
 *   GET  /api/counts?k=<key>             -> JSON, last 30 days + totals
 *        (requires the COUNTS_KEY secret; without it the route is 404)
 *
 * Storage (2026-12-19 race fix): D1, bound as DB, one row per
 * (UTC day, event), incremented with a single atomic upsert. The
 * original design stored the whole day as one KV object and did
 * read-increment-write in the Worker, so simultaneous beacons
 * overwrote each other — Cloudflare's edge log showed 94/86/99
 * beacon requests on 17-19 Dec against 47/51/59 recorded events,
 * and experiment C1, which fires an arm-tagged twin in the same
 * instant as every play/complete, came out unreadable. SQLite
 * serializes writers, so the increment now happens inside the
 * database and cannot be lost to a concurrent beacon.
 * Historical KV days stay exactly where they are. Nothing writes
 * KV any more, so the read path simply SUMS the KV object and the
 * D1 rows for each day: pre-fix days read as they always did, the
 * cutover day is its frozen KV snapshot plus everything since, and
 * later days are D1 alone. (Cutover isn't instant: an old
 * invocation can land a waitUntil KV write just after the deploy,
 * and KV needs a minute to converge, so the cutover day's KV half
 * is part of the legacy floor rather than a settled baseline the
 * moment the deploy returns.) No migration, no double count, and the
 * /api/counts shape doesn't change. Pre-fix figures are FLOORS —
 * roughly 40% of beacons were lost on 17-19 Dec, less before C1
 * started firing twins on 16 Dec.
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
 * The C1 events are the win-screen-prompt experiment's arm-tagged
 * twins of play / show / store / share, plus a dismissal count.
 * The live run is "c1v2_*" (2026-12-20 copy restart); "c1_*" and
 * "c1r_*" are earlier runs, archived by disuse.
 * The worker never reads or stores IPs, user agents or referrers.
 * Writes are POST-only and, when a browser labels the request, the
 * label has to say sixways.app: an Origin or Sec-Fetch-Site that
 * names another site gets a 403 and records nothing. Those two
 * headers are compared and discarded — never logged, never stored,
 * and neither one says anything about a visitor. Be honest about
 * the bound, though: this stops another site from inflating the
 * counts with an image tag or a cross-site fetch, and it does
 * nothing against someone scripting POSTs directly, because an
 * unauthenticated beacon endpoint can't tell that traffic from a
 * browser's. A real rate limit belongs in a Cloudflare rule in
 * front of /api/count, and it needs a privacy-wording decision
 * first, since edge rate limiting keys on the IP address this
 * counter promises not to use.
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


// Coarse source attribution (2026-12-19): assets/count.js derives
// ONE of these buckets on-device from a ?src= tag or
// document.referrer's hostname, then discards the referrer. The
// beacon still carries only an event name — never a URL, never an
// identifier. src_<page>_<bucket> twins the arrival events
// (visit / playpage / test / shared) so "did Reddit send players,
// or just homepage visits?" is answerable in aggregate.
const SRC_BUCKETS = ["reddit", "youtube", "instagram", "x", "search",
  "direct", "share", "other"];
const SRC_EVENTS = [];
["visit", "playpage", "test", "shared"].forEach(function (p) {
  SRC_BUCKETS.forEach(function (b) { SRC_EVENTS.push("src_" + p + "_" + b); });
});

// Coarse game-start counts (2026-12-28): one event per Free Play
// start, named play_<size>_<tier> for 36/60/90 × easy/medium/hard/
// expert. Daily Race starts stay on the existing play_daily name.
// The beacon still carries only the event name — never a board,
// never a time, never an identifier. Built programmatically so the
// 12 names cannot drift by a typo; worker.js and server.js build
// the identical list.
const START_SIZES = [36, 60, 90];
const START_DIFFS = ["easy", "medium", "hard", "expert"];
const START_EVENTS = [];
START_SIZES.forEach(function (n) {
  START_DIFFS.forEach(function (d) {
    START_EVENTS.push("play_" + n + "_" + d);
  });
});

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
  "cls_good", "cls_mid", "cls_poor",
  // 2026-12-19 (race fix + attribution + C1 restart):
  // playpage = a /play page load (arrivals were invisible before);
  // play_daily = a Daily Race start (twin of play, same call sites);
  // store_* = which destination a store click went to (twin of
  // store); player_new / player_returning = one per browser per
  // day on /play, from an on-device last-visit date the server
  // never sees (devices, not people; same-day reloads fire
  // neither); test_beacon = our own verification fires, kept in
  // the allowlist so a proof never has to pollute a real event.
  "playpage", "play_daily",
  "store_apple", "store_google", "store_tester",
  "player_new", "player_returning", "test_beacon",
  // C1 RESTART (c1r_*): the original c1_* run (16-19 Dec) is
  // unreadable — the counter race ate roughly half its beacons
  // (9 treatment plays, 0 control, against 47 recorded plays).
  // The restart gets a fresh event namespace AND a fresh arm roll
  // (sixways.c1r.arm), so pre-fix data cannot contaminate the
  // readout by any date arithmetic; c1_* stays in place, archived
  // by disuse. c1r_dismiss_t is new: the dismissal the first run
  // could only estimate. A dismissal from the first run still
  // counts — "Not now" was permanent, and the restart honors it.
  "c1r_play_c", "c1r_play_t", "c1r_show_c", "c1r_show_t",
  "c1r_store_c", "c1r_store_t", "c1r_share_c", "c1r_share_t",
  "c1r_dismiss_t",
  // C1 RESTART v2 (2026-12-20, c1v2_*): the treatment copy
  // changed — the old prompt claimed "this board saved", which
  // wasn't true, since a won free board clears its session — so
  // the experiment starts over instead of mixing two prompts into
  // one readout. Fresh namespace (dismissal included) and a fresh
  // arm roll (sixways.c1v2.arm), so returning players re-randomize
  // and no earlier run can leak in by date arithmetic. c1_* and
  // c1r_* stay in place, archived by disuse. The dismissal KEY on
  // the device still doesn't change: dismissal was promised as
  // permanent, and a copy restart isn't a reason to re-nag anyone.
  "c1v2_play_c", "c1v2_play_t", "c1v2_show_c", "c1v2_show_t",
  "c1v2_store_c", "c1v2_store_t", "c1v2_share_c", "c1v2_share_t",
  "c1v2_dismiss_t"].concat(WIN_EVENTS, SRC_EVENTS, START_EVENTS);
const READ_ORIGIN = "https://sixways.app";

/* True only when the browser itself labels the beacon as coming
 * from somewhere else. A missing label passes, because our own
 * verification beacons and any browser that sends neither header
 * shouldn't be dropped on suspicion — the event allowlist is the
 * gate that always applies.
 *
 * Origin decides on its own when it's present, and Sec-Fetch-Site
 * only fills in behind it. Checking both would break the
 * documented off-origin deployment: a counter on workers.dev gets
 * an honest Origin of sixways.app together with Sec-Fetch-Site:
 * cross-site, because the two names share no registrable domain.
 * Origin is a forbidden header, so a page on another site can't
 * forge it in a browser; Sec-Fetch-Site adds nothing once it's
 * there. The site's own origin is allowed alongside the request's
 * for that same deployment, and www alongside both. */
function beaconIsCrossSite(request, url) {
  const origin = request.headers.get("Origin");
  if (origin) {
    return origin !== url.origin && origin !== READ_ORIGIN &&
      origin !== "https://www.sixways.app";
  }
  return request.headers.get("Sec-Fetch-Site") === "cross-site";
}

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

    if (url.pathname === "/api/count") {
      // Every shipped client POSTs (fetch in count.js, fetch or
      // sendBeacon in vitals.js). Accepting GET only bought an
      // image tag on someone else's page the power to count.
      if (request.method !== "POST") return new Response(null, { status: 405 });
      if (beaconIsCrossSite(request, url)) return new Response(null, { status: 403 });
      const event = url.searchParams.get("e");
      if (!EVENTS.includes(event)) return new Response(null, { status: 400 });
      // One atomic statement. Awaiting it (rather than waitUntil)
      // is deliberate: a 204 now means the count landed, which is
      // what lets a concurrency proof mean anything. A D1 failure
      // answers 500 instead of lying with a 204; the beacon client
      // swallows either way.
      try {
        await env.DB.prepare(
          "INSERT INTO counts (day, event, n) VALUES (?, ?, 1) " +
          "ON CONFLICT(day, event) DO UPDATE SET n = n + 1"
        ).bind(today(), event).run();
      } catch (err) {
        // Observable in Workers logs, with no request metadata.
        // No retry: an increment whose commit status is unknown
        // could double-count, and a dropped beacon is the cheaper
        // error here.
        console.error("counter D1 write failed:", err && err.message);
        return new Response(null, { status: 500 });
      }
      return new Response(null, { status: 204 });
    }

    if (url.pathname === "/api/counts" && request.method === "GET" &&
        env.COUNTS_KEY && url.searchParams.get("k") === env.COUNTS_KEY) {
      const now = new Date();
      const keys = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
        keys.push(d.toISOString().slice(0, 10));
      }
      // KV holds the frozen pre-fix history; D1 holds everything
      // since the cutover. Nothing writes KV any more, so summing
      // the two is exact for every day, cutover day included.
      const kvDays = await Promise.all(
        keys.map((k) => env.COUNTS.get(k, "json"))
      );
      const d1 = await env.DB.prepare(
        "SELECT day, event, n FROM counts WHERE day >= ? AND day <= ?"
      ).bind(keys[0], keys[keys.length - 1]).all();
      const d1ByDay = {};
      (d1.results || []).forEach((r) => {
        if (!d1ByDay[r.day]) d1ByDay[r.day] = {};
        d1ByDay[r.day][r.event] = r.n;
      });
      const days = keys.map((key, i) => {
        const c = kvDays[i] || {};
        const d = d1ByDay[key] || {};
        const row = { date: key };
        EVENTS.forEach((e) => { row[e] = (c[e] || 0) + (d[e] || 0); });
        return row;
      });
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
