/* Sixways funnel counter — Cloudflare Worker variant.
 *
 * Same API and privacy contract as server.js:
 *   POST /api/count?e=<event>                -> 204, increments today's bucket
 *        (events: the funnel names below plus the vitals bucket names
 *         inp_*, lcp_*, cls_* — see EVENTS)
 *   GET  /api/counts?k=<key>             -> JSON, last 30 days + totals
 *        (requires the COUNTS_KEY secret; without it the route is 404)
 *
 * Storage: a Workers KV namespace bound as COUNTS, one key per UTC day
 * ("2026-11-30") holding { "visit": n, "play": n, "store": n, "test": n, "shared": n }.
 * The "shared" event (2026-11-30, share-link launch) counts a landing
 * that dealt a shared board — the event name and nothing else: never
 * which code, never any identifier.
 * The worker never reads or stores IPs, user agents or referrers.
 *
 * Deploy sketch (see README.md): create a KV namespace, bind it as
 * COUNTS, and route this worker on sixways.app/api/* (needs the zone
 * on Cloudflare) — or put it on a subdomain and set
 * window.SIXWAYS_COUNT_ENDPOINT before assets/count.js loads.
 */

const EVENTS = ["visit", "play", "store", "test", "shared",
  // Field performance vitals (2026-12-05, assets/vitals.js): one
  // event per metric per rating bucket — the beacon carries the
  // bucketed event name and nothing else (never the metric value).
  "inp_good", "inp_mid", "inp_poor",
  "lcp_good", "lcp_mid", "lcp_poor",
  "cls_good", "cls_mid", "cls_poor"];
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
