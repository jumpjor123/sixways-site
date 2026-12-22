import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import vm from "node:vm";
import { core, pool, html, fingerprint, makePool, seeded4, stored4 } from "./helpers/pool.mjs";

/* Adversarial probes for PR #10. These try to break identity,
   dealing, link opening, restore, and corrupt-pool handling.
   Production code is not patched here. */

const DIFFS = ["easy", "medium", "hard", "expert"];
const loadShipped = () => assert.equal(core.setFreePool(pool), true);
const decode = (code) => {
  const dec = core.decodeBoardCode(code);
  assert.equal(dec.ok, true, code);
  return dec;
};
const open = (code) => {
  const dec = decode(code);
  const rec = core.freePoolRecordForCode(dec);
  return { dec, rec, puzzle: rec && core.boardFromFreePoolRecord(rec) };
};

test("identity fields stay cell-for-cell identical to main", () => {
  // Pin the identity payload captured from main. CI checkouts do not
  // include origin/main, so the suite cannot git-show that tree.
  const ident = ["cell", "index", "side", "diff", "version", "seed32", "originDiff", "originCell", "originIndex", "givens", "links", "solution"];
  const payload = JSON.stringify(pool.boards.map((b) => Object.fromEntries(ident.map((k) => [k, b[k]]))));
  assert.equal(pool.boards.length, 2807);
  assert.equal(createHash("sha256").update(payload).digest("hex"),
    "c009b20a8a546a6098f3194a9cf9e206ce38ea8e8c49602dbbe7e83c8531f425");
});

test("every shipped v4 code minted on main still opens the same stored board", () => {
  loadShipped();
  const stored = pool.boards.filter((b) => b.version === 4);
  assert.equal(stored.length, 280);
  for (const rec of stored) {
    const mainMint = core.encodeBoardCode({
      mode: "free", side: rec.side, diffKey: rec.diff, poolIndex: rec.index, version: 4,
    });
    const board = core.boardFromFreePoolRecord(rec);
    assert.equal(core.freeBoardCode(board), mainMint);
    const { rec: opened, puzzle } = open(mainMint);
    assert.equal(opened.id, rec.id);
    assert.equal(fingerprint(puzzle), fingerprint(board));
  }
});

test("v4 codes name identity even after dealDiff and retirement change", () => {
  const p = makePool([
    { source: stored4[0], cell: "4-expert", dealDiff: "easy", retired: true },
    { source: stored4[1], cell: "4-easy", dealDiff: "expert" },
    { source: stored4[2], cell: "4-hard", dealDiff: "medium" },
  ]);
  assert.equal(core.setFreePool(p), true);
  const retired = core.boardFromFreePoolRecord(p.boards[0]);
  const live = core.boardFromFreePoolRecord(p.boards[1]);
  const retiredOpen = open(core.freeBoardCode(retired));
  const liveOpen = open(core.freeBoardCode(live));
  assert.equal(retiredOpen.dec.diffKey, "expert");
  assert.equal(retiredOpen.rec.id, 0);
  assert.equal(retiredOpen.puzzle.diff, "easy");
  assert.equal(fingerprint(retiredOpen.puzzle), fingerprint(retired));
  assert.equal(liveOpen.dec.diffKey, "easy");
  assert.equal(liveOpen.rec.id, 1);
  assert.equal(liveOpen.puzzle.diff, "expert");
  assert.deepEqual(core.freePoolDealableRecords(4, "easy").map((r) => r.id), []);
  assert.deepEqual(core.freePoolDealableRecords(4, "expert").map((r) => r.id), [1]);
  assert.deepEqual(core.freePoolDealableRecords(4, "medium").map((r) => r.id), [2]);
});

test("a v4 code aimed at a seeded index opens nothing, never the v2 board", () => {
  loadShipped();
  const seeded = pool.boards.find((b) => b.cell === "4-easy" && b.version === 2);
  const code = core.encodeBoardCode({
    mode: "free", side: 4, diffKey: "easy", poolIndex: seeded.index, version: 4,
  });
  const rec = core.freePoolRecord("4-easy", seeded.index);
  assert.equal(rec.version, 2);
  assert.equal(core.freePoolRecordForCode(decode(code)), null);
});

