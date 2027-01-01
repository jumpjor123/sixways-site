/**
 * Web Daily pool fetch: retry with backoff, then the labelled
 * practice fallback (failDailyWithPractice, covered in
 * daily-integrity.test.mjs). A pool-day board must never be
 * silently derived when the pool cannot be verified. Ported from
 * draft PR #12 (retry-then-error) onto current main; the error
 * state is now only the last resort when no practice board can
 * be dealt either. The loader under test is extracted from
 * play/index.html so the suite cannot drift from the shipped page.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { repoPath, ROOT } from "./helpers/repo.mjs";
import { core, fingerprint } from "./helpers/puzzle.mjs";
import { slicePlaySource, runInPlayContext, playIndexHtml as html } from "./helpers/play-page.mjs";

const swSrc = readFileSync(repoPath("sw.js"), "utf8");
const pool = JSON.parse(readFileSync(repoPath("play/daily-pool-v1.json"), "utf8"));
const loaderSrc = slicePlaySource("var DAILY_POOL_SHA256", "/* ============ Free Play pool loader");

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
  stale.days[0].givens = stale.days[0].givens.map((pair) => pair.slice());
  const rec = stale.days[0];
  rec.links = rec.links.concat(["0-1"]).filter((k, i, arr) => arr.indexOf(k) === i);
  stale.sha256 = createHash("sha256").update(JSON.stringify(stale.days)).digest("hex");
  assert.notEqual(stale.sha256, pool.sha256);
  return stale;
}

function loadHarness(fetchImpl) {
  const attempts = [];
  let handed = null;
  const ctx = runInPlayContext(loaderSrc, {
    window: { crypto: webcrypto },
    crypto: webcrypto,
    TextEncoder,
    setTimeout(fn) { fn(); return 0; },
    clearTimeout() {},
    AbortController,
    fetch(url, opts) {
      attempts.push({ url: String(url), opts: opts || null });
      return fetchImpl(url, opts, attempts.length);
    },
    setDailyPool(p) {
      handed = p;
      return !!(p && Array.isArray(p.days) && p.days.length === 731);
    }
  });
  return { ctx, attempts, handed: () => handed };
}

async function runLoad(fetchImpl) {
  const harness = loadHarness(fetchImpl);
  await harness.ctx.dailyPoolSettledPromise;
  return harness;
}

describe("Daily pool loader is wired against silent derivation", () => {
  it("retries with backoff and never treats a failed load as derivation", () => {
    assert.match(html, /DAILY_POOL_FETCH_ATTEMPTS = 4/);
    assert.match(html, /DAILY_POOL_RETRY_MS = \[400, 1200, 2800\]/);
    assert.doesNotMatch(html, /no verified pool: derivation fallback/);
    const coreSrc = readFileSync(repoPath("play/sixways-core.js"), "utf8");
    assert.match(coreSrc, /refusing to derive a substitute/);
    assert.match(html, /statusErrorDaily/);
    assert.match(html, /"dailyFallbackPractice": "Today's puzzle couldn't load — here's a practice board instead"/);
    assert.match(html, /loadDailyPool\(\)/);
  });

  it("keeps the French Daily name as Défi du jour", () => {
    assert.match(html, /"modeDaily": "Défi du jour"/);
    assert.match(html, /"statusErrorDaily": "Impossible de créer le puzzle du jour\."/);
    assert.match(html, /"genHiccupDaily": "La génération a échoué — touche Défi du jour pour réessayer\."/);
  });
});

describe("Daily pool fetch failures", () => {
  it("retries then leaves the pool unloaded when the device is offline", async () => {
    const { ctx, attempts, handed } = await runLoad(() => Promise.reject(new TypeError("Failed to fetch")));
    assert.equal(attempts.length, 4);
    assert.equal(ctx.dailyPoolLoaded, false);
    assert.equal(handed(), null);
  });

  it("retries then leaves the pool unloaded on HTTP 404", async () => {
    const { ctx, attempts, handed } = await runLoad(() => Promise.resolve(jsonResponse("missing", 404)));
    assert.equal(attempts.length, 4);
    assert.equal(ctx.dailyPoolLoaded, false);
    assert.equal(handed(), null);
  });

  it("retries then leaves the pool unloaded when the body is corrupt JSON", async () => {
    const { ctx, attempts, handed } = await runLoad(() => Promise.resolve({
      ok: true,
      status: 200,
      json() { return Promise.reject(new SyntaxError("Unexpected token <")); }
    }));
    assert.equal(attempts.length, 4);
    assert.equal(ctx.dailyPoolLoaded, false);
    assert.equal(handed(), null);
  });

  it("retries then leaves the pool unloaded when the service worker serves a stale cached pool", async () => {
    assert.match(swSrc, /\/play\/daily-pool-v1\.json/);
    assert.match(swSrc, /Network-first, cache as the fallback/);
    assert.match(swSrc, /throw new Error\("offline and not cached"\)/);

    const stale = stalePoolCopy();
    const { ctx, attempts, handed } = await runLoad(() => Promise.resolve(jsonResponse(stale)));
    assert.equal(attempts.length, 4);
    assert.equal(attempts[1].opts && attempts[1].opts.cache, "reload");
    assert.equal(ctx.dailyPoolLoaded, false);
    assert.equal(handed(), null);
  });

  it("aborts a hanging attempt into the retry instead of sitting out the watchdog", async () => {
    // A connection that never answers: each attempt must be
    // aborted by the per-attempt ceiling and retried, 4 in all.
    const h = await runLoad((url, opts) => new Promise((resolve, reject) => {
      if (opts.signal.aborted) { reject(new Error("aborted")); return; }
      opts.signal.addEventListener("abort", () => reject(new Error("aborted")));
    }));
    assert.equal(h.attempts.length, 4);
    assert.equal(h.ctx.dailyPoolLoaded, false);
    assert.equal(h.handed(), null);
  });

  it("loads a verified pool after a transient failure", async () => {
    const { ctx, attempts, handed } = await runLoad((url, opts, n) => {
      if (n < 3) return Promise.reject(new TypeError("Failed to fetch"));
      return Promise.resolve(jsonResponse(pool));
    });
    assert.equal(attempts.length, 3);
    assert.equal(ctx.dailyPoolLoaded, true);
    assert.equal(handed().sha256, pool.sha256);
  });

  it("accepts a verified cached pool while offline", async () => {
    const { ctx, attempts, handed } = await runLoad(() => Promise.resolve(jsonResponse(pool)));
    assert.equal(attempts.length, 1);
    assert.equal(ctx.dailyPoolLoaded, true);
    assert.equal(handed().sha256, pool.sha256);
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

  it("refuses a pool day without its record, and the pool record is not the v2 derivation", () => {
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
      const refused = core.generateDaily(62);
      const derived = fp(core.generateDailyV2(62));
      if (!core.setDailyPool(pool)) process.exit(2);
      const pooled = fp(core.generateDaily(62));
      process.stdout.write(JSON.stringify({ refused, derived, pooled }));
    `;
    const result = spawnSync(process.execPath, ["-e", script], { cwd: ROOT, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    const out = JSON.parse(result.stdout);
    assert.equal(out.refused, null);
    assert.notEqual(out.derived, out.pooled);
    core.setDailyPool(pool);
    assert.equal(out.pooled, fingerprint(core.boardFromDailyPoolRecord(core.dailyPoolRecord(62))));
  });
});
