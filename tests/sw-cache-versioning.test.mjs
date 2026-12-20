import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repoPath } from "./helpers/repo.mjs";
import { extractPrecache } from "./helpers/sw-precache.mjs";

describe("service worker cache versioning", () => {
  const swSrc = readFileSync(repoPath("sw.js"), "utf8");
  const versionMatch = swSrc.match(/var VERSION = "([^"]+)"/);
  const cacheMatch = swSrc.match(/var CACHE = "sixways-" \+ VERSION/);

  it("names caches from a single VERSION token", () => {
    assert.ok(versionMatch, "VERSION defined");
    assert.ok(cacheMatch, "CACHE derived from VERSION");
    const version = versionMatch[1];
    assert.match(version, /^v\d+-20\d{2}-\d{2}-\d{2}$/);
    assert.ok(swSrc.includes('var CACHE = "sixways-" + VERSION'));
  });

  it("deletes prior sixways-* caches on activate except the current CACHE", () => {
    assert.match(swSrc, /caches\.keys\(\)/);
    assert.match(swSrc, /k\.indexOf\("sixways-"\) === 0/);
    assert.match(swSrc, /k !== CACHE/);
    assert.match(swSrc, /caches\.delete\(k\)/);
  });

  it("calls skipWaiting on install and clients.claim on activate", () => {
    assert.match(swSrc, /skipWaiting\(\)/);
    assert.match(swSrc, /clients\.claim\(\)/);
  });

  it("scopes cache reads through matchCurrent (orphan cache guard)", () => {
    assert.match(swSrc, /function matchCurrent/);
    assert.match(swSrc, /caches\.open\(CACHE\)/);
    assert.ok(!swSrc.includes("caches.match(req)"), "unscoped caches.match must not be used");
  });

  it("keeps freeplay pool network-first (not in offline precache shell)", () => {
    const precache = extractPrecache(swSrc);
    assert.ok(!precache.includes("/play/freeplay-pool-v1.json"),
      "pool JSON is fetched at runtime; bumping VERSION alone does not invalidate it");
    assert.ok(precache.includes("/play/daily-pool-v1.json"));
    assert.ok(precache.includes("/play/sixways-core.js"));
  });

  it("documents immutable assets that require VERSION bump when artwork changes", () => {
    assert.match(swSrc, /REQUIRES BUMPING VERSION/);
    assert.ok(swSrc.includes('url.pathname.indexOf("/icons/")'));
    assert.ok(swSrc.includes("/apple-touch-icon.png"));
  });
});