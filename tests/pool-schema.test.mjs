import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { core, pool, html, fingerprint, makePool, seeded4, stored4 } from "./helpers/pool.mjs";

/* Schema 2: identity is immutable, labelling is data. These tests
   pin the promises that make recalibration safe — every code ever
   shared opens the exact board it meant, retired boards keep
   opening without ever dealing, and a recipient plays a board under
   its current label. Two production bugs live here as regressions:
   version-4 codes minted from the played difficulty, and seeded
   boards dealt as Easy opening as Hard/Expert for the recipient. */

const load = () => assert.equal(core.setFreePool(pool), true);
const openCode = (code) => {
  const dec = core.decodeBoardCode(code);
  assert.equal(dec.ok, true, code);
  const rec = core.freePoolRecordForCode(dec);
  return { dec, rec, puzzle: rec && core.boardFromFreePoolRecord(rec) };
};

test("shipped pool: schema 2, hash pinned, current labels, nothing retired yet", () => {
  load();
  assert.equal(pool.poolFormat, 2);
  assert.equal(pool.sha256, createHash("sha256").update(JSON.stringify(pool.boards)).digest("hex"));
  assert.match(html, new RegExp('var FREE_POOL_SHA256 = "' + pool.sha256 + '"'));
  assert.equal(new Set(pool.boards.map((b) => b.id)).size, pool.boards.length);
  assert.equal(pool.nextId, Math.max(...pool.boards.map((b) => b.id)) + 1);
  // This change carries the machinery, not new labels: dealDiff is
  // still the score-band label everywhere. When recalibrated labels
  // land, this assertion is the one that should change with them.
  for (const b of pool.boards) {
    assert.equal(b.dealDiff, b.diff);
    assert.equal(b.retired, false);
    assert.equal(b.calibration, "2026-12-20-score-bands");
  }
  // Ship gate the runtime deliberately doesn't enforce: every size
  // and label must have something to deal.
  for (const side of [4, 5, 6])
    for (const d of ["easy", "medium", "hard", "expert"])
      assert.ok(core.freePoolDealableRecords(side, d).length > 0, side + "-" + d);
});

test("every stored board round-trips its code to the identical board", () => {
  load();
  const stored = pool.boards.filter((b) => b.version === 4);
  assert.ok(stored.length > 0);
  for (const rec of stored) {
    const board = core.boardFromFreePoolRecord(rec);
    const { rec: opened, puzzle } = openCode(core.freeBoardCode(board));
    assert.equal(opened.id, rec.id);
    assert.equal(fingerprint(puzzle), fingerprint(board));
  }
});

test("every seeded board round-trips its code to its own record", () => {
  load();
  for (const rec of pool.boards.filter((b) => b.version === 2)) {
    const board = core.boardFromFreePoolRecord(rec);
    const { dec, rec: opened, puzzle } = openCode(core.freeBoardCode(board));
    // The code still has to carry the origin difficulty — that's what
    // the seed regenerates under — while the board plays as labelled.
    assert.equal(dec.diffKey, rec.originDiff);
    assert.equal(dec.seed32, rec.seed32);
    assert.equal(opened.id, rec.id);
    assert.equal(puzzle.diff, rec.dealDiff);
    assert.equal(fingerprint(puzzle), fingerprint(board));
  }
});

test("regression: the 165 boards dealt as Easy no longer open as Hard/Expert", () => {
  load();
  const affected = pool.boards.filter((b) =>
    b.version === 2 && b.dealDiff === "easy" && ["hard", "expert"].includes(b.originDiff));
  assert.equal(affected.length, 165);
  for (const rec of affected) {
    const { dec, puzzle } = openCode(core.freeBoardCode(core.boardFromFreePoolRecord(rec)));
    assert.ok(["hard", "expert"].includes(dec.diffKey)); // identity in the code
    assert.equal(puzzle.diff, "easy");                    // current label on screen
    // Guides follow puzzle.diff in the page, so the recipient gets
    // the glow the sharer had.
    assert.ok(puzzle.diff !== "hard" && puzzle.diff !== "expert");
  }
});

