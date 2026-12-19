import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { core } from "./helpers/puzzle.mjs";

describe("search budget honesty", () => {
  it("latches a zero-length budget as stopped", () => {
    const budget = core.makeBudget(0);
    assert.equal(budget.isStopped(), true);
    assert.equal(budget.isStopped(), true);
  });

  it("does not return a Hamiltonian path once the budget has stopped", () => {
    const cells = core.buildGrid(4);
    assert.equal(core.hamiltonianPath(cells, { isStopped() { return true; } }), null);
    assert.equal(core.hamiltonianPath(cells, core.makeBudget(0)), null);
  });

  it("reports a long uniqueness search as aborted, not as a proof", () => {
    const cells = core.buildGrid(4);
    const path = core.hamiltonianPath(cells, core.unlimitedBudget());
    assert.ok(path && path.length === 36);
    const N = 36;
    const givens = new Map([[path[0], 1], [path[N - 1], N]]);
    const givenByNum = new Map([[1, path[0]], [N, path[N - 1]]]);
    const solver = core.makeSolver(cells, givens, givenByNum, new Set());
    const unlimited = solver.count(10000, 800000, core.unlimitedBudget());
    assert.ok(unlimited.nodes > 512, "fixture must run past the solver's budget poll");
    assert.ok(unlimited.count > 1);

    const stopped = core.makeSolver(cells, givens, givenByNum, new Set())
      .count(10000, 800000, { isStopped() { return true; } });
    assert.equal(stopped.aborted, true);
    const provenUnique = stopped.count === 1 && !stopped.capped && !stopped.aborted;
    assert.equal(provenUnique, false);
  });

  it("does not treat a capped or aborted count as a uniqueness proof", () => {
    const p = core.generate(4, "easy");
    const solver = core.makeSolver(p.cells, p.givens, p.givenByNum, p.links);
    const aborted = solver.count(2, 500000, { isStopped() { return true; } });
    // A short unique board may finish before the 512-node poll. Either
    // outcome is honest only if a proof requires !aborted && !capped.
    if (aborted.aborted) {
      assert.equal(aborted.count === 1 && !aborted.capped && !aborted.aborted, false);
    } else {
      assert.equal(aborted.count, 1);
    }
    const capped = core.makeSolver(p.cells, p.givens, p.givenByNum, p.links)
      .count(2, 1, core.unlimitedBudget());
    assert.equal(capped.capped, true);
    assert.equal(capped.count === 1 && !capped.capped && !capped.aborted, false);
  });
});