test("v1 codes never resolve through the pool, even when the seed matches a v2 record", () => {
  loadShipped();
  const rec = pool.boards.find((b) => b.version === 2 && b.side === 4);
  const v1 = core.encodeBoardCode({
    mode: "free", side: rec.side, diffKey: rec.originDiff, seed32: rec.seed32, version: 1,
  });
  const v2 = core.encodeBoardCode({
    mode: "free", side: rec.side, diffKey: rec.originDiff, seed32: rec.seed32, version: 2,
  });
  assert.equal(core.freePoolRecordForCode(decode(v1)), null);
  assert.equal(core.freePoolRecordForCode(decode(v2)).id, rec.id);
  const v1Board = core.generateSeeded(rec.side, rec.originDiff, rec.seed32);
  const v2Board = core.boardFromFreePoolRecord(rec);
  assert.notEqual(fingerprint(v1Board), fingerprint(v2Board));
});

test("free-play version 3 stays future-version and never opens a pool board", () => {
  loadShipped();
  const minted = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "easy", seed32: 99, version: 3 });
  const dec = core.decodeBoardCode(minted);
  assert.equal(dec.ok, false);
  assert.equal(dec.reason, "future-version");
  assert.equal(core.freePoolRecordForCode(dec), null);
});

test("every origin/label mismatch still codes as origin and plays as dealDiff", () => {
  loadShipped();
  const mismatched = pool.boards.filter((b) => b.version === 2 && b.originDiff !== b.dealDiff);
  assert.ok(mismatched.length > 165);
  for (const rec of mismatched) {
    const board = core.boardFromFreePoolRecord(rec);
    const { dec, rec: opened, puzzle } = open(core.freeBoardCode(board));
    assert.equal(dec.version, 2);
    assert.equal(dec.diffKey, rec.originDiff);
    assert.equal(opened.id, rec.id);
    assert.equal(puzzle.diff, rec.dealDiff);
    assert.equal(fingerprint(puzzle), fingerprint(board));
  }
});

test("the 165 Easy-labelled origin Hard/Expert boards regenerate cell for cell", () => {
  loadShipped();
  const affected = pool.boards.filter((b) =>
    b.version === 2 && b.dealDiff === "easy" && ["hard", "expert"].includes(b.originDiff));
  assert.equal(affected.length, 165);
  // Side 6 regeneration is tens of seconds per board, so the ship
  // suite regenerates every affected 36-cell board and one board
  // from each larger size. The review log records the wider sample.
  const regen = [
    ...affected.filter((b) => b.side === 4),
    affected.find((b) => b.side === 5),
    affected.find((b) => b.side === 6),
  ];
  for (const rec of regen) {
    assert.equal(
      fingerprint(core.generateSeededV2(rec.side, rec.originDiff, rec.seed32)),
      fingerprint(core.boardFromFreePoolRecord(rec)),
      rec.cell + "/" + rec.index,
    );
  }
});

test("seeded boards on sides 5 and 6 regenerate from origin, not dealDiff", () => {
  loadShipped();
  const sample = [5, 6].map((side) =>
    pool.boards.find((b) => b.version === 2 && b.side === side && b.originDiff !== b.dealDiff));
  for (const rec of sample) {
    const stored = core.boardFromFreePoolRecord(rec);
    assert.equal(
      fingerprint(core.generateSeededV2(rec.side, rec.originDiff, rec.seed32)),
      fingerprint(stored),
      rec.cell + "/" + rec.index,
    );
  }
});

test("retired boards stay closed to every recycling tier, including after relabel", () => {
  const p = makePool(seeded4.slice(0, 6).map((source, i) => ({
    source,
    cell: "4-hard",
    dealDiff: i < 3 ? "easy" : "medium",
    retired: i === 0 || i === 3,
  })));
  assert.equal(core.setFreePool(p), true);
  const ids = (diff, recent, session) =>
    core.freePoolEligibleRecords(4, diff, recent, new Set(session)).map((r) => r.id);
  assert.deepEqual(ids("easy", [], []), [1, 2]);
  assert.deepEqual(ids("easy", [1, 2], []), [1]);
  assert.deepEqual(ids("easy", [1, 2], [1, 2]), [1]);
  assert.deepEqual(ids("medium", [], []), [4, 5]);
  assert.ok(!ids("easy", [0, 1, 2], [0, 1, 2]).includes(0));
  assert.ok(!ids("medium", [3, 4, 5], [3, 4, 5]).includes(3));
});

test("an empty label stays empty in every tier and does not leak another label", () => {
  const p = makePool([
    { source: stored4[0], cell: "4-easy", dealDiff: "easy", retired: true },
    { source: stored4[1], cell: "4-easy", dealDiff: "medium" },
    { source: seeded4[0], cell: "4-hard", dealDiff: "hard" },
  ]);
  assert.equal(core.setFreePool(p), true);
  for (const [recent, session] of [[[], []], [[0], []], [[0], [0]]]) {
    assert.deepEqual(core.freePoolEligibleRecords(4, "easy", recent, new Set(session)), []);
  }
  assert.deepEqual(core.freePoolDealableRecords(4, "medium").map((r) => r.id), [1]);
  assert.deepEqual(core.freePoolDealableRecords(4, "hard").map((r) => r.id), [2]);
  assert.deepEqual(core.freePoolDealableRecords(5, "easy"), []);
});

