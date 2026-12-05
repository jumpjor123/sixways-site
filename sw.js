/* Sixways service worker — instant repeat visits and offline play.
 *
 * The guarantee, stated precisely: while the visitor is ONLINE,
 * pages, the game core, pool data and scripts always come from the
 * network (network-first) — a deploy is live for a returning
 * visitor on their next load, never held back by this cache. The
 * cache answers only when the network fails or the server errors,
 * i.e. offline repeat play, where last-known-good is the intent.
 * (One honest limit, from the 2026-12-05 review: per-resource
 * fallback means a PARTIAL network failure mid-load could pair new
 * HTML with a cached script. The window is narrow and the result
 * is a previous working version, never a corrupted one; closing it
 * fully would need content-hashed asset URLs.)
 *
 * Strategy (standing record: docs/UI.md, "Web platform practices"):
 *   - NETWORK-FIRST for HTML pages, the game core, pool data and
 *     scripts, as above.
 *   - CACHE-FIRST only for assets whose content is fixed by name
 *     (the manifest icons, badge SVGs, the apple-touch icon) — and
 *     only successful responses are ever cached. Changing any of
 *     that artwork REQUIRES BUMPING VERSION below, or installed
 *     clients keep the old file.
 *   - Everything else same-origin GET is network-first with runtime
 *     caching, so future files (new pool files, new pages) are
 *     covered by pattern, not by updating a list here.
 *   - /api/ paths are never intercepted (data, not assets).
 *
 * Update flow: VERSION names the cache. Any deploy that changes
 * these rules — or the cache-first artwork — bumps VERSION; on
 * activate the previous sixways caches are deleted and the new
 * worker takes control immediately (skipWaiting + clients.claim),
 * which is safe because it only changes which fetch rules apply,
 * never which content the network returns. A visitor mid-game
 * keeps the page they loaded; the new worker affects the next
 * navigation/fetch.
 */
"use strict";

var VERSION = "v1-2026-12-05";
var CACHE = "sixways-" + VERSION;

/* The offline shell: the game page and everything it needs to boot
 * and deal a board with no network. Individual adds — one missing
 * file must never fail the install. */
var PRECACHE = [
  "/",
  "/play/",
  "/play/sixways-core.js",
  "/play/daily-pool-v1.json",
  "/play/web-landscape.js",
  "/play/web-landscape.css",
  "/assets/count.js",
  "/assets/install.js",
  "/assets/web-vitals.js",
  "/assets/vitals.js",
  "/assets/sw-register.js",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png"
];

function isImmutable(url) {
  return url.pathname.indexOf("/icons/") === 0 ||
    url.pathname === "/apple-touch-icon.png" ||
    /\.svg$/.test(url.pathname);
}

/* Every read goes through THIS worker's cache, never the global
 * caches.match(): during a version rollover an outgoing worker can
 * re-create its (already deleted) cache by finishing an in-flight
 * fetch, and an unscoped match would happily serve that orphan's
 * stale copy. Scoping reads to CACHE makes orphans unreadable. */
function matchCurrent(req, opts) {
  return caches.open(CACHE).then(function (c) { return c.match(req, opts); });
}

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(PRECACHE.map(function (u) {
        return cache.add(u).catch(function () { /* see comment above */ });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        /* Only our own caches — never another feature's. */
        if (k !== CACHE && k.indexOf("sixways-") === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // counter etc. untouched
  if (url.pathname.indexOf("/api/") === 0) return; // data, not assets

  function putInCache(res) {
    /* Keep the write inside the fetch event's lifetime and never
     * let a quota/storage failure surface as an unhandled error. */
    var write = caches.open(CACHE).then(function (c) { return c.put(req, res.clone()); }).catch(function () {});
    e.waitUntil(write);
    return res;
  }

  if (isImmutable(url)) {
    e.respondWith(
      matchCurrent(req).then(function (hit) {
        return hit || fetch(req).then(function (res) {
          /* Only successes are cached — a deploy-race 404 must not
           * become the permanent copy of a fixed-name asset. */
          return res && res.ok ? putInCache(res) : res;
        });
      })
    );
    return;
  }

  /* Network-first, cache as the fallback. The fallback also covers
   * server errors (5xx), not just network failures — but never a
   * 404: a file that is gone should say so. ignoreSearch is used
   * ONLY for navigations, so a share-link visit (/play/?b=CODE)
   * can fall back to the cached game page when offline; asset
   * requests always match exactly. */
  function fallback() {
    var exact = req.mode === "navigate" ? matchCurrent(req, { ignoreSearch: true }) : matchCurrent(req);
    return exact.then(function (hit) {
      if (hit) return hit;
      if (req.mode === "navigate") return matchCurrent("/play/");
      throw new Error("offline and not cached");
    });
  }
  e.respondWith(
    fetch(req).then(function (res) {
      if (res && res.ok) return putInCache(res);
      if (res && res.status >= 500) return fallback().catch(function () { return res; });
      return res;
    }).catch(function () { return fallback(); })
  );
});
