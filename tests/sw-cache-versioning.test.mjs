import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { repoPath } from "./helpers/repo.mjs";

const ORIGIN = "https://sixways.app";
const swSrc = readFileSync(repoPath("sw.js"), "utf8");

function makeResponse(body, status = 200) {
  const res = {
    body,
    status,
    ok: status >= 200 && status < 300,
    clone() { return makeResponse(body, status); }
  };
  return res;
}

function requestUrl(req) {
  if (typeof req === "string") return new URL(req, ORIGIN).href;
  return new URL(req.url, ORIGIN).href;
}

function makeHarness(options = {}) {
  const listeners = Object.create(null);
  const stores = new Map();
  const opened = [];
  const deleted = [];
  const fetches = [];
  const matchCalls = [];
  let skipWaitingCalls = 0;
  let claimCalls = 0;
  const failAdds = new Set(options.failAdds || []);
  const network = options.network || (async (req) => makeResponse("net:" + requestUrl(req), 200));

  function cacheFor(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return {
      async match(req, opts) {
        const want = new URL(requestUrl(req));
        for (const [key, value] of store.entries()) {
          const have = new URL(key);
          if (opts && opts.ignoreSearch) {
            if (have.origin === want.origin && have.pathname === want.pathname) return value;
          } else if (have.href === want.href) {
            return value;
          }
        }
        return undefined;
      },
      async put(req, res) {
        store.set(requestUrl(req), res);
      },
      async add(url) {
        const href = requestUrl(url);
        if (failAdds.has(url) || failAdds.has(href) || failAdds.has(new URL(href).pathname)) {
          throw new Error("precache add failed: " + url);
        }
        const res = await fetchImpl(url);
        if (!res || !res.ok) throw new Error("precache add not ok: " + url);
        store.set(href, res);
      },
      _store: store
    };
  }

  async function fetchImpl(req) {
    fetches.push(requestUrl(req));
    return network(req);
  }

  const caches = {
    async open(name) {
      opened.push(name);
      return cacheFor(name);
    },
    async keys() { return [...stores.keys()]; },
    async delete(name) {
      deleted.push(name);
      return stores.delete(name);
    },
    async match(req, opts) {
      // Real unscoped behaviour: every cache answers, orphans
      // included. Production must never call this; if it starts
      // to, the orphan test below sees the orphan's body.
      matchCalls.push(requestUrl(req));
      for (const name of stores.keys()) {
        const hit = await cacheFor(name).match(req, opts);
        if (hit) return hit;
      }
      return undefined;
    }
  };

  const self = {
    location: { origin: ORIGIN },
    clients: {
      async claim() { claimCalls++; }
    },
    skipWaiting() { skipWaitingCalls++; },
    addEventListener(type, fn) { listeners[type] = fn; }
  };

  const ctx = {
    self,
    caches,
    fetch: fetchImpl,
    URL,
    Promise,
    console
  };
  ctx.self = self;
  vm.createContext(ctx);
  vm.runInContext(swSrc, ctx);

  function seedCache(name, entries) {
    const store = stores.get(name) || new Map();
    for (const [url, body] of Object.entries(entries)) {
      store.set(requestUrl(url), typeof body === "string" ? makeResponse(body) : body);
    }
    stores.set(name, store);
  }

  async function dispatch(type, event) {
    const pending = [];
    event.waitUntil = (p) => { pending.push(Promise.resolve(p)); };
    listeners[type](event);
    await Promise.all(pending);
  }

  async function install() {
    await dispatch("install", {});
  }

  async function activate() {
    await dispatch("activate", {});
  }

  async function fetchEvent(req) {
    let responded = null;
    const pending = [];
    const event = {
      request: req,
      waitUntil(p) { pending.push(Promise.resolve(p)); },
      respondWith(p) { responded = Promise.resolve(p); }
    };
    listeners.fetch(event);
    const response = responded ? await responded : null;
    await Promise.all(pending);
    return { responded: responded !== null, response };
  }

  return {
    caches,
    stores,
    opened,
    deleted,
    fetches,
    matchCalls,
    seedCache,
    install,
    activate,
    fetchEvent,
    currentCacheName() { return opened[0] || null; },
    skipWaitingCalls: () => skipWaitingCalls,
    claimCalls: () => claimCalls
  };
}

function get(path, extra = {}) {
  return { method: "GET", url: new URL(path, ORIGIN).href, mode: extra.mode || "cors" };
}

