import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { repoPath } from "./repo.mjs";

const require = createRequire(import.meta.url);
export const core = require(repoPath("play/sixways-core.js"));

export function fingerprint(p) {
  const givens = [...p.givens.entries()].sort((a, b) => a[0] - b[0]).map(([c, n]) => c + ":" + n).join(",");
  const links = [...p.links].sort().join(",");
  const sol = [];
  for (let n = 1; n <= p.N; n++) sol.push(String(p.solByNum[n]));
  return givens + "|" + links + "|" + sol.join(",");
}

export function assertGrid(side) {
  const cells = core.buildGrid(side);
  const expected = { 4: 36, 5: 60, 6: 90 }[side];
  assert.equal(cells.length, expected, "side " + side + " cell count");
  const ids = new Set();
  const coords = new Set();
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    assert.equal(c.id, i, "ids must be dense from 0");
    ids.add(c.id);
    assert.ok(!(c.q === 0 && c.r === 0), "center cell must be removed");
    const key = c.q + "," + c.r;
    assert.ok(!coords.has(key), "duplicate coordinate " + key);
    coords.add(key);
    assert.ok(c.nbrs.length > 0, "cell " + c.id + " is isolated");
    for (const nb of c.nbrs) {
      assert.ok(nb >= 0 && nb < cells.length, "neighbor id out of range");
      assert.ok(cells[nb].nbrs.includes(c.id), "neighbor relation must be symmetric");
    }
  }
  assert.equal(ids.size, cells.length);
  return cells;
}

export function assertHamiltonian(p) {
  const seen = new Set();
  assert.equal(p.solByNum.length, p.N + 1);
  for (let n = 1; n <= p.N; n++) {
    const cell = p.solByNum[n];
    assert.ok(Number.isInteger(cell) && cell >= 0 && cell < p.N, "solution cell out of range at " + n);
    assert.ok(!seen.has(cell), "solution visits cell " + cell + " twice");
    seen.add(cell);
    assert.equal(p.solution.get(cell), n);
    if (n > 1) {
      const prev = p.solByNum[n - 1];
      assert.ok(p.cells[prev].nbrs.includes(cell), "consecutive numbers " + (n - 1) + " and " + n + " are not adjacent");
    }
  }
  assert.equal(seen.size, p.N, "solution must visit every cell once");
}

export function assertGivensMatch(p) {
  for (const [cell, num] of p.givens.entries()) {
    assert.equal(p.solution.get(cell), num, "given at cell " + cell + " disagrees with the solution");
    assert.equal(p.givenByNum.get(num), cell);
  }
}

export function assertLinksSatisfied(p) {
  for (const ek of p.links) {
    const parts = String(ek).split("-");
    const a = Number(parts[0]);
    const b = Number(parts[1]);
    const va = p.solution.get(a);
    const vb = p.solution.get(b);
    assert.ok(va != null && vb != null, "link " + ek + " names a missing cell");
    assert.equal(Math.abs(va - vb), 1, "link " + ek + " is not consecutive in the solution");
    assert.ok(p.cells[a].nbrs.includes(b), "link " + ek + " is not a grid edge");
  }
}

export function solverCap(p) {
  const spec = core.DIFFS[p.diff] || core.DIFFS.medium;
  return Math.max(150000, spec.cap - (p.side - 4) * 125000);
}

export function assertUnique(p) {
  const solver = core.makeSolver(p.cells, p.givens, p.givenByNum, p.links);
  const res = solver.count(2, solverCap(p), core.unlimitedBudget());
  assert.equal(res.aborted, false, "uniqueness search aborted");
  assert.equal(res.capped, false, "uniqueness search hit the node cap");
  assert.equal(res.count, 1, "solver must prove a unique solution, got " + res.count);
}

export function assertPuzzleInvariants(p) {
  assert.ok(p && p.cells && p.N, "generator returned no puzzle");
  assert.equal(p.cells.length, p.N);
  assertGrid(p.side);
  assertHamiltonian(p);
  assertGivensMatch(p);
  assertLinksSatisfied(p);
  assertUnique(p);
}
