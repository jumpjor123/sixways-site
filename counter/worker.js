/* Sixways funnel counter — Cloudflare Worker variant.
 *
 * Same API and privacy contract as server.js:
 *   POST /api/count?e=visit|play|store|test|shared   -> 204, increments today's bucket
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

const EVENTS = ["visit", "play", "store", "test", "shared"];
const READ_ORIGIN = "https://sixways.app";

function today() {
  return new Date().toISOString().slice(0, 10);
}

function blank() {
  return { visit: 0, play: 0, store: 0, test: 0, shared: 0 };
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
        days.push({ date: key, visit: c.visit || 0, play: c.play || 0, store: c.store || 0, test: c.test || 0, shared: c.shared || 0 });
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
