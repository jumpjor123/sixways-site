/**
 * Stage 2 generator: v2 candidate walk + incremental solver.
 *
 * outputKind is v3-seeded. A seed still names a board, but the board
 * may differ from generateSeededV2 because the repair loop can see a
 * different alternative solution (restart finder / cache) and because
 * post-process recounts can finish or cap differently.
 *
 * Shipping this as a share-code generator would need a v3 version
 * stamp. Today BOARD_CODE_VERSION is 3 and a free-play code stamped 3
 * is rejected as future. A v4 free-play stamp, or an explicitly stored
 * pool record {givens, links, solution, generator:"incremental-solver"},
 * would be required. Pool boards today are v2 seeded boards.
 *
 * Experiment only. Not merge-ready for production.
 */

import { generateSeededV2Instrumented } from "./pipeline.mjs";

export const id = "incremental-solver";
export const label = "v2 candidate walk with incremental / propagating solver";
export const outputKind = "v3-seeded";
export const notes =
  "Same v2 path walk, carve repair, and post-process edits; uniqueness recounts use a propagating solver with a solution cache and a deterministic restart finder. Completed boards may differ from generateSeededV2. A ship path would need a new share-code version stamp or stored pool records (givens, links, solution, generator id). Offline-only pool fill is the conservative option.";

export function generate(request) {
  const budgetMs = Math.max(1, request.budgetMs || 20_000);
  const t0 = performance.now();
  try {
    const res = generateSeededV2Instrumented(
      request.side,
      request.diff,
      request.seed32 >>> 0,
      budgetMs / 1000
    );
    const ms = performance.now() - t0;
    if (res.timedOut || (!res.puzzle && ms >= budgetMs)) {
      return { puzzle: null, reason: "timeout", stats: Object.assign({ ms }, res.stats) };
    }
    if (!res.puzzle) {
      return { puzzle: null, reason: "exhausted", stats: Object.assign({ ms }, res.stats) };
    }
    return {
      puzzle: res.puzzle,
      reason: "board",
      stats: Object.assign({ ms, bestEffort: !!res.bestEffort }, res.stats),
    };
  } catch (err) {
    return {
      puzzle: null,
      reason: "error",
      stats: { ms: performance.now() - t0, error: String(err && err.message ? err.message : err) },
    };
  }
}
