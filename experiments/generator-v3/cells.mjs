/** Cell catalogue and frozen seed lists for the generator-v3 harness. */

export const CELL_KEYS = [
  "4-easy", "4-medium", "4-hard", "4-expert",
  "5-easy", "5-medium", "5-hard", "5-expert",
  "6-easy", "6-medium", "6-hard", "6-expert",
];

export function parseCell(key) {
  const m = /^([456])-(easy|medium|hard|expert)$/.exec(key);
  if (!m) throw new Error("unknown cell: " + key);
  const side = +m[1];
  return { key, side, cells: side === 4 ? 36 : side === 5 ? 60 : 90, diff: m[2] };
}

/** SplitMix32 — deterministic seed stream from a master value. */
export function splitmix32(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

export const MASTER_SEED = 0x51c0ffee;

export function frozenSeeds(count, master = MASTER_SEED) {
  const next = splitmix32(master);
  const out = [];
  for (let i = 0; i < count; i++) out.push(next());
  return out;
}

/**
 * Time boxes. cellBudgetMs is the wall-clock cap for the whole cell
 * walk (generation + independent verification). seedBudgetMs is
 * passed to generate() for one seed. maxSeeds caps the walk even
 * if time remains.
 *
 * Quick ≈ 2 minutes total. Default ≈ 20 minutes total.
 * Stage 2 is the comparison bar in PROFILE.md.
 */
export const MODES = {
  quick: {
    name: "quick",
    targetMs: 120_000,
    seeds: frozenSeeds(8),
    cells: {
      "4-easy":   { cellBudgetMs: 8_000,  seedBudgetMs: 4_000,  maxSeeds: 4 },
      "4-medium": { cellBudgetMs: 8_000,  seedBudgetMs: 4_000,  maxSeeds: 4 },
      "4-hard":   { cellBudgetMs: 12_000, seedBudgetMs: 6_000,  maxSeeds: 6 },
      "4-expert": { cellBudgetMs: 16_000, seedBudgetMs: 10_000, maxSeeds: 4 },
      "5-medium": { cellBudgetMs: 30_000, seedBudgetMs: 20_000, maxSeeds: 2 },
      "5-hard":   { cellBudgetMs: 40_000, seedBudgetMs: 35_000, maxSeeds: 1 },
    },
  },
  default: {
    name: "default",
    targetMs: 1_200_000,
    seeds: frozenSeeds(16),
    cells: {
      "4-easy":   { cellBudgetMs: 20_000,  seedBudgetMs: 8_000,   maxSeeds: 8 },
      "4-medium": { cellBudgetMs: 20_000,  seedBudgetMs: 8_000,   maxSeeds: 8 },
      "4-hard":   { cellBudgetMs: 30_000,  seedBudgetMs: 12_000,  maxSeeds: 6 },
      "4-expert": { cellBudgetMs: 40_000,  seedBudgetMs: 20_000,  maxSeeds: 6 },
      "5-easy":   { cellBudgetMs: 40_000,  seedBudgetMs: 20_000,  maxSeeds: 4 },
      "5-medium": { cellBudgetMs: 60_000,  seedBudgetMs: 30_000,  maxSeeds: 4 },
      "5-hard":   { cellBudgetMs: 120_000, seedBudgetMs: 90_000,  maxSeeds: 3 },
      "5-expert": { cellBudgetMs: 120_000, seedBudgetMs: 90_000,  maxSeeds: 3 },
      "6-easy":   { cellBudgetMs: 60_000,  seedBudgetMs: 40_000,  maxSeeds: 3 },
      "6-medium": { cellBudgetMs: 90_000,  seedBudgetMs: 60_000,  maxSeeds: 3 },
      "6-hard":   { cellBudgetMs: 240_000, seedBudgetMs: 180_000, maxSeeds: 4 },
      "6-expert": { cellBudgetMs: 240_000, seedBudgetMs: 180_000, maxSeeds: 3 },
    },
  },
  stage2: {
    name: "stage2",
    targetMs: 1_200_000,
    seeds: frozenSeeds(12),
    cells: {
      "4-expert": { cellBudgetMs: 40_000,  seedBudgetMs: 20_000,  maxSeeds: 6 },
      "5-medium": { cellBudgetMs: 60_000,  seedBudgetMs: 30_000,  maxSeeds: 4 },
      "5-hard":   { cellBudgetMs: 150_000, seedBudgetMs: 120_000, maxSeeds: 4 },
      "6-medium": { cellBudgetMs: 90_000,  seedBudgetMs: 60_000,  maxSeeds: 3 },
      "6-hard":   { cellBudgetMs: 300_000, seedBudgetMs: 180_000, maxSeeds: 4 },
      "6-expert": { cellBudgetMs: 300_000, seedBudgetMs: 180_000, maxSeeds: 3 },
    },
  },
};

export function median(values) {
  if (!values.length) return null;
  const s = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function rangeOf(values) {
  if (!values.length) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
}
