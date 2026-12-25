/**
 * Baseline adapter: shipped v2 pipeline behind the Stage 2 interface.
 *
 * Generation runs through v2-instrumented.mjs, a timed copy of the
 * core's v2 functions. The shipped core is imported, never edited.
 * A completed unlimited run is bit-identical to generateSeededV2
 * (checked by self-test.mjs).
 *
 * outputKind is v2-bit-identical: a seed still names today's v2
 * board. Budgeted timeouts reject the seed rather than changing it.
 */

import { core, generateSeededV2Instrumented } from "./v2-instrumented.mjs";

export const id = "v2-baseline";
export const label = "Shipped v2 seeded pipeline (instrumented copy)";
export const outputKind = "v2-bit-identical";
export const notes =
  "Completed unlimited runs match generateSeededV2. Pool boards today are these v2 boards; a share code regenerates the board from seed32.";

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

export { core };