test("regression: a relabelled stored board mints a code for its identity cell", () => {
  // Same index in both cells, so the old page code (played difficulty
  // + index) would have opened the OTHER board without complaint.
  const p = makePool([
    { source: stored4[0], cell: "4-expert", dealDiff: "easy" },
    { source: stored4[1], cell: "4-easy", dealDiff: "expert" },
  ]);
  assert.equal(core.setFreePool(p), true);
  const board = core.boardFromFreePoolRecord(p.boards[0]);
  assert.equal(board.diff, "easy");
  const { dec, rec, puzzle } = openCode(core.freeBoardCode(board));
  assert.equal(dec.diffKey, "expert");
  assert.equal(rec.id, p.boards[0].id);
  assert.equal(fingerprint(puzzle), fingerprint(board));
  assert.notEqual(fingerprint(puzzle), fingerprint(core.boardFromFreePoolRecord(p.boards[1])));
  // And it deals as easy, from the expert identity cell.
  assert.deepEqual(core.freePoolDealableRecords(4, "easy").map((r) => r.id), [0]);
  assert.deepEqual(core.freePoolDealableRecords(4, "expert").map((r) => r.id), [1]);
});

test("a stored board without a pool cell gets no code, never a guessed one", () => {
  assert.equal(core.freeBoardCode({ version: 4, side: 4, diff: "easy", poolIndex: 3, poolCell: null }), null);
  assert.equal(core.freeBoardCode({ version: 4, side: 4, diff: "easy", poolIndex: 3, poolCell: "bogus" }), null);
});

test("retired boards open by link exactly, and never deal", () => {
  const p = makePool([
    { source: stored4[0], cell: "4-hard", dealDiff: "medium", retired: true },
    { source: seeded4[0], cell: "4-hard", dealDiff: "medium", retired: true },
    { source: seeded4[1], cell: "4-hard", dealDiff: "medium" },
  ]);
  assert.equal(core.setFreePool(p), true);
  for (const rec of p.boards.slice(0, 2)) {
    const board = core.boardFromFreePoolRecord(rec);
    const { rec: opened, puzzle } = openCode(core.freeBoardCode(board));
    assert.equal(opened.id, rec.id);
    assert.equal(fingerprint(puzzle), fingerprint(board));
    assert.equal(puzzle.diff, "medium"); // a sensible label, not the identity cell
  }
  for (const [recent, session] of [[[], []], [[2], []], [[2], [2]], [[0, 1, 2], [0, 1, 2]]])
    assert.deepEqual(
      core.freePoolEligibleRecords(4, "medium", recent, new Set(session)).map((r) => r.id), [2]);
});

test("version 1 codes are frozen, cell for cell", () => {
  load();
  // Pinned before this change: code, decoded fields and a hash of
  // givens+links+solution. Version 1 boards were never pool boards,
  // so they must keep regenerating from the code alone.
  const pinned = [
    ["44xdwt5hm", 4, "medium", 987654321, "e63955b6cc9d7b218777e726d5134c5cbb36eeaeb9be3bed630062186525c9d3"],
    ["4000001a1", 4, "easy", 42, "337bbde5c9af57b481f785ebce92ae9ff0102d48555d214fa8c6e684610d08d4"],
    ["4r000c1s0", 5, "hard", 12345, "faecf6451c43d26cc4844262507f4e11bc8f9e58332440254026df8c518dfbe8"],
  ];
  for (const [code, side, diff, seed, hash] of pinned) {
    const dec = core.decodeBoardCode(code);
    assert.deepEqual([dec.ok, dec.version, dec.side, dec.diffKey, dec.seed32], [true, 1, side, diff, seed]);
    assert.equal(core.freePoolRecordForCode(dec), null);
    const board = core.generateSeeded(dec.side, dec.diffKey, dec.seed32);
    assert.equal(createHash("sha256").update(fingerprint(board)).digest("hex"), hash);
    assert.equal(core.freeBoardCode({ ...board, version: 1, seed32: seed, seedDiff: diff }), code);
  }
});