describe("service worker cache versioning (executed sw.js)", () => {
  it("derives CACHE from a VERSION token that allows a same-day hotfix suffix", async () => {
    const h = makeHarness();
    await h.install();
    const cacheName = h.currentCacheName();
    assert.ok(cacheName, "install opens a cache");
    assert.match(cacheName, /^sixways-/);
    const version = cacheName.slice("sixways-".length);
    assert.match(version, /^v\d+-20\d{2}-\d{2}-\d{2}[a-z0-9]*$/);
  });

  it("install precaches the shell, skips the freeplay pool, survives one failed add, and skipWaiting", async () => {
    const h = makeHarness({ failAdds: ["/assets/vitals.js"] });
    await h.install();
    const cacheName = h.currentCacheName();
    const store = h.stores.get(cacheName);
    const paths = [...store.keys()].map((href) => new URL(href).pathname);
    assert.ok(paths.includes("/play/sixways-core.js"));
    assert.ok(paths.includes("/play/daily-pool-v1.json"));
    assert.equal(paths.includes("/play/freeplay-pool-v1.json"), false);
    assert.equal(paths.includes("/assets/vitals.js"), false, "the failed add is skipped");
    assert.ok(paths.includes("/play/"));
    assert.equal(h.skipWaitingCalls(), 1);
    assert.equal(h.matchCalls.length, 0);
  });

  it("activate deletes old sixways-* caches only and claims clients", async () => {
    const h = makeHarness();
    await h.install();
    const current = h.currentCacheName();
    h.seedCache("sixways-v0-1999-01-01", { "/old": "stale" });
    h.seedCache("other-feature", { "/keep": "yes" });
    await h.activate();
    const keys = await h.caches.keys();
    assert.ok(keys.includes(current));
    assert.ok(keys.includes("other-feature"));
    assert.equal(keys.includes("sixways-v0-1999-01-01"), false);
    assert.equal(h.claimCalls(), 1);
  });

  it("serves immutable icons cache-first and caches only ok network responses", async () => {
    const h = makeHarness({
      network: async (req) => {
        const path = new URL(requestUrl(req)).pathname;
        if (path === "/icons/icon-512.png") return makeResponse("missing", 404);
        return makeResponse("fresh-icon");
      }
    });
    await h.install();
    const current = h.currentCacheName();
    h.seedCache(current, { "/icons/icon-192.png": "cached-icon" });
    h.fetches.length = 0;

    const hit = await h.fetchEvent(get("/icons/icon-192.png"));
    assert.equal(hit.responded, true);
    assert.equal(hit.response.body, "cached-icon");
    assert.equal(h.fetches.length, 0, "cache hit must not go to the network");

    h.stores.get(current).delete(requestUrl("/icons/icon-maskable-512.png"));
    const miss = await h.fetchEvent(get("/icons/icon-maskable-512.png"));
    assert.equal(miss.response.body, "fresh-icon");
    assert.ok(h.fetches.some((u) => u.endsWith("/icons/icon-maskable-512.png")));
    const cached = await h.stores.get(current).get(requestUrl("/icons/icon-maskable-512.png"));
    assert.equal(cached.body, "fresh-icon");

    const notFound = await h.fetchEvent(get("/icons/icon-512.png"));
    assert.equal(notFound.response.status, 404);
    const cached404 = await h.stores.get(current).get(requestUrl("/icons/icon-512.png"));
    assert.equal(cached404, undefined, "a 404 must not be cached");
  });

  it("uses network-first for pages and pool data, falling back to the current cache", async () => {
    let mode = "fresh";
    const h = makeHarness({
      network: async (req) => {
        if (mode === "fail") throw new Error("offline");
        if (mode === "server-error") return makeResponse("boom", 503);
        if (mode === "gone") return makeResponse("gone", 404);
        return makeResponse("network:" + new URL(requestUrl(req)).pathname);
      }
    });
    await h.install();
    const current = h.currentCacheName();
    h.seedCache(current, {
      "/play/": "cached-page",
      "/play/freeplay-pool-v1.json": "cached-pool"
    });

    mode = "fresh";
    const page = await h.fetchEvent(get("/play/", { mode: "navigate" }));
    assert.equal(page.response.body, "network:/play/");
    const pool = await h.fetchEvent(get("/play/freeplay-pool-v1.json"));
    assert.equal(pool.response.body, "network:/play/freeplay-pool-v1.json");

    mode = "fail";
    const offlinePage = await h.fetchEvent(get("/play/", { mode: "navigate" }));
    assert.equal(offlinePage.response.body, "network:/play/", "successful network-first write updates the current cache");
    h.seedCache(current, { "/play/web-landscape.js": "cached-script" });
    const offlineScript = await h.fetchEvent(get("/play/web-landscape.js"));
    assert.equal(offlineScript.response.body, "cached-script");

    mode = "server-error";
    h.seedCache(current, { "/play/daily-pool-v1.json": "cached-daily" });
    const fallback5xx = await h.fetchEvent(get("/play/daily-pool-v1.json"));
    assert.equal(fallback5xx.response.body, "cached-daily");

    mode = "gone";
    h.seedCache(current, { "/missing-page": "should-not-win" });
    const gone = await h.fetchEvent(get("/missing-page"));
    assert.equal(gone.response.status, 404);
  });

  it("never serves an orphan cache copy when the current cache misses", async () => {
    // Both paths that actually read a cache. An online network-first
    // request never reads one at all, so it can't prove this.
    let online = true;
    const h = makeHarness({
      network: async () => {
        if (!online) throw new Error("offline");
        return makeResponse("from-network");
      }
    });
    await h.install();
    const current = h.currentCacheName();
    h.seedCache("sixways-v0-1999-01-01", {
      "/icons/icon-192.png": "from-orphan",
      "/play/sixways-core.js": "from-orphan"
    });
    h.stores.get(current).delete(requestUrl("/icons/icon-192.png"));
    h.stores.get(current).delete(requestUrl("/play/sixways-core.js"));

    // Cache-first: current misses, orphan holds a copy, network wins.
    const icon = await h.fetchEvent(get("/icons/icon-192.png"));
    assert.equal(icon.response.body, "from-network");

    // Offline fallback: nothing current to fall back to, so the
    // request fails honestly instead of serving the orphan.
    online = false;
    await assert.rejects(h.fetchEvent(get("/play/sixways-core.js")), /offline and not cached/);
    assert.equal(h.matchCalls.length, 0, "reads stay scoped to the current cache");
  });

  it("leaves non-GET, cross-origin, and /api/ requests untouched", async () => {
    const h = makeHarness();
    await h.install();
    const post = await h.fetchEvent({ method: "POST", url: ORIGIN + "/play/", mode: "cors" });
    const cross = await h.fetchEvent({ method: "GET", url: "https://example.com/x", mode: "cors" });
    const api = await h.fetchEvent(get("/api/count"));
    assert.equal(post.responded, false);
    assert.equal(cross.responded, false);
    assert.equal(api.responded, false);
  });
});
