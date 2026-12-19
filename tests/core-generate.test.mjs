/**
 * Generated-puzzle samples.
 *
 * The web player currently deals 36-cell boards at all four difficulties,
 * plus the Daily Race (36 / medium). 60- and 90-cell boards remain in the
 * core, the free-play pool, share codes, and win-event names, so they are
 * covered here too.
 *
 * Sample sizes:
 *   - 36-cell generate(): 2 boards × 4 difficulties. Cheap, and two draws
 *     make a one-off generator miss less likely to hide.
 *   - 60-cell generate(): 1 board × 4 difficulties. Each board is seconds.
 *   - 90-cell generate(): 1 easy board. Medium/hard/expert 90-cell
 *     generation regularly takes 10–20 s each; those sizes are covered by
 *     free-play pool records, which the site actually serves.
 *   - generateSeededV2: 2 fixed seeds × 4 difficulties at 36 cells, plus
 *     1 seed × easy/medium at 60 cells. 60-cell expert v2 measured ~30 s
 *     and 90-cell v2 ~60 s, so those cells are pool-covered instead.
 *
 * generate() uses Math.random. Every assertion is an invariant that must
 * hold for every legal board, so the suite stays deterministic.
 */
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { core, assertPuzzleInvariants } from "./helpers/puzzle.mjs";
import { repoPath } from "./helpers/repo.mjs";

const DIFFS = ["easy", "medium", "hard", "expert"];

describe("unseeded generate() invariants", () => {
  for (const diff of DIFFS) {
    for (let sample = 1; sample <= 2; sample++) {
      it("36-cell " + diff + " sample " + sample + " is a unique Hamiltonian puzzle", () => {
        const p = core.generate(4, diff);
        assertPuzzleInvariants(p);
      });
    }
  }

  for (const diff of DIFFS) {
    it("60-cell " + diff + " is a unique Hamiltonian puzzle", () => {
      const p = core.generate(5, diff);
      assertPuzzleInvariants(p);
    });
  }

  it("90-cell easy is a unique Hamiltonian puzzle", () => {
    const p = core.generate(6, "easy");
    assertPuzzleInvariants(p);
  });
});

describe("seeded v2 generation invariants", () => {
  const seeds = [1, 987654321];
  for (const diff of DIFFS) {
    for (const seed of seeds) {
      it("36-cell " + diff + " seed " + seed + " is unique and seed-stable", () => {
        const a = core.generateSeededV2(4, diff, seed);
        const b = core.generateSeededV2(4, diff, seed);
        assertPuzzleInvariants(a);
        assertPuzzleInvariants(b);
        const fp = (p) => [...p.givens.entries()].sort((x, y) => x[0] - y[0]).join(";") + "|" + [...p.links].sort().join(",") + "|" + p.solByNum.join(",");
        if (fp(a) !== fp(b)) {
          throw new Error("seeded v2 generation drifted for the same seed");
        }
      });
    }
  }

  for (const diff of ["easy", "medium"]) {
    it("60-cell " + diff + " seeded v2 board satisfies the puzzle invariants", () => {
      const p = core.generateSeededV2(5, diff, 424242);
      assertPuzzleInvariants(p);
    });
  }
});

describe("free-play pool records", () => {
  const pool = JSON.parse(readFileSync(repoPath("play/freeplay-pool-v1.json"), "utf8"));

  it("loads and materializes one record from every size×difficulty cell", () => {
    if (!core.setFreePool(pool)) throw new Error("shipped free-play pool was refused");
    const seen = new Set();
    for (const rec of pool.boards) {
      if (seen.has(rec.cell)) continue;
      seen.add(rec.cell);
      const board = core.boardFromFreePoolRecord(rec);
      assertPuzzleInvariants(board);
    }
    const expected = [];
    for (const side of [4, 5, 6]) {
      for (const diff of DIFFS) expected.push(side + "-" + diff);
    }
    for (const cell of expected) {
      if (!seen.has(cell)) throw new Error("pool missing cell " + cell);
    }
  });
});
