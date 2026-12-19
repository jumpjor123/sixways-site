import { describe, it } from "node:test";
import { assertGrid, core } from "./helpers/puzzle.mjs";
import assert from "node:assert/strict";

describe("hex grid invariants", () => {
  for (const side of [4, 5, 6]) {
    it("side " + side + " has the documented cell count, no center, symmetric neighbors, no isolates, dense ids", () => {
      const cells = assertGrid(side);
      const expected = side === 4 ? 36 : side === 5 ? 60 : 90;
      assert.equal(cells.length, expected);
      const degrees = cells.map((c) => c.nbrs.length);
      assert.ok(Math.min(...degrees) >= 2, "a hex board with the center removed still has no degree-1 cell on the interior ring; outer corners have 2");
    });
  }

  it("buildGrid is deterministic", () => {
    const a = core.buildGrid(4);
    const b = core.buildGrid(4);
    assert.deepEqual(a.map((c) => [c.q, c.r, c.id, c.nbrs]), b.map((c) => [c.q, c.r, c.id, c.nbrs]));
  });
});
