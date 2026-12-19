/**
 * Daily Race determinism and pool round-trip.
 *
 * Days sampled:
 *   - 0 and 4: v1 derivation
 *   - 5, 18, 61: v2 derivation (day 18 is 2026-12-19, the epoch being 2026-12-01)
 *   - 62, 100, 400, 792: pool records
 *   - 793: post-horizon v2 derivation
 *
 * Collision sample: days 0..30 inclusive. Thirty-one distinct daily boards
 * is enough to catch a seed collapse without generating the whole horizon.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { core, fingerprint, assertPuzzleInvariants } from "./helpers/puzzle.mjs";
import { repoPath, ROOT } from "./helpers/repo.mjs";

const pool = JSON.parse(readFileSync(repoPath("play/daily-pool-v1.json"), "utf8"));

function dailyInChild(day, loadPool) {
  const script = `
    const core = require(${JSON.stringify(repoPath("play/sixways-core.js"))});
    ${loadPool ? `const pool = require(${JSON.stringify(repoPath("play/daily-pool-v1.json"))});
    if (!core.setDailyPool(pool)) process.exit(2);` : ""}
    const p = core.generateDaily(${day});
    const givens = [...p.givens.entries()].sort((a,b) => a[0]-b[0]).map(([c,n]) => c+":"+n).join(",");
    const links = [...p.links].sort().join(",");
    const sol = [];
    for (let n = 1; n <= p.N; n++) sol.push(String(p.solByNum[n]));
    process.stdout.write(givens + "|" + links + "|" + sol.join(","));
  `;
  const result = spawnSync(process.execPath, ["-e", script], {
    cwd: ROOT,
    encoding: "utf8"
  });
  if (result.status !== 0) {
    throw new Error("child failed for day " + day + ": " + result.stderr);
  }
  return result.stdout;
}

describe("daily generation determinism", () => {
  it("produces the identical board for the same day in two separate processes", () => {
    const a = dailyInChild(18, false);
    const b = dailyInChild(18, false);
    assert.equal(a, b);
    assert.equal(a, fingerprint(core.generateDaily(18)));
  });

  it("does not collide across a 31-day sample", () => {
    const seen = new Map();
    for (let day = 0; day <= 30; day++) {
      const fp = fingerprint(core.generateDaily(day));
      if (seen.has(fp)) {
        throw new Error("days " + seen.get(fp) + " and " + day + " produced the same board");
      }
      seen.set(fp, day);
    }
  });

  for (const day of [0, 4, 5, 18, 61]) {
    it("derived daily day " + day + " satisfies the puzzle invariants", () => {
      assertPuzzleInvariants(core.generateDaily(day));
    });
  }
});

describe("daily pool records", () => {
  it("round-trips sampled pool days into boards that satisfy the invariants", () => {
    assert.equal(core.setDailyPool(pool), true);
    for (const day of [62, 100, 400, 792]) {
      const rec = core.dailyPoolRecord(day);
      assert.ok(rec, "missing pool record for day " + day);
      const board = core.boardFromDailyPoolRecord(rec);
      assertPuzzleInvariants(board);
      const served = core.generateDaily(day);
      assert.equal(fingerprint(served), fingerprint(board));
    }
  });

  it("keeps pool-day generation identical across processes", () => {
    const a = dailyInChild(62, true);
    const b = dailyInChild(62, true);
    assert.equal(a, b);
  });

  it("still derives a post-horizon day", () => {
    core.setDailyPool(pool);
    assertPuzzleInvariants(core.generateDaily(793));
  });
});
