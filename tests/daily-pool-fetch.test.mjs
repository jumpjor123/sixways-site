/**
 * Web Daily pool fetch: retry with backoff, then an honest error.
 * A pool-day board must never be silently derived when the pool
 * cannot be verified. The loader under test is extracted from
 * play/index.html so the suite cannot drift from the shipped page.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { repoPath, ROOT } from "./helpers/repo.mjs";
import { core, fingerprint } from "./helpers/puzzle.mjs";

const html = readFileSync(repoPath("play/index.html"), "utf8");
const swSrc = readFileSync(repoPath("sw.js"), "utf8");
const pool = JSON.parse(readFileSync(repoPath("play/daily-pool-v1.json"), "utf8"));

function extractLoaderSource() {
  const start = html.indexOf("var DAILY_POOL_SHA256");
  const end = html.indexOf("dailyPoolSettledPromise = loadDailyPoolWithRetry();");
  assert.ok(start > 0 && end > start, "Daily pool loader found in play/index.html");
  return html.slice(start, end);
}

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json() {
      return Promise.resolve().then(() => JSON.parse(typeof body === "string" ? body : JSON.stringify(body)));
    }
  };
}

function stalePoolCopy() {
  const stale = structuredClone(pool);
  stale.days[0].links = stale.days[0].links.slice();
  // Keep the file self-consistent under its own header, but different
  // from the digest pinned in the page — a stale cached pool.
  stale.days[0].givens = stale.days[0].givens.map((pair) => pair.slice());
  const rec = stale.days[0];
  rec.links = rec.links.concat(["0-1"]).filter((k, i, arr) => arr.indexOf(k) === i);
  stale.sha256 = createHash("sha256").update(JSON.stringify(stale.days)).digest("hex");
  assert.notEqual(stale.sha256, pool.sha256);
  return stale;
}

function loadHarness(fetchImpl) {
  const attempts = [];
  const ctx = {
    DAILY_POOL_CUTOVER_DAY: 62,
    DAILY_POOL_LAST_DAY: 792,
    fetch(url, opts) {
      attempts.push({ url: String(url), opts: opts || null });
      return fetchImpl(url, opts, attempts.length);
    },
    crypto: webcrypto,
    TextEncoder,
    setTimeout(fn) { fn(); return 0; },
    Promise,
    Error,
    JSON,
    Array,
    Uint8Array,
    setDailyPool(p) {
      ctx._loaded = p;
      return !!(p && Array.isArray(p.days) && p.days.length === 731);
    },
    dailyPoolRecord(day) {
      if (!ctx._loaded) return null;
      return ctx._loaded.days[day - 62] || null;
    },
    _loaded: null
  };
  vm.createContext(ctx);
  vm.runInContext(extractLoaderSource() + "\nthis.load = loadDailyPoolWithRetry;\nthis.allowed = dailyPoolBoardAllowed;\nthis.needs = dailyDayNeedsPool;", ctx);
  return { ctx, attempts };
}

async function runLoad(fetchImpl) {
  const harness = loadHarness(fetchImpl);
  await harness.ctx.load();
  return harness;
}

describe("Daily pool loader is wired against silent derivation", () => {
  it("retries with backoff and never treats a failed load as derivation", () => {
    assert.match(html, /DAILY_POOL_FETCH_ATTEMPTS = 4/);
    assert.match(html, /DAILY_POOL_RETRY_MS = \[400, 1200, 2800\]/);
    assert.doesNotMatch(html, /no verified pool: derivation fallback/);
    assert.match(html, /function dailyPoolBoardAllowed/);
    assert.match(html, /if \(!dailyPoolBoardAllowed\(day\)\) \{ showDailyPoolError\(\); return; \}/);
    assert.match(html, /statusErrorDailyPool/);
    assert.match(html, /genHiccupDailyPool/);
    assert.match(html, /loadDailyPoolWithRetry\(\)/);
  });

  it("keeps the French Daily name as Défi du jour on the new error copy", () => {
    assert.match(html, /"statusErrorDailyPool": "Défi du jour indisponible\."/);
    assert.match(html, /"modeDaily": "Défi du jour"/);
    const poolFr = html.match(/"statusErrorDailyPool": "[^"]+"/);
    const hiccupFr = html.match(/"genHiccupDailyPool": "[^"]+"/);
    assert.ok(poolFr && hiccupFr);
    assert.doesNotMatch(poolFr[0] + hiccupFr[0], /course quotidienne|Course du jour/i);
  });
});

describe("Daily pool fetch failures", () => {
  it("retries then refuses a pool-day board when the device is offline", async () => {
    const { ctx, attempts } = await runLoad(() => Promise.reject(new TypeError("Failed to fetch")));
    assert.equal(attempts.length, 4);
    assert.equal(ctx.dailyPoolSettled, true);
    assert.equal(ctx.dailyPoolReady, false);
    assert.equal(ctx.allowed(62), false);
    assert.equal(ctx.allowed(18), true);
    assert.equal(ctx.needs(62), true);
    assert.equal(ctx.needs(18), false);
  });

  it("retries then refuses a pool-day board on HTTP 404", async () => {
    const { ctx, attempts } = await runLoad(() => Promise.resolve(jsonResponse("missing", 404)));
    assert.equal(attempts.length, 4);
    assert.equal(ctx.dailyPoolReady, false);
    assert.equal(ctx.allowed(62), false);
    assert.equal(ctx.allowed(400), false);
  });

  it("retries then refuses a pool-day board when the body is corrupt JSON", async () => {
    const { ctx, attempts } = await runLoad(() => Promise.resolve({
      ok: true,
      status: 200,
      json() { return Promise.reject(new SyntaxError("Unexpected token <")); }
    }));
    assert.equal(attempts.length, 4);
    assert.equal(ctx.dailyPoolReady, false);
    assert.equal(ctx.allowed(62), false);
  });

  it("retries then refuses a pool-day board when the service worker serves a stale cached pool", async () => {
    assert.match(swSrc, /\/play\/daily-pool-v1\.json/);
    assert.match(swSrc, /Network-first, cache as the fallback/);
    assert.match(swSrc, /throw new Error\("offline and not cached"\)/);

    const stale = stalePoolCopy();
    // Offline + cache hit: the worker's network-first fetch fails and
    // the cached copy is what the page receives.
    const { ctx, attempts } = await runLoad(() => Promise.resolve(jsonResponse(stale)));
    assert.equal(attempts.length, 4);
    assert.equal(attempts[1].opts && attempts[1].opts.cache, "reload");
    assert.equal(ctx.dailyPoolReady, false);
    assert.equal(ctx._loaded, null);
    assert.equal(ctx.allowed(62), false);
  });

  it("loads a verified pool after a transient failure", async () => {
    const { ctx, attempts } = await runLoad((url, opts, n) => {
      if (n < 3) return Promise.reject(new TypeError("Failed to fetch"));
      return Promise.resolve(jsonResponse(pool));
    });
    assert.equal(attempts.length, 3);
    assert.equal(ctx.dailyPoolReady, true);
    assert.equal(ctx.allowed(62), true);
    assert.equal(ctx._loaded.sha256, pool.sha256);
  });

  it("accepts a verified cached pool while offline", async () => {
    const { ctx, attempts } = await runLoad(() => Promise.resolve(jsonResponse(pool)));
    assert.equal(attempts.length, 1);
    assert.equal(ctx.dailyPoolReady, true);
    assert.equal(ctx.allowed(792), true);
  });
});

describe("seeded legacy Daily regeneration stays identical", () => {
  it("keeps pre-cutover and post-horizon boards cell-for-cell the same with or without the pool", () => {
    const script = `
      const core = require(${JSON.stringify(repoPath("play/sixways-core.js"))});
      const pool = require(${JSON.stringify(repoPath("play/daily-pool-v1.json"))});
      function fp(p) {
        const g = [...p.givens.entries()].sort((a,b) => a[0]-b[0]).map(([c,n]) => c+":"+n).join(",");
        const l = [...p.links].sort().join(",");
        const s = [];
        for (let n = 1; n <= p.N; n++) s.push(String(p.solByNum[n]));
        return g + "|" + l + "|" + s.join(",");
      }
      const days = [0, 4, 5, 18, 61, 793, 800];
      const before = {};
      for (const d of days) before[d] = fp(core.generateDaily(d));
      if (!core.setDailyPool(pool)) process.exit(2);
      const after = {};
      for (const d of days) after[d] = fp(core.generateDaily(d));
      process.stdout.write(JSON.stringify({ before, after }));
    `;
    const result = spawnSync(process.execPath, ["-e", script], { cwd: ROOT, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const out = JSON.parse(result.stdout);
    for (const day of [0, 4, 5, 18, 61, 793, 800]) {
      assert.equal(out.after[day], out.before[day], "day " + day + " changed after pool load");
    }
  });

  it("shows that a pool-day derivation is a different board from the pool record", () => {
    const script = `
      const core = require(${JSON.stringify(repoPath("play/sixways-core.js"))});
      const pool = require(${JSON.stringify(repoPath("play/daily-pool-v1.json"))});
      function fp(p) {
        const g = [...p.givens.entries()].sort((a,b) => a[0]-b[0]).map(([c,n]) => c+":"+n).join(",");
        const l = [...p.links].sort().join(",");
        const s = [];
        for (let n = 1; n <= p.N; n++) s.push(String(p.solByNum[n]));
        return g + "|" + l + "|" + s.join(",");
      }
      const derived = fp(core.generateDaily(62));
      if (!core.setDailyPool(pool)) process.exit(2);
      const pooled = fp(core.generateDaily(62));
      process.stdout.write(JSON.stringify({ derived, pooled }));
    `;
    const result = spawnSync(process.execPath, ["-e", script], { cwd: ROOT, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const out = JSON.parse(result.stdout);
    assert.notEqual(out.derived, out.pooled);
    core.setDailyPool(pool);
    assert.equal(out.pooled, fingerprint(core.boardFromDailyPoolRecord(core.dailyPoolRecord(62))));
  });
});
