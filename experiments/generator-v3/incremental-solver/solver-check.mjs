#!/usr/bin/env node
/**
 * Soundness checks for the incremental solver.
 * Counts on finished unique boards and on deliberately loose boards
 * must agree with the core solver on the uniqueness question
 * (count>=2 vs count==1 vs count==0). Node counts may differ.
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeIncSolver } from "./solver.mjs";
import { frozenSeeds } from "../cells.mjs";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const core = require(join(here, "..", "..", "..", "play", "sixways-core.js"));

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log("ok  " + name); }
  else { failed++; console.log("FAIL " + name + (extra ? " — " + extra : "")); }
}

function coreCount(p, cap) {
  return core.makeSolver(p.cells, p.givens, p.givenByNum, p.links).count(2, cap, null);
}
function incCount(p, cap) {
  const engine = makeIncSolver(p.cells);
  engine.setClues(p.givens, p.givenByNum, p.links);
  return engine.count(2, cap, null);
}

const seeds = frozenSeeds(3);
for (const [side, diff] of [[4, "easy"], [4, "medium"], [4, "hard"], [4, "expert"], [5, "medium"]]) {
  for (const seed of seeds) {
    const p = core.generateSeededV2(side, diff, seed);
    const cap = 2_000_000;
    const a = coreCount(p, cap);
    const b = incCount(p, cap);
    check(
      `unique ${side}-${diff} seed ${seed}`,
      a.count === 1 && !a.capped && b.count === 1 && !b.capped,
      JSON.stringify({ core: { count: a.count, capped: a.capped, nodes: a.nodes }, inc: { count: b.count, capped: b.capped, nodes: b.nodes } })
    );
  }
}

// Loose board: endpoints only, no links. Must report count>=2, never unique.
{
  const p = core.generateSeededV2(4, "easy", seeds[0]);
  const loose = {
    cells: p.cells,
    givens: new Map([[p.solByNum[1], 1], [p.solByNum[p.N], p.N]]),
    givenByNum: new Map([[1, p.solByNum[1]], [p.N, p.solByNum[p.N]]]),
    links: new Set(),
  };
  const a = core.makeSolver(loose.cells, loose.givens, loose.givenByNum, loose.links).count(2, 2_000_000, null);
  const engine = makeIncSolver(loose.cells);
  engine.setClues(loose.givens, loose.givenByNum, loose.links);
  const b = engine.count(2, 2_000_000, null);
  check("loose endpoints core finds two", a.count >= 2 && !a.capped, JSON.stringify(a));
  check("loose endpoints inc finds two", b.count >= 2 && !b.capped, JSON.stringify({ count: b.count, capped: b.capped, nodes: b.nodes }));
}

// Cache: two solutions remain valid after a no-op re-set of the same clues.
{
  const p = core.generateSeededV2(4, "medium", seeds[0]);
  const looseG = new Map([[p.solByNum[1], 1], [p.solByNum[p.N], p.N]]);
  const looseGb = new Map([[1, p.solByNum[1]], [p.N, p.solByNum[p.N]]]);
  const engine = makeIncSolver(p.cells);
  engine.setClues(looseG, looseGb, new Set());
  const first = engine.count(2, 2_000_000, null);
  engine.setClues(looseG, looseGb, new Set());
  const second = engine.count(2, 2_000_000, null);
  check("cache reuses two surviving solutions", first.count >= 2 && second.count >= 2 && second.nodes === 0, JSON.stringify({ first: first.count, second }));
}

console.log(`\nsolver-check: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