test("a seeded board the pool never held falls through to regeneration", () => {
  load();
  const held = new Set(pool.boards.filter((b) => b.version === 2).map((b) => b.seed32));
  let seed = 1; while (held.has(seed)) seed++;
  const dec = core.decodeBoardCode(
    core.encodeBoardCode({ mode: "free", side: 4, diffKey: "hard", seed32: seed, version: 2 }));
  assert.equal(core.freePoolRecordForCode(dec), null);
  // The page regenerates that seed exactly as before.
  const board = core.generateSeededV2(dec.side, dec.diffKey, dec.seed32);
  assert.equal(board.diff, "hard");
  assert.equal(board.seed32, seed);
});

test("seeded records still regenerate cell for cell from their codes", () => {
  load();
  // The record and the seed must name the same board, or the pool
  // lookup would quietly substitute one for the other.
  const sample = pool.boards.filter((b) => b.version === 2 && b.side === 4).filter((_, i) => i % 61 === 0);
  for (const rec of sample) {
    const dec = core.decodeBoardCode(core.freeBoardCode(core.boardFromFreePoolRecord(rec)));
    assert.equal(
      fingerprint(core.generateSeededV2(dec.side, dec.diffKey, dec.seed32)),
      fingerprint(core.boardFromFreePoolRecord(rec)), rec.cell + "/" + rec.index);
  }
});

test("loader rejects malformed labelling and keeps the prior pool", () => {
  const good = makePool([
    { source: stored4[0], cell: "4-easy" },
    { source: seeded4[0], cell: "4-easy" },
  ]);
  assert.equal(core.setFreePool(good), true);
  const bad = (mutate) => { const p = structuredClone(good); mutate(p); return p; };
  assert.equal(core.setFreePool(bad((p) => { p.poolFormat = 1; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.boards[1].id = p.boards[0].id; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.boards[0].dealDiff = "nightmare"; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.boards[0].retired = "yes"; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.boards[0].calibration = ""; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.boards[0].calibration = "   "; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.nextId = 1; })), false);
  assert.equal(core.setFreePool(bad((p) => { delete p.boards[1].originDiff; })), false);
  assert.equal(core.setFreePool(bad((p) => { p.boards[0].index = 7; })), false);
  assert.equal(core.freePoolDealableRecords(4, "easy").length, 2); // untouched
});

test("loader accepts a thin pool: depth is a ship gate, not a runtime brick", () => {
  const p = makePool([{ source: stored4[0], cell: "4-easy" }]);
  assert.equal(core.setFreePool(p), true);
  assert.equal(core.freePoolLoaded(), true);
});

