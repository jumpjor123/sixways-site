/**
 * Stage 2 approach C — search ordering, high-cap repair, and
 * evaluateGates acceptance on top of the shipped v2 pipeline.
 *
 * Experiment only. Not merge-ready for production.
 * play/sixways-core.js is imported, never edited.
 *
 * Copied from play/sixways-core.js:
 * - linkKeyCmp — not exported; needed so extra link minimization
 *   walks diamonds in the same canonical order as v2.
 *
 * Imported unchanged from the core: grid, seeded RNG, Hamiltonian
 * path, carveAndProveSeeded, v2PostProcess, v2CheapVerdict,
 * v2PathOnlyRun, evaluateGates, gate helpers, freeStreamSeed,
 * DIFFS, makeBudget.
 *
 * What changed versus v2, and why:
 * 1. v2 minimization recounts uniqueness at V2_EDIT_CAP = 1200
 *    (A3 at 8000). On 60- and 90-cell boards a finished unique
 *    recount is often tens of thousands of nodes, so the cap
 *    fires, decorative links stay, and gate 6 runs stay long.
 *    After v2PostProcess this generator re-minimizes links at
 *    the difficulty node cap.
 * 2. v2 accepts on v2CheapVerdict + an internal gate-4 flag and
 *    may return a best-effort board that fails evaluateGates.
 *    This generator returns a board only when the shipped
 *    evaluateGates passes.
 * 3. v2 stops at 48 paths. This generator keeps walking the same
 *    seed stream until the harness budget fires or a board
 *    independently passes.
 * 4. When gate 6 is a near miss after link repair, a high-cap
 *    given-removal pass tries to shorten the longest run.
 *
 * outputKind is v3-seeded: a seed still names a board, but the
 * board may differ from generateSeededV2. A share code would
 * need a v3 version stamp, or the pool would store the finished
 * record. See notes.
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
export const core = require(join(here, "..", "..", "..", "play", "sixways-core.js"));

export const id = "approach-c-ordering-caching";
export const label = "v2 stream with high-cap repair, path walk past 48, evaluateGates accept";
export const outputKind = "v3-seeded";
export const notes =
  "Seed still selects a board, but high-cap link repair, extra given repair, walking past 48 paths, and evaluateGates acceptance can change the board versus generateSeededV2. Shipping would need a v3 share-code version stamp (today BOARD_CODE_VERSION is 3 and free-play version 3 is rejected as future) or an explicitly stored pool record {cell, side, diff, seed32, generator: approach-c-ordering-caching, givens, links, solution}. JS/Swift bit-exactness is untested; this module is an offline experiment.";

const MAX_PATHS = 512;
const GIVEN_REPAIR_SLACK = 4;

function linkKeyCmp(a, b) {
  const pa = a.split("-"), pb = b.split("-");
  return (pa[0] - pb[0]) || (pa[1] - pb[1]);
}

function difficultyCap(side, diff) {
  return Math.max(150000, core.DIFFS[diff].cap - (side - 4) * 125000);
}

function clonePuzzle(p, givens, givenByNum, links) {
  return {
    cells: p.cells,
    N: p.N,
    solution: p.solution,
    solByNum: p.solByNum,
    givens: givens,
    givenByNum: givenByNum,
    links: links,
    side: p.side,
    diff: p.diff,
    fallback: !!p.fallback,
    seed32: p.seed32,
    version: 3,
  };
}

function cacheKey(givens, links) {
  const g = [...givens.entries()].sort((a, b) => a[0] - b[0]).map(([c, n]) => c + ":" + n).join(",");
  const l = [...links].sort(linkKeyCmp).join(",");
  return g + "|" + l;
}

function makeCounter(cells, cache, stats) {
  return function count(givens, givenByNum, links, cap) {
    const key = cap + "#" + cacheKey(givens, links);
    const hit = cache.get(key);
    if (hit) {
      stats.cacheHits++;
      return hit;
    }
    const solver = core.makeSolver(cells, givens, givenByNum, links);
    const r = solver.count(2, cap, null);
    stats.solverCalls++;
    stats.repairNodes += r.nodes;
    const stored = { count: r.count, capped: r.capped, aborted: r.aborted, nodes: r.nodes };
    cache.set(key, stored);
    return stored;
  };
}

function provenUnique(r) {
  return r.count === 1 && !r.capped && !r.aborted;
}

function minimizeLinksHighCap(p, cap, count, stats, budget) {
  let links = new Set(p.links);
  let removed = 0;
  for (let pass = 0; pass < 6; pass++) {
    if (budget && budget.isStopped()) break;
    let changed = false;
    const keys = Array.from(links).sort(linkKeyCmp);
    for (let i = 0; i < keys.length; i++) {
      if (budget && budget.isStopped()) break;
      const key = keys[i];
      if (!links.has(key)) continue;
      const reduced = new Set(links);
      reduced.delete(key);
      const r = count(p.givens, p.givenByNum, reduced, cap);
      if (provenUnique(r)) {
        links = reduced;
        removed++;
        changed = true;
      }
    }
    if (!changed) break;
  }
  stats.linksRemovedHighCap += removed;
  return links;
}

function longestRunOf(p, givens, givenByNum, links) {
  const probe = clonePuzzle(p, givens, givenByNum, links);
  return core.gate6LongestRun(core.gateBuildModel(probe), p.solByNum);
}

function repairGivensNearMiss(p, links, cap, count, stats, budget) {
  const limit = core.gate6Limit(p.N, p.diff);
  if (limit === null) {
    return { givens: new Map(p.givens), givenByNum: new Map(p.givenByNum) };
  }
  let givens = new Map(p.givens);
  let givenByNum = new Map(p.givenByNum);
  let run = longestRunOf(p, givens, givenByNum, links);
  if (run < limit || run > limit + GIVEN_REPAIR_SLACK) {
    return { givens, givenByNum };
  }
  for (let round = 0; round < 8; round++) {
    if (budget && budget.isStopped()) break;
    run = longestRunOf(p, givens, givenByNum, links);
    if (run < limit) break;
    let improved = false;
    const vals = Array.from(givenByNum.keys()).sort((a, b) => a - b);
    for (let i = 0; i < vals.length; i++) {
      if (budget && budget.isStopped()) break;
      const val = vals[i];
      if (val === 1 || val === p.N) continue;
      const cell = givenByNum.get(val);
      const g2 = new Map(givens);
      const gb2 = new Map(givenByNum);
      g2.delete(cell);
      gb2.delete(val);
      const r = count(g2, gb2, links, cap);
      if (!provenUnique(r)) continue;
      const nextRun = longestRunOf(p, g2, gb2, links);
      if (nextRun < run) {
        givens = g2;
        givenByNum = gb2;
        stats.givensRemovedRepair++;
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
  return { givens, givenByNum };
}

function cheapPass(p) {
  return core.v2CheapVerdict(p);
}

function tryFinish(raw, side, diff, cache, stats, budget) {
  const tPost = performance.now();
  const post = core.v2PostProcess(raw);
  stats.postMs += performance.now() - tPost;
  if (budget.isStopped()) return { stopped: true };

  let puzzle = post.puzzle;
  let verdict = post.verdict;
  const cap = difficultyCap(side, diff);
  const count = makeCounter(raw.cells, cache, stats);

  const tRepair = performance.now();
  const limit = core.gate6Limit(puzzle.N, diff);
  const nearGate6 = limit === null || verdict.longestRun < limit + 6;
  // Repair every cheap-pass board (gate 4 may still fail) and
  // near-miss gate-6 boards whose leftover links may be decorative.
  // Far gate-6 failures skip the high-cap recounts so the seed can
  // walk more paths inside the budget.
  const needLinkRepair = puzzle.links.size > 0 && (verdict.pass || !post.gate4Proven || (!verdict.gate6 && nearGate6));
  if (needLinkRepair) {
    const links = minimizeLinksHighCap(puzzle, cap, count, stats, budget);
    if (links.size !== puzzle.links.size) {
      puzzle = clonePuzzle(puzzle, puzzle.givens, puzzle.givenByNum, links);
      verdict = cheapPass(puzzle);
      stats.highCapLinkRepairs++;
    }
  }

  if (!verdict.gate6) {
    const repaired = repairGivensNearMiss(puzzle, puzzle.links, cap, count, stats, budget);
    if (repaired.givens.size !== puzzle.givens.size) {
      puzzle = clonePuzzle(puzzle, repaired.givens, repaired.givenByNum, puzzle.links);
      const links = minimizeLinksHighCap(puzzle, cap, count, stats, budget);
      puzzle = clonePuzzle(puzzle, puzzle.givens, puzzle.givenByNum, links);
      verdict = cheapPass(puzzle);
      stats.nearMissGivenRepairs++;
    }
  }
  stats.repairMs += performance.now() - tRepair;

  if (!verdict.pass) {
    stats.postFailsCheap++;
    return { puzzle: null, verdict, post };
  }

  const tGate = performance.now();
  const gates = core.evaluateGates(puzzle, Date.now() + 20_000);
  stats.evaluateMs += performance.now() - tGate;
  stats.evaluateCalls++;
  if (gates.pass) {
    puzzle.version = 3;
    return { puzzle, verdict, gates, post };
  }
  if (gates.gate4 !== true) stats.postFailsGate4++;
  else stats.postFailsCheap++;
  return { puzzle: null, verdict, gates, post };
}

function emptyStats() {
  return {
    pathsTried: 0,
    pathFails: 0,
    pathOnlyRejects: 0,
    carveFails: 0,
    postFailsCheap: 0,
    postFailsGate4: 0,
    acceptedInternal: 0,
    highCapLinkRepairs: 0,
    nearMissGivenRepairs: 0,
    linksRemovedHighCap: 0,
    givensRemovedRepair: 0,
    cacheHits: 0,
    solverCalls: 0,
    evaluateCalls: 0,
    carveNodes: 0,
    postNodes: 0,
    repairNodes: 0,
    pathMs: 0,
    pathOnlyMs: 0,
    carveMs: 0,
    postMs: 0,
    repairMs: 0,
    evaluateMs: 0,
  };
}

export function generate(request) {
  const budgetMs = Math.max(1, request.budgetMs || 20_000);
  const t0 = performance.now();
  const stats = emptyStats();
  const budget = core.makeBudget(budgetMs / 1000);
  const side = request.side;
  const diff = request.diff;
  const seed32 = request.seed32 >>> 0;
  try {
    const rng = core.makeSeededRNG(core.freeStreamSeed(seed32));
    const cells = core.buildGrid(side);
    const N = cells.length;
    const limit = core.gate6Limit(N, diff);
    const cache = new Map();

    for (let a = 0; a < MAX_PATHS; a++) {
      if (budget.isStopped()) {
        stats.ms = performance.now() - t0;
        return { puzzle: null, reason: "timeout", stats };
      }
      stats.pathsTried++;
      let t = performance.now();
      const path = core.seededHamiltonianPath(cells, rng, budget);
      stats.pathMs += performance.now() - t;
      if (!path) {
        if (budget.isStopped()) {
          stats.ms = performance.now() - t0;
          return { puzzle: null, reason: "timeout", stats };
        }
        stats.pathFails++;
        continue;
      }
      t = performance.now();
      const pathRun = limit !== null ? core.v2PathOnlyRun(cells, path, diff) : 0;
      stats.pathOnlyMs += performance.now() - t;
      if (limit !== null && pathRun >= limit - 1) {
        stats.pathOnlyRejects++;
        continue;
      }
      t = performance.now();
      const raw = core.carveAndProveSeeded(cells, path, side, diff, rng, false, budget);
      stats.carveMs += performance.now() - t;
      if (!raw) {
        if (budget.isStopped()) {
          stats.ms = performance.now() - t0;
          return { puzzle: null, reason: "timeout", stats };
        }
        stats.carveFails++;
        continue;
      }
      raw.seed32 = seed32;
      const finished = tryFinish(raw, side, diff, cache, stats, budget);
      if (finished.puzzle) {
        finished.puzzle.seed32 = seed32;
        stats.acceptedInternal++;
        stats.ms = performance.now() - t0;
        stats.pathIndex = a;
        return { puzzle: finished.puzzle, reason: "board", stats };
      }
      if (finished.stopped || budget.isStopped()) {
        stats.ms = performance.now() - t0;
        return { puzzle: null, reason: "timeout", stats };
      }
    }
    stats.ms = performance.now() - t0;
    if (budget.isStopped()) return { puzzle: null, reason: "timeout", stats };
    return { puzzle: null, reason: "exhausted", stats };
  } catch (err) {
    stats.ms = performance.now() - t0;
    stats.error = String(err && err.message ? err.message : err);
    return { puzzle: null, reason: "error", stats };
  }
}