test("corrupt pools are refused and the previously loaded pool stays live", () => {
  const good = makePool([
    { source: stored4[0], cell: "4-easy" },
    { source: seeded4[0], cell: "4-medium" },
  ]);
  assert.equal(core.setFreePool(good), true);
  const before = core.freePoolDealableRecords(4, "easy").map((r) => r.id);
  const wreck = (mutate) => {
    const p = structuredClone(good);
    mutate(p);
    assert.equal(core.setFreePool(p), false);
    assert.deepEqual(core.freePoolDealableRecords(4, "easy").map((r) => r.id), before);
    assert.equal(core.freePoolRecordById(0).cell, "4-easy");
  };
  wreck((p) => { p.poolFormat = 1; });
  wreck((p) => { p.boards = []; });
  wreck((p) => { p.boards[0].solution = p.boards[0].solution.slice(1); });
  wreck((p) => { p.boards[0].givens[0][1] = 999; });
  wreck((p) => { p.cells["4-easy"] = 99; });
  wreck((p) => { delete p.boards[0].dealDiff; });
  wreck((p) => { p.boards[1].seed32 = null; });
  wreck((p) => { p.nextId = 0; });
  wreck((p) => { p.boards[0].retired = 1; });
  wreck((p) => { p.boards[0].links = ["0-99"]; });
  // Hash checking lives in the page loader, not setFreePool. A
  // self-consistent boards payload with a wrong digest still loads
  // here; the page pin is what rejects a swapped file.
  const hashed = structuredClone(good);
  hashed.sha256 = "0".repeat(64);
  assert.equal(core.setFreePool(hashed), true);
});

test("a format-1 pool is refused by the schema-2 loader", () => {
  const format1 = structuredClone(pool);
  format1.poolFormat = 1;
  delete format1.nextId;
  for (const rec of format1.boards) {
    delete rec.id;
    delete rec.dealDiff;
    delete rec.retired;
    delete rec.calibration;
  }
  loadShipped();
  assert.equal(core.setFreePool(format1), false);
  assert.equal(core.freePoolLoaded(), true);
  assert.equal(core.freePoolDealableRecords(4, "easy").length > 0, true);
});

test("page link opening asks the pool for version 2 and version 4, never version 1", () => {
  const start = html.indexOf("function openLinkBoard(dec)");
  const end = html.indexOf("function openSeededLinkBoard", start);
  assert.ok(start > 0 && end > start);
  const src = html.slice(start, end);
  assert.match(src, /if \(dec\.version === 4 \|\| dec\.version === 2\)/);
  assert.match(src, /freePoolRecordForCode\(dec\)/);
  assert.match(src, /boardFromFreePoolRecord\(rec\)/);
  assert.match(src, /if \(dec\.version === 4\) \{ isGenerating = false; failLinkOpen\(\); return; \}/);
  assert.match(src, /openSeededLinkBoard\(dec, requestId\);/);
  const seeded = html.slice(end, html.indexOf("function stripLinkParam", end));
  assert.match(seeded, /dec\.version === 2 \? generateSeededV2/);
  assert.match(seeded, /generateSeeded\(dec\.side, dec\.diffKey, dec\.seed32\)/);
  assert.doesNotMatch(src, /dec\.version === 1/);
});

test("a restored main-era session without poolId still shares the board on screen", () => {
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

  const storedSave = ctx.f({
    cells: [], N: 36, solution: [], solByNum: [], givens: [], givenByNum: [], links: [],
    side: 4, diffKey: "easy", version: 4, seed32: null,
    poolCell: "4-expert", poolIndex: 0,
  });
  assert.equal(storedSave.poolId, null);
  const storedCode = core.freeBoardCode(storedSave);
  assert.equal(decode(storedCode).diffKey, "expert");
  assert.equal(open(storedCode).rec.id, 0);

  const seeded = pool.boards.find((b) => b.version === 2 && b.dealDiff === "easy" && b.originDiff === "hard");
  const seededSave = ctx.f({
    cells: [], N: 36, solution: [], solByNum: [], givens: [], givenByNum: [], links: [],
    side: seeded.side, diffKey: "easy", version: 2, seed32: seeded.seed32, seedDiff: seeded.originDiff,
    poolCell: seeded.cell, poolIndex: seeded.index,
  });
  const seededCode = core.freeBoardCode(seededSave);
  assert.equal(decode(seededCode).diffKey, "hard");
  loadShipped();
  assert.equal(open(seededCode).rec.id, seeded.id);
  assert.equal(open(seededCode).puzzle.diff, "easy");
});