test("the page deals nearest difficulty on an empty label instead of generating (ruling 2026-12-22)", () => {
  const start = html.indexOf("function newGame()");
  const segment = html.slice(start, html.indexOf("function onWorkerMessage", start) > 0
    ? html.indexOf("/* ============ Share-link intake", start) : start + 8000);
  const guard = segment.indexOf("if (!poolPuzzle && freePoolLoaded())");
  assert.ok(guard > 0, "empty-label guard present");
  // The guard must land before any pre-deal or generator lane.
  assert.ok(guard < segment.indexOf("takePredeal(side, diff)"));
  assert.ok(guard < segment.indexOf("dealSeededV2"));
  const guardBody = segment.slice(guard, guard + 2600);
  assert.match(guardBody, /freePoolNearestDiff\(side, diff\)/);
  assert.match(guardBody, /toastNearestDiff/);
  assert.match(guardBody, /console\.warn/);
  // Error survives only for the whole-pool-empty case, after nearest.
  assert.ok(guardBody.indexOf("freePoolNearestDiff") <
    guardBody.indexOf('setBoardStatus("error", "statusErrorFree")'));
  assert.match(html, /function startPredeal\(\) \{\s*if \(mode !== "free"\) return;\s*if \(freePoolLoaded\(\)\) return;/);
});

test("recent lists hold ids and drop anything the pool doesn't hold", () => {
  const p = makePool(seeded4.slice(0, 4).map((source) => ({ source, cell: "4-easy" })));
  assert.equal(core.setFreePool(p), true);
  const start = html.indexOf("var freePoolSessionDealt");
  const src = html.slice(start, html.indexOf("function eligibleFreePoolRecords", start));
  const ctx = {
    localStorage: { getItem: () => JSON.stringify({ "4-easy": [0, 999, 1, 1, "2", -1, 2], junk: 5 }) },
    freePoolRecordById: core.freePoolRecordById,
  };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.f = freePoolRecentMap;", ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.f())), { "4-easy": [0, 1, 2] }); // copy out of the vm realm
  assert.match(html, /swFreeRecentV3/);
  assert.doesNotMatch(html, /swFreeRecentV2/);
});

test("a restored in-progress game shares the board on screen", () => {
  const p = makePool([
    { source: stored4[0], cell: "4-expert", dealDiff: "easy" },
    { source: stored4[1], cell: "4-easy", dealDiff: "easy" },
  ]);
  assert.equal(core.setFreePool(p), true);
  const start = html.indexOf("function materializePuzzle(d) {");
  const src = html.slice(start, html.indexOf("\nfunction commitPuzzle", start));
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.f = materializePuzzle;", ctx);
  // The saved shape: played as easy, identity in the expert cell.
  const restored = ctx.f({
    cells: [], N: 36, solution: [], solByNum: [], givens: [], givenByNum: [], links: [],
    side: 4, diffKey: "easy", version: 4, seed32: null,
    poolCell: "4-expert", poolIndex: 0, poolId: 0,
  });
  assert.equal(restored.poolId, 0);
  assert.equal(core.decodeBoardCode(core.freeBoardCode(restored)).diffKey, "expert");
  assert.match(html, /poolId: G\.poolId != null \? G\.poolId : null/);
});

/* Best-times epoch, exercised from the page source so the test can't
   drift from what ships. Epoch 0 is what this change ships; epoch 1
   is the recalibration change rehearsed. */
function bestBlock(epoch, stored) {
  const start = html.indexOf("var BEST_EPOCH");
  const src = html.slice(start, html.indexOf("function loadDailyHistory", start))
    .replace("var BEST_EPOCH = 0;", "var BEST_EPOCH = " + epoch + ";");
  const data = new Map(Object.entries(stored));
  const ctx = {
    lsGet: (k) => (data.has(k) ? data.get(k) : null),
    lsSet: (k, v) => data.set(k, String(v)),
    localStorage: {
      get length() { return data.size; },
      key: (i) => [...data.keys()][i],
    },
  };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.api = { bestKey, bestTime, bestScore, consumeBestResetNote };", ctx);
  return { ...ctx.api, data };
}

test("epoch 0 changes nothing: original keys, no note", () => {
  const b = bestBlock(0, { "sixways.besttime.36.easy": "240" });
  assert.equal(b.bestKey("besttime", 36, "easy"), "sixways.besttime.36.easy");
  assert.equal(b.bestTime(36, "easy"), 240);
  assert.equal(b.consumeBestResetNote(), false);
  assert.match(html, /var BEST_EPOCH = 0;/);
});

test("bumping the epoch starts bests fresh and notes it exactly once", () => {
  const b = bestBlock(1, {
    "sixways.besttime.36.easy": "240",
    "sixways.best.36.easy": "900",
    "sixways.daily.history": "{}",
  });
  assert.equal(b.bestTime(36, "easy"), null);
  assert.equal(b.bestScore(36, "easy"), null);
  assert.equal(b.consumeBestResetNote(), true);
  assert.equal(b.consumeBestResetNote(), false);
  // Old keys stay put, so a mistaken bump is reversible, and the
  // Daily was never touched.
  assert.equal(b.data.get("sixways.besttime.36.easy"), "240");
  assert.equal(b.data.get("sixways.daily.history"), "{}");
});

test("a player with no bests to lose gets no note", () => {
  assert.equal(bestBlock(1, { "sixways.daily.history": "{}" }).consumeBestResetNote(), false);
  // Bests set under the current epoch aren't a reason to note either.
  assert.equal(bestBlock(1, { "sixways.besttime.e1.36.easy": "200" }).consumeBestResetNote(), false);
});

test("page FREE_POOL_SHA256, file header, and boards payload agree", () => {
  const digest = createHash("sha256").update(JSON.stringify(pool.boards)).digest("hex");
  assert.equal(pool.sha256, digest);
  const pin = html.match(/var FREE_POOL_SHA256 = "([0-9a-f]{64})"/);
  assert.ok(pin, "page pins FREE_POOL_SHA256");
  assert.equal(pin[1], digest);
  assert.equal(pin[1], pool.sha256);
});

test("ids and per-cell indices are append-only; nextId never reuses", () => {
  load();
  for (const [cell, count] of Object.entries(pool.cells)) {
    const recs = pool.boards.filter((b) => b.cell === cell).sort((a, b) => a.index - b.index);
    assert.equal(recs.length, count, cell);
    recs.forEach((rec, i) => assert.equal(rec.index, i, cell + " index " + i));
  }
  const ids = pool.boards.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(pool.nextId, Math.max(...ids) + 1);

  const base = makePool([
    { source: stored4[0], cell: "4-easy" },
    { source: stored4[1], cell: "4-easy" },
  ]);
  assert.equal(core.setFreePool(base), true);
  const firstId = core.freePoolRecord("4-easy", 0).id;
  const secondId = core.freePoolRecord("4-easy", 1).id;

  const appended = structuredClone(base);
  const extra = structuredClone(stored4[2]);
  extra.cell = "4-easy";
  extra.side = 4;
  extra.diff = "easy";
  extra.index = 2;
  extra.id = appended.nextId;
  extra.dealDiff = "easy";
  extra.retired = false;
  extra.calibration = "test";
  appended.boards.push(extra);
  appended.cells["4-easy"] = 3;
  appended.nextId = extra.id + 1;
  assert.equal(core.setFreePool(appended), true);
  assert.equal(core.freePoolRecord("4-easy", 0).id, firstId);
  assert.equal(core.freePoolRecord("4-easy", 1).id, secondId);
  assert.equal(core.freePoolRecord("4-easy", 2).id, extra.id);
  const opened = core.freePoolRecordForCode(core.decodeBoardCode(core.freeBoardCode(
    core.boardFromFreePoolRecord(core.freePoolRecord("4-easy", 0)))));
  assert.equal(opened.id, firstId);

  const reuse = structuredClone(appended);
  reuse.boards[2].id = firstId;
  reuse.nextId = extra.id + 1;
  assert.equal(core.setFreePool(reuse), false);
  assert.equal(core.freePoolRecord("4-easy", 2).id, extra.id);

  const gap = structuredClone(base);
  gap.boards[1].index = 2;
  assert.equal(core.setFreePool(gap), false);

  const staleNext = structuredClone(base);
  staleNext.nextId = Math.max(...base.boards.map((b) => b.id));
  assert.equal(core.setFreePool(staleNext), false);
  assert.equal(core.freePoolRecord("4-easy", 0).id, firstId);
});

function candidateCountFor(board) {
  const start = html.indexOf("function candidateCellsFor(n) {");
  const src = html.slice(start, html.indexOf("\nfunction refresh()", start));
  let n = 1;
  while (board.givenByNum.has(n) && n <= board.N) n++;
  const ctx = {
    G: board,
    won: false,
    // Glow is now a Free Play setting; defaults still follow the
    // committed dealt label, so Easy paints guides and Hard/Expert
    // start with them off unless the player turns glow on.
    showGlow: core.defaultAidsForDiff(board.diff).glow,
    cellOfNum(num) {
      if (board.givenByNum.has(num)) return board.givenByNum.get(num);
      return -1;
    },
    valueAt(cell) {
      return board.givens.has(cell) ? board.givens.get(cell) : 0;
    },
  };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.f = candidateCellsFor;", ctx);
  return { n, size: ctx.f(n).size };
}

test("a dealDiff-only tier change moves label, guides, and par; the v4 code still opens the same board", () => {
  const p = makePool([
    { source: stored4[0], cell: "4-expert", dealDiff: "easy" },
  ]);
  assert.equal(core.setFreePool(p), true);
  const easyBoard = core.boardFromFreePoolRecord(p.boards[0]);
  const code = core.freeBoardCode(easyBoard);
  const decoded = core.decodeBoardCode(code);
  assert.equal(easyBoard.diff, "easy");
  assert.equal(decoded.diffKey, "expert");
  assert.equal(decoded.poolIndex, p.boards[0].index);
  assert.equal(core.parFor(easyBoard.N, easyBoard.diff), core.PAR_TABLE[36].easy);
  const easyGuides = candidateCountFor(easyBoard);
  assert.ok(easyGuides.size > 0, "Easy still paints guides from the committed dealt label's default");

  p.boards[0].dealDiff = "hard";
  assert.equal(core.setFreePool(p), true);
  const opened = core.freePoolRecordForCode(decoded);
  const hardBoard = core.boardFromFreePoolRecord(opened);
  assert.equal(opened.id, p.boards[0].id);
  assert.equal(fingerprint(hardBoard), fingerprint(easyBoard));
  assert.equal(hardBoard.diff, "hard");
  assert.equal(core.freeBoardCode(hardBoard), code);
  assert.equal(core.parFor(hardBoard.N, hardBoard.diff), core.PAR_TABLE[36].hard);
  assert.notEqual(core.PAR_TABLE[36].hard, core.PAR_TABLE[36].easy);
  assert.equal(candidateCountFor(hardBoard).size, 0, "Hard starts with guides off");
  assert.deepEqual(core.freePoolDealableRecords(4, "easy").map((r) => r.id), []);
  assert.deepEqual(core.freePoolDealableRecords(4, "hard").map((r) => r.id), [p.boards[0].id]);

  p.boards[0].dealDiff = "expert";
  assert.equal(core.setFreePool(p), true);
  const expertBoard = core.boardFromFreePoolRecord(core.freePoolRecordForCode(decoded));
  assert.equal(fingerprint(expertBoard), fingerprint(easyBoard));
  assert.equal(expertBoard.diff, "expert");
  assert.equal(core.freeBoardCode(expertBoard), code);
  assert.equal(core.parFor(expertBoard.N, expertBoard.diff), core.PAR_TABLE[36].expert);
  assert.equal(candidateCountFor(expertBoard).size, 0, "Expert starts with guides off");

  // Page scoring and bests still read the committed dealt label.
  // Glow now follows the aid setting, whose default still comes
  // from that same committed label via applyAids().
  assert.match(html, /if \(!showGlow\) return set;/);
  assert.match(html, /var guidesOn = showGlow;/);
  assert.match(html, /diff: G \? G\.diff : "medium"/);
  assert.match(html, /scoreParts\(G\.N, G\.diff,/);
  assert.match(html, /computeScore\(G\.N, G\.diff,/);
  assert.match(html, /bestKey\("best", G\.N, G\.diff\)/);
  assert.match(html, /bestKey\("besttime", G\.N, G\.diff\)/);
  assert.match(html, /function scoreParts\(count, diffKey, hints, mistakes, elapsed\) \{\s*var par = parFor\(count, diffKey\);/);
});
