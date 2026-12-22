/**
 * Stage 2 approach B — by-construction clue placement.
 *
 * Experiment only. Not merge-ready for production.
 * play/sixways-core.js is imported, never edited. No core symbols
 * are copied: grid, seeded RNG, Hamiltonian path, solver, and the
 * shipped gate walks are used as exported.
 *
 * outputKind is offline-only. The maintainer ruled stored records
 * over share-code regeneration, so a finished board is stored
 * whole and the record's version-4 code is its player identity.
 * Boards here carry no share-code version and no seed32 identity:
 * a v2 or v3 code names a different board for the same seed, and
 * stamping one of these with it would open the wrong puzzle.
 *
 * Pattern artifacts (20 Dec 2026): this generator drew its paths
 * from the core's seeded DFS, so it carried exactly the same
 * Warnsdorff fingerprint as the shipped pool — the path-only
 * gate-6 filter selects among fingerprinted paths, it doesn't
 * wash the fingerprint out of the one it keeps. Paths now come
 * from the core's backbite-randomised finder, and the edit orders
 * that used to lean one way (given minimisation low to high, link
 * minimisation by cell id, the corridor backstop's lowest
 * divergence given, a low-number tie-break in repair-given
 * choice) are shuffled or dropped. Repair links were already
 * sound here: candidates are shuffled and only a strictly better
 * corridor run displaces the incumbent, so ties stay random.
 *
 * Construction, in order:
 * 1. Draw Hamiltonian paths with the core finder. Keep paths whose
 *    path-only gate-6 run leaves slack under the tier limit.
 * 2. Place a spread-satisfying given skeleton with gaps, so gate 3
 *    holds before uniqueness repair and consecutive pins do not
 *    grow corridors.
 * 3. Reject the path immediately if that skeleton already fails
 *    gate 6. Clues only shrink legal-candidate sets, so a failing
 *    skeleton cannot be repaired by adding clues.
 * 4. Prove uniqueness by pinning cells where an alternative
 *    solution disagrees, preferring givens that keep gate 6 under
 *    the limit. Links are a last resort.
 * 5. Remove every link whose deletion still leaves a finished
 *    unique count, then remove surplus givens that uniqueness,
 *    spread, and gate 6 can spare.
 * 6. Gates are the backstop: a finished board is returned only
 *    after the shipped evaluateGates pass, or as a unique
 *    best-effort board if the path walk ends without a pass.
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const shippedCore = require(join(here, "..", "..", "..", "play", "sixways-core.js"));

export const id = "v3-approach-b-randomised";
export const label = "By-construction clue placement (approach B)";
export const outputKind = "offline-only";
export const notes =
  "Offline pool filler only. Store the finished record whole (cell, generator id, generator seed as provenance, solution, givens, links, measured metrics); the record's version-4 code is the player's identity. Never stamp these boards with a legacy share-code version or seed32. Run tools/generation/artifact-test.mjs over every batch before it fills a pool.";

const MAX_PATHS = 240;
const REPAIR_CAP = 200_000;
const MIN_CAP = 80_000;
const PROVE_CAP = 2_000_000;
const MAX_REPAIRS = 90;

function now() {
  return performance.now();
}

function emptyStats() {
  return {
    pathsTried: 0,
    pathFails: 0,
    pathOnlyRejects: 0,
    skeletonRejects: 0,
    repairFails: 0,
    uniqueBoards: 0,
    gateFails: 0,
    acceptedInternal: 0,
    pathMs: 0,
    pathOnlyMs: 0,
    constructMs: 0,
    repairMs: 0,
    minimizeMs: 0,
    solverCalls: 0,
    constructNodes: 0,
    minimizeNodes: 0,
    carveNodes: 0,
    postNodes: 0,
    zeroLinkAccepts: 0,
    deaths: [],
  };
}

function addDeath(stats, reason, extra) {
  stats.deaths.push(Object.assign({ reason }, extra || {}));
}

function difficultyCap(core, side, diff) {
  const spec = core.DIFFS[diff];
  return Math.max(150000, spec.cap - (side - 4) * 125000);
}

function skeletonTarget(N, diff) {
  if (diff === "easy") return Math.max(6, Math.round(N * 0.22));
  if (diff === "medium") return Math.max(8, Math.round(N * 0.24));
  if (diff === "hard") return Math.max(8, Math.round(N * 0.22));
  return Math.max(8, Math.round(N * 0.20));
}

function pathOnlyCap(limit) {
  if (limit == null) return null;
  // Path-only run is a lower bound. Leave one step of slack under
  // the fail line (run >= limit) so later uniqueness givens can land.
  return Math.max(2, limit - 2);
}

function skeletonRunCap(limit) {
  if (limit == null) return null;
  // A skeleton already at the fail line cannot be saved by adding
  // clues. A skeleton one below the limit can still pass after
  // minimization, which is allowed to remove squeezing givens.
  return limit - 1;
}

function makePuzzle(cells, path, givenVals, side, diff, seed32) {
  const N = cells.length;
  const solution = new Map();
  const solByNum = new Array(N + 1);
  for (let i = 0; i < N; i++) {
    solution.set(path[i], i + 1);
    solByNum[i + 1] = path[i];
  }
  const givens = new Map();
  const givenByNum = new Map();
  for (const v of givenVals) {
    givens.set(solByNum[v], v);
    givenByNum.set(v, solByNum[v]);
  }
  return {
    cells,
    N,
    solution,
    solByNum,
    givens,
    givenByNum,
    links: new Set(),
    side,
    diff,
    fallback: false,
    generator: "v3-approach-b-randomised",
    generatorSeed32: seed32 >>> 0,
    storedRecordOnly: true,
  };
}

function cloneClues(p) {
  return {
    givens: new Map(p.givens),
    givenByNum: new Map(p.givenByNum),
    links: new Set(p.links),
  };
}

function restoreClues(p, snap) {
  p.givens = snap.givens;
  p.givenByNum = snap.givenByNum;
  p.links = snap.links;
}

function addGivenVal(p, v) {
  const cell = p.solByNum[v];
  p.givens.set(cell, v);
  p.givenByNum.set(v, cell);
}

function removeGivenVal(p, v) {
  const cell = p.givenByNum.get(v);
  p.givens.delete(cell);
  p.givenByNum.delete(v);
}

function countClues(core, p, cap, stats, bucket) {
  const r = core.makeSolver(p.cells, p.givens, p.givenByNum, p.links).count(2, cap, null);
  stats.solverCalls++;
  stats.constructNodes += r.nodes;
  if (bucket === "minimize") stats.minimizeNodes += r.nodes;
  stats.carveNodes += r.nodes;
  return r;
}

function provenUnique(r) {
  return r.count === 1 && !r.capped && !r.aborted;
}

function longestRun(core, p) {
  return core.gate6LongestRun(core.gateBuildModel(p), p.solByNum);
}

function spreadOk(core, p) {
  if (p.diff === "easy") return true;
  return core.gateSpreadOk(core.gateBuildModel(p));
}

function cheapGatesOk(core, p, limit) {
  const model = core.gateBuildModel(p);
  const hardClass = p.diff === "hard" || p.diff === "expert";
  if (hardClass) {
    const ng = p.N - p.givens.size;
    const fw = Math.round(1000 * core.gateForcedCount(model, 1) / ng) / 10;
    const bw = Math.round(1000 * core.gateForcedCount(model, -1) / ng) / 10;
    if (fw > 40 || bw > 40) return false;
  }
  if (!spreadOk(core, p)) return false;
  if (limit != null && longestRun(core, p) >= limit) return false;
  return true;
}

function endRunWouldExceed(chosen, v, N) {
  if (v <= 6) {
    let run = 1;
    for (let k = v - 1; k >= 1 && chosen.has(k); k--) run++;
    for (let k = v + 1; k <= 6 && chosen.has(k); k++) run++;
    if (run >= 3) return true;
  }
  if (v >= N - 5) {
    let run = 1;
    for (let k = v - 1; k >= N - 5 && chosen.has(k); k--) run++;
    for (let k = v + 1; k <= N && chosen.has(k); k++) run++;
    if (run >= 3) return true;
  }
  return false;
}

function placeSkeleton(core, N, diff, rng) {
  const chosen = new Set([1, N]);
  const thirds = [
    [1, Math.floor(N / 3)],
    [Math.floor(N / 3) + 1, Math.floor((2 * N) / 3)],
    [Math.floor((2 * N) / 3) + 1, N],
  ];
  for (let t = 0; t < 3; t++) {
    const [lo, hi] = thirds[t];
    let have = 0;
    chosen.forEach((v) => {
      if (v >= lo && v <= hi) have++;
    });
    const cands = [];
    for (let v = lo; v <= hi; v++) {
      if (v === 1 || v === N || chosen.has(v)) continue;
      cands.push(v);
    }
    const order = core.detShuffled(cands, rng);
    for (const v of order) {
      if (have >= 2) break;
      if (chosen.has(v - 1) || chosen.has(v + 1)) continue;
      if (endRunWouldExceed(chosen, v, N)) continue;
      chosen.add(v);
      have++;
    }
  }
  const target = skeletonTarget(N, diff);
  const rest = [];
  for (let v = 2; v < N; v++) if (!chosen.has(v)) rest.push(v);
  const fill = core.detShuffled(rest, rng);
  for (const v of fill) {
    if (chosen.size >= target) break;
    if (chosen.has(v - 1) || chosen.has(v + 1)) continue;
    if (endRunWouldExceed(chosen, v, N)) continue;
    chosen.add(v);
  }
  return [...chosen].sort((a, b) => a - b);
}

function disagreeValues(p, alts) {
  const out = [];
  for (let v = 2; v < p.N; v++) {
    if (p.givenByNum.has(v)) continue;
    const cell = p.solByNum[v];
    if (!alts.length || alts.some((a) => a && a[cell] !== v)) out.push(v);
  }
  return out;
}

function pickRepairGiven(core, p, rng, limit, alts) {
  const pool = disagreeValues(p, alts);
  const fallback = [];
  if (!pool.length) {
    for (let v = 2; v < p.N; v++) if (!p.givenByNum.has(v)) fallback.push(v);
  }
  const order = core.detShuffled(pool.length ? pool : fallback, rng);
  let best = null;
  const scan = Math.min(order.length, 36);
  for (let i = 0; i < scan; i++) {
    const v = order[i];
    addGivenVal(p, v);
    const run = limit == null ? 0 : longestRun(core, p);
    const spr = spreadOk(core, p);
    removeGivenVal(p, v);
    if (limit != null && run >= limit) continue;
    if (p.diff !== "easy" && !spr) continue;
    // Strictly better only: candidates arrive shuffled, so a tie
    // keeps a random incumbent. Breaking ties toward the lower
    // number is what clusters repair clues at the low end.
    if (!best || run < best.run) best = { v, run };
  }
  return best;
}

function pickRepairLink(core, p, rng, limit) {
  const edges = [];
  for (let n = 1; n < p.N; n++) edges.push(core.edgeKey(p.solByNum[n], p.solByNum[n + 1]));
  const order = core.detShuffled(edges, rng);
  let best = null;
  for (const ek of order) {
    if (p.links.has(ek)) continue;
    p.links.add(ek);
    const run = limit == null ? 0 : longestRun(core, p);
    p.links.delete(ek);
    if (limit != null && run >= limit) continue;
    if (!best || run < best.run) best = { ek, run };
  }
  return best;
}

function repairUniqueness(core, p, rng, limit, budget, stats) {
  let repairs = 0;
  while (repairs < MAX_REPAIRS) {
    if (budget.isStopped()) return { ok: false, reason: "timeout" };
    const r = countClues(core, p, REPAIR_CAP, stats, "repair");
    if (provenUnique(r)) return { ok: true, nodes: r.nodes };
    if (r.count === 0 && !r.capped && !r.aborted) return { ok: false, reason: "unsat" };
    repairs++;
    const alts = r.capped ? [] : [r.first, r.second].filter(Boolean);
    const given = pickRepairGiven(core, p, rng, limit, alts);
    if (given) {
      addGivenVal(p, given.v);
      continue;
    }
    const link = pickRepairLink(core, p, rng, limit);
    if (link) {
      p.links.add(link.ek);
      continue;
    }
    // No gate-safe clue left: add a distinguishing given anyway and
    // let the later gate backstop reject the board if needed.
    const pool = disagreeValues(p, alts);
    if (pool.length) {
      addGivenVal(p, pool[core.detNextBelow(rng, pool.length)]);
      continue;
    }
    return { ok: false, reason: "stuck" };
  }
  const last = countClues(core, p, REPAIR_CAP, stats, "repair");
  if (provenUnique(last)) return { ok: true, nodes: last.nodes };
  return { ok: false, reason: "repairs" };
}

function proveRemoval(core, p, links, cap, stats) {
  const r = core.makeSolver(p.cells, p.givens, p.givenByNum, links).count(2, cap, null);
  stats.solverCalls++;
  stats.minimizeNodes += r.nodes;
  stats.postNodes += r.nodes;
  return r;
}

function minimizeLinks(core, p, budget, stats, rng) {
  const dirty = new Set();
  for (let pass = 0; pass < 5; pass++) {
    if (budget.isStopped()) return false;
    let changed = false;
    // Shuffled, not cell-id order: ids walk the grid in a spatial
    // direction, so spare links on one side used to go first.
    const keys = core.detShuffled(Array.from(p.links), rng);
    for (const key of keys) {
      if (budget.isStopped()) return false;
      const reduced = new Set(p.links);
      reduced.delete(key);
      let r = proveRemoval(core, p, reduced, MIN_CAP, stats);
      if (r.capped || r.aborted) r = proveRemoval(core, p, reduced, difficultyCap(core, p.side, p.diff), stats);
      if (r.capped || r.aborted) r = proveRemoval(core, p, reduced, PROVE_CAP, stats);
      if (provenUnique(r)) {
        p.links = reduced;
        dirty.delete(key);
        changed = true;
      } else if (r.capped || r.aborted) {
        dirty.add(key);
      } else {
        dirty.delete(key);
      }
    }
    if (!changed) break;
  }
  p.dirtyLinks = dirty;
  return true;
}

function linkIsLoadBearing(core, p, key, stats) {
  const reduced = new Set(p.links);
  reduced.delete(key);
  let r = proveRemoval(core, p, reduced, difficultyCap(core, p.side, p.diff), stats);
  if (r.capped || r.aborted) r = proveRemoval(core, p, reduced, PROVE_CAP, stats);
  if (r.count > 1 && !r.capped && !r.aborted) return true;
  if (r.capped) return true; // core gate 4 exemption: search explodes without the link
  return false;
}

function minimizeGivens(core, p, limit, budget, stats, rng) {
  // Shuffled: low-to-high minimisation removes spare low givens
  // first, which leaves the surviving givens skewed high.
  const vals = core.detShuffled(Array.from(p.givenByNum.keys()), rng);
  for (const v of vals) {
    if (budget.isStopped()) return false;
    if (v === 1 || v === p.N) continue;
    const snap = cloneClues(p);
    removeGivenVal(p, v);
    const r = countClues(core, p, MIN_CAP, stats, "minimize");
    let unique = provenUnique(r);
    if (!unique && (r.capped || r.aborted)) {
      const r2 = countClues(core, p, difficultyCap(core, p.side, p.diff), stats, "minimize");
      unique = provenUnique(r2);
    }
    const keep = unique && cheapGatesOk(core, p, limit);
    if (!keep) restoreClues(p, snap);
  }
  return true;
}

function corridorBackstop(core, p, limit, budget, stats, rng) {
  if (limit == null) return true;
  for (let round = 0; round < 8; round++) {
    if (budget.isStopped()) return false;
    if (longestRun(core, p) < limit) return true;
    const runs = core.gate6Runs(p, p.givens, p.givenByNum, p.links);
    let worst = null;
    for (const run of runs) {
      if (run.length >= limit && (!worst || run.length > worst.length)) worst = run;
    }
    if (!worst) return longestRun(core, p) < limit;
    const pins = worst.pins.filter((v) => v !== 1 && v !== p.N);
    pins.sort((a, b) => Math.abs(a - (worst.from + worst.to) / 2) - Math.abs(b - (worst.from + worst.to) / 2) || a - b);
    let progressed = false;
    for (const v of pins) {
      const snap = cloneClues(p);
      removeGivenVal(p, v);
      const r = countClues(core, p, REPAIR_CAP, stats, "repair");
      if (provenUnique(r) && spreadOk(core, p) && longestRun(core, p) < worst.length) {
        progressed = true;
        break;
      }
      if (!provenUnique(r) && r.count >= 2 && !r.capped) {
        const alts = [r.first, r.second].filter(Boolean);
        // Shuffled: the first divergence given that works used to
        // be the lowest one outside the run.
        const pool = core.detShuffled(disagreeValues(p, alts).filter((u) => u < worst.from || u > worst.to), rng);
        let restored = false;
        for (const u of pool) {
          addGivenVal(p, u);
          const r2 = countClues(core, p, REPAIR_CAP, stats, "repair");
          if (provenUnique(r2) && spreadOk(core, p) && longestRun(core, p) < worst.length) {
            restored = true;
            break;
          }
          removeGivenVal(p, u);
        }
        if (restored) {
          progressed = true;
          break;
        }
      }
      restoreClues(p, snap);
    }
    if (!progressed) break;
  }
  return longestRun(core, p) < limit;
}

function stampPuzzle(p, seed32) {
  // Provenance only. No seed32, no version: those fields are
  // share-code identity, and a legacy code for this seed opens a
  // different board.
  delete p.seed32;
  delete p.version;
  p.generator = "v3-approach-b-randomised";
  p.generatorSeed32 = seed32 >>> 0;
  p.storedRecordOnly = true;
  p.fallback = false;
  return p;
}

function scoreBest(best, p, core, unique) {
  const verdict = core.v2CheapVerdict(p);
  const failed = (verdict.gate2 ? 0 : 1) + (verdict.gate3 ? 0 : 1) + (verdict.gate6 ? 0 : 1) + (unique ? 0 : 1);
  if (!best || failed < best.failed || (failed === best.failed && verdict.longestRun < best.run)) {
    return { puzzle: p, failed, run: verdict.longestRun, unique };
  }
  return best;
}

export function generate(request) {
  const core = request.core || shippedCore;
  const budgetMs = Math.max(1, request.budgetMs || 20_000);
  const t0 = now();
  const stats = emptyStats();
  const budget = core.makeBudget(budgetMs / 1000);
  try {
    const side = request.side;
    const diff = request.diff;
    const seed32 = request.seed32 >>> 0;
    const cells = core.buildGrid(side);
    const N = cells.length;
    const limit = core.gate6Limit(N, diff);
    const rng = core.makeSeededRNG(core.freeStreamSeed(seed32));
    const pathCap = pathOnlyCap(limit);
    const skelCap = skeletonRunCap(limit);
    let best = null;

    for (let a = 0; a < MAX_PATHS; a++) {
      if (budget.isStopped() || now() - t0 >= budgetMs) {
        stats.ms = now() - t0;
        return { puzzle: null, reason: "timeout", stats };
      }
      stats.pathsTried++;
      let t = now();
      // Backbite-randomised: the seeded search alone prints its
      // Warnsdorff heuristic into the solution (see the core).
      const path = core.randomisedSeededHamiltonianPath(cells, rng, budget);
      stats.pathMs += now() - t;
      if (!path) {
        if (budget.isStopped()) {
          stats.ms = now() - t0;
          return { puzzle: null, reason: "timeout", stats };
        }
        stats.pathFails++;
        addDeath(stats, "path-fail", { pathIndex: a });
        continue;
      }

      t = now();
      const pathRun = limit == null ? 0 : core.v2PathOnlyRun(cells, path, diff);
      stats.pathOnlyMs += now() - t;
      if (pathCap != null && pathRun > pathCap) {
        stats.pathOnlyRejects++;
        addDeath(stats, "path-only-gate6", { pathIndex: a, pathRun, pathCap });
        continue;
      }

      t = now();
      const givenVals = placeSkeleton(core, N, diff, rng);
      const p = makePuzzle(cells, path, givenVals, side, diff, seed32);
      if (!spreadOk(core, p)) {
        stats.skeletonRejects++;
        stats.constructMs += now() - t;
        addDeath(stats, "skeleton-spread", { pathIndex: a });
        continue;
      }
      const skelRun = limit == null ? 0 : longestRun(core, p);
      if (skelCap != null && skelRun > skelCap) {
        stats.skeletonRejects++;
        stats.constructMs += now() - t;
        addDeath(stats, "skeleton-gate6", { pathIndex: a, skelRun, skelCap });
        continue;
      }
      stats.constructMs += now() - t;

      t = now();
      const repaired = repairUniqueness(core, p, rng, limit, budget, stats);
      stats.repairMs += now() - t;
      if (!repaired.ok) {
        if (repaired.reason === "timeout" || budget.isStopped()) {
          stats.ms = now() - t0;
          return { puzzle: null, reason: "timeout", stats };
        }
        stats.repairFails++;
        addDeath(stats, "repair-" + repaired.reason, { pathIndex: a });
        continue;
      }
      stats.uniqueBoards++;

      t = now();
      if (!minimizeLinks(core, p, budget, stats, rng)) {
        stats.ms = now() - t0;
        return { puzzle: null, reason: "timeout", stats };
      }
      if (!minimizeGivens(core, p, limit, budget, stats, rng)) {
        stats.ms = now() - t0;
        return { puzzle: null, reason: "timeout", stats };
      }
      if (!minimizeLinks(core, p, budget, stats, rng)) {
        stats.ms = now() - t0;
        return { puzzle: null, reason: "timeout", stats };
      }
      corridorBackstop(core, p, limit, budget, stats, rng);
      stats.minimizeMs += now() - t;

      const uniq = countClues(core, p, PROVE_CAP, stats, "prove");
      const unique = provenUnique(uniq);
      if (!unique) {
        addDeath(stats, "post-not-unique", { pathIndex: a, count: uniq.count, capped: uniq.capped });
        continue;
      }

      let linksOk = true;
      for (const key of p.links) {
        if (!linkIsLoadBearing(core, p, key, stats)) {
          linksOk = false;
          break;
        }
      }
      const gates = core.evaluateGates(p, Date.now() + 15_000);
      if (gates.pass && linksOk) {
        stats.acceptedInternal++;
        if (p.links.size === 0) stats.zeroLinkAccepts++;
        stats.ms = now() - t0;
        stats.internalGates = {
          longestRun: gates.longestRun,
          gate6Limit: gates.gate6Limit,
          givens: p.givens.size,
          links: p.links.size,
        };
        return { puzzle: stampPuzzle(p, seed32), reason: "board", stats };
      }
      stats.gateFails++;
      addDeath(stats, "gates", {
        pathIndex: a,
        gate2: gates.gate2,
        gate3: gates.gate3,
        gate4: gates.gate4,
        gate6: gates.gate6,
        longestRun: gates.longestRun,
        linksOk,
      });
      best = scoreBest(best, stampPuzzle(p, seed32), core, true);
    }

    stats.ms = now() - t0;
    if (best && best.unique) {
      stats.bestEffortHeld = 1;
      return { puzzle: best.puzzle, reason: "board", stats };
    }
    return { puzzle: null, reason: "exhausted", stats };
  } catch (err) {
    stats.ms = now() - t0;
    return {
      puzzle: null,
      reason: "error",
      stats: Object.assign(stats, { error: String(err && err.message ? err.message : err) }),
    };
  }
}

export { shippedCore as core };