test("restore keeps the saved played label; a fresh link open uses the current label", () => {
  const p = makePool([
    { source: stored4[0], cell: "4-expert", dealDiff: "medium" },
  ]);
  assert.equal(core.setFreePool(p), true);
  const start = html.indexOf("function materializePuzzle(d) {");
  const src = html.slice(start, html.indexOf("\nfunction commitPuzzle", start));
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.f = materializePuzzle;", ctx);
  const restored = ctx.f({
    cells: [], N: 36, solution: [], solByNum: [], givens: [], givenByNum: [], links: [],
    side: 4, diffKey: "easy", version: 4, seed32: null,
    poolCell: "4-expert", poolIndex: 0, poolId: 0,
  });
  // Free-session restore rematerializes the snapshot, including the
  // label the player was looking at when the game was saved.
  assert.equal(restored.diff, "easy");
  const opened = core.boardFromFreePoolRecord(p.boards[0]);
  assert.equal(opened.diff, "medium");
  assert.equal(core.freeBoardCode(restored), core.freeBoardCode(opened));
});

test("recent-list sanitizer keeps retired ids and drops unknown ids", () => {
  const p = makePool([
    { source: seeded4[0], cell: "4-easy", retired: true },
    { source: seeded4[1], cell: "4-easy" },
  ]);
  assert.equal(core.setFreePool(p), true);
  const start = html.indexOf("var freePoolSessionDealt");
  const src = html.slice(start, html.indexOf("function eligibleFreePoolRecords", start));
  const ctx = {
    localStorage: { getItem: () => JSON.stringify({ "4-easy": [0, 1, 99, 1] }) },
    freePoolRecordById: core.freePoolRecordById,
  };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.f = freePoolRecentMap;", ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.f())), { "4-easy": [0, 1] });
});

test("dealer eligibility follows current label across identity cells", () => {
  const stored5 = pool.boards.find((b) => b.version === 4 && b.side === 5);
  const p = makePool([
    { source: stored4[0], cell: "4-expert", dealDiff: "easy" },
    { source: stored4[1], cell: "4-easy", dealDiff: "easy" },
    { source: stored5, cell: "5-easy", dealDiff: "easy" },
  ]);
  assert.equal(core.setFreePool(p), true);
  assert.deepEqual(core.freePoolDealableRecords(4, "easy").map((r) => r.id).sort(), [0, 1]);
  assert.deepEqual(core.freePoolDealableRecords(4, "expert").map((r) => r.id), []);
  assert.deepEqual(core.freePoolDealableRecords(5, "easy").map((r) => r.id), [2]);
});

test("v2 lookup keys origin difficulty, not the current label", () => {
  const a = seeded4.find((b) => b.originDiff === "hard") || seeded4[0];
  const b = seeded4.find((x) => x.seed32 !== a.seed32) || seeded4[1];
  const p = makePool([
    { source: a, cell: "4-easy", dealDiff: "easy" },
    { source: b, cell: "4-hard", dealDiff: "hard" },
  ]);
  // Force a label/origin split the lookup must ignore.
  p.boards[0].originDiff = a.originDiff;
  p.boards[0].dealDiff = "easy";
  assert.equal(core.setFreePool(p), true);
  const originCode = core.encodeBoardCode({
    mode: "free", side: 4, diffKey: p.boards[0].originDiff, seed32: p.boards[0].seed32, version: 2,
  });
  const labelCode = core.encodeBoardCode({
    mode: "free", side: 4, diffKey: "easy", seed32: p.boards[0].seed32, version: 2,
  });
  assert.equal(core.freePoolRecordForCode(decode(originCode)).id, 0);
  if (p.boards[0].originDiff !== "easy") {
    assert.equal(core.freePoolRecordForCode(decode(labelCode)), null);
  }
});

test("BEST_EPOCH stays 0 and the draft French note still names Défi du jour", () => {
  assert.match(html, /var BEST_EPOCH = 0;/);
  const start = html.indexOf("\"toastBestReset\":");
  const second = html.indexOf("\"toastBestReset\":", start + 1);
  assert.ok(start > 0 && second > start);
  const french = html.slice(second, html.indexOf("\n", second));
  assert.match(french, /Défi du jour/);
  assert.doesNotMatch(french, /Course du jour|course quotidienne/);
});
