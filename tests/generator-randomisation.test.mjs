/**
 * Generator pattern artifacts: the randomised lane, and the legacy
 * lane it must not touch.
 *
 * The golden hashes below were captured from the core BEFORE the
 * randomisation work landed. They pin the whole board — solution
 * cell for cell, every given, every link, version and fallback
 * flag — because share codes and dailies are promises: a code
 * someone sent last month has to open the same puzzle after this
 * change. If one of these fails, the fix isn't to update the hash.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { core, assertPuzzleInvariants } from "./helpers/puzzle.mjs";
import { analyzeBatch, boardMetrics } from "../tools/generation/artifact-test.mjs";

const sha = (p) => {
  const g = [...p.givens.entries()].sort((a, b) => a[0] - b[0]).map(([c, n]) => c + ":" + n).join(",");
  const fp = g + "|" + [...p.links].sort().join(",") + "|" + p.solByNum.slice(1).join(",") +
    "|" + p.version + "|" + !!p.fallback;
  return createHash("sha256").update(fp).digest("hex");
};

describe("legacy seeded regeneration is frozen", () => {
  const goldens = [
    ["v1 36 hard seed 1", () => core.generateSeeded(4, "hard", 1),
      "77c944c4434cac8eaf8cb2b7465a63520b2204326a2ef8f879d070ba206926e1"],
    ["v1 36 expert seed 987654321", () => core.generateSeeded(4, "expert", 987654321),
      "027210125f3e28e8423daed37f77d5c9b59e9babcc9130b2882f9f61fa64a551"],
    ["v1 60 medium seed 424242", () => core.generateSeeded(5, "medium", 424242),
      "89f64752dcd8945d0b2fd323db6234c41250a6a6365507d955fd5000dd4f5fe8"],
    ["v2 36 hard seed 1", () => core.generateSeededV2(4, "hard", 1),
      "5b832a0c60c7aaf760f0a606ba164389e350b574f10cae0d98af28abcf6d015a"],
    ["daily day 4 (v1 derivation)", () => core.generateDaily(4),
      "1cfb5911b54109b6c099152fb6e349860cf7620e1fadea90e13ef9f920117b45"],
    ["daily day 5 (v2 derivation, no pool loaded)", () => core.generateDaily(5),
      "643f6b6f702dba28a62a4243627a4b829fa51e775bee050f3c3598614155bdb2"],
  ];
  for (const [name, make, expected] of goldens) {
    it(name + " regenerates cell-for-cell", () => assert.equal(sha(make()), expected));
  }
});

describe("backbite path randomisation", () => {
  it("keeps the path Hamiltonian and reproducible from its stream", () => {
    for (const side of [4, 5, 6]) {
      const cells = core.buildGrid(side);
      const a = core.randomisedSeededHamiltonianPath(cells, core.makeSeededRNG(42n), null);
      const b = core.randomisedSeededHamiltonianPath(cells, core.makeSeededRNG(42n), null);
      assert.deepEqual(a, b);
      assert.equal(new Set(a).size, cells.length);
      for (let i = 1; i < a.length; i++) assert.ok(cells[a[i - 1]].nbrs.includes(a[i]));
    }
  });

  it("washes out the Warnsdorff fingerprint the search leaves behind", () => {
    const cells = core.buildGrid(6);
    const legacy = [], randomised = [];
    for (let i = 0; i < 16; i++) {
      legacy.push(boardMetrics(cells,
        core.seededHamiltonianPath(cells, core.makeSeededRNG(BigInt(1000 + i * 7919)), null)));
      randomised.push(boardMetrics(cells,
        core.randomisedSeededHamiltonianPath(cells, core.makeSeededRNG(BigInt(1000 + i * 7919)), null)));
    }
    const mean = (ms, k) => ms.reduce((x, m) => x + m[k], 0) / ms.length;
    // The search heuristic essentially IS the legacy path. Uniform
    // paths sit near 71% here, so 82% is a loose ceiling that still
    // can't pass if the randomisation stops working.
    assert.ok(mean(legacy, "warnsdorff") > 0.98, "fixture: legacy paths carry the fingerprint");
    assert.ok(mean(randomised, "warnsdorff") < 0.82,
      "randomised Warnsdorff rate " + mean(randomised, "warnsdorff"));
    assert.ok(mean(randomised, "straight") < mean(legacy, "straight"));
  });
});

describe("repair links", () => {
  it("picks from the missing edges when given a draw, and scans only for legacy", () => {
    const edges = ["0-1", "1-2", "2-3", "3-4"];
    const legacy = new Set(["0-1"]);
    assert.equal(core.addRepairLink(edges, legacy, null), true);
    assert.ok(legacy.has("1-2"), "legacy scan takes the first missing edge");

    const fresh = new Set(["0-1"]);
    assert.equal(core.addRepairLink(edges, fresh, (bound) => bound - 1), true);
    assert.ok(fresh.has("3-4"), "the draw can reach the last missing edge");
    assert.equal(core.addRepairLink(edges, new Set(edges), (b) => 0), false);
    assert.equal(core.addRepairLink(edges, new Set(edges), null), false);
  });
});

describe("new-generation boards", () => {
  it("are stored-record only, with no legacy share-code identity", () => {
    const p = core.generateRandomisedBoard(4, "medium", 20261220);
    assert.ok(p, "expected a board");
    assertPuzzleInvariants(p);
    assert.equal(p.storedRecordOnly, true);
    assert.equal(p.version, undefined, "a v2 stamp would open a different board");
    assert.equal(p.seed32, undefined);
    assert.equal(p.generatorSeed32, 20261220);
  });
});

describe("batch artifact test", () => {
  const pathBatch = (finder, n = 24) => {
    const cells = core.buildGrid(6);
    return Array.from({ length: n }, (_, i) => ({
      side: 6, diff: "hard",
      solution: finder(cells, core.makeSeededRNG(BigInt(5000 + i * 104729)), null),
      givens: [], links: [],
    }));
  };

  it("fails a fingerprinted batch and passes a randomised one", () => {
    const legacy = analyzeBatch(pathBatch(core.seededHamiltonianPath));
    assert.equal(legacy.pass, false);
    const warn = legacy.sizes[0].checks.find((c) => c.name.startsWith("Warnsdorff"));
    assert.equal(warn.pass, false);
    assert.ok(warn.value > 0.98);

    const fresh = analyzeBatch(pathBatch(core.randomisedSeededHamiltonianPath));
    assert.equal(fresh.pass, true, JSON.stringify(fresh.sizes[0].checks.filter((c) => !c.pass)));
  });

  it("fails low-clustered diamonds even on clean paths", () => {
    const batch = pathBatch(core.randomisedSeededHamiltonianPath);
    for (const b of batch) {
      b.links = [0, 2, 4].map((i) => core.edgeKey(b.solution[i], b.solution[i + 1]));
    }
    const result = analyzeBatch(batch);
    assert.equal(result.pass, false);
    assert.ok(result.sizes[0].checks.some((c) => c.name.startsWith("diamond") && !c.pass));
  });

  it("refuses a verdict on a batch that's too small", () => {
    const result = analyzeBatch(pathBatch(core.randomisedSeededHamiltonianPath, 3));
    assert.equal(result.pass, false);
    assert.ok(result.sizes[0].checks.some((c) => c.name === "batch size" && !c.pass));
  });
});
