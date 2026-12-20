import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { core, fingerprint } from "./helpers/puzzle.mjs";
import { repoPath } from "./helpers/repo.mjs";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

const materializeSrc = slicePlaySource("function materializePuzzle", "function commitPuzzle");
const saneUndoSrc = slicePlaySource("function saneUndoStack", "/* ============ i18n");
const loadSessionsSrc = slicePlaySource("function loadLinkSession", "function clearLinkSession");

function materialize(d) {
  const ctx = runInPlayContext(materializeSrc + "\nthis.out = materializePuzzle(d);", { d });
  return ctx.out;
}

function saneUndo(raw, cap) {
  const ctx = runInPlayContext(saneUndoSrc + "\nthis.out = saneUndoStack(raw, cap);", { raw, cap });
  return ctx.out;
}

function loadFreeSession(raw) {
  const store = new Map();
  if (raw != null) store.set("sixways.free.session", raw);
  const src = loadSessionsSrc +
    "\nfunction loadFreeSession() {\n" +
    "  try {\n    var raw = lsGet(\"sixways.free.session\");\n" +
    "    if (!raw) return null;\n    var s = JSON.parse(raw);\n" +
    "    if (!s || !s.puzzle || !s.puzzle.cells || !s.puzzle.solution) return null;\n" +
    "    return s;\n  } catch (e) { return null; }\n}\nthis.out = loadFreeSession();";
  const ctx = runInPlayContext(src, {
    lsGet(k) { return store.get(k) ?? null; }
  });
  return ctx.out;
}

function puzzleSnapshot(p) {
  return {
    cells: p.cells,
    N: p.N,
    solution: Array.from(p.solution.entries()),
    solByNum: p.solByNum,
    givens: Array.from(p.givens.entries()),
    givenByNum: Array.from(p.givenByNum.entries()),
    links: Array.from(p.links),
    side: p.side,
    diffKey: p.diff,
    seedDiff: p.seedDiff || null,
    fallback: !!p.fallback,
    unranked: !!p.unranked,
    seed32: p.seed32 != null ? p.seed32 : null,
    poolCell: p.poolCell || null,
    poolIndex: p.poolIndex != null ? p.poolIndex : null,
    version: p.version != null ? p.version : null
  };
}

function sessionFromPuzzle(p, extra = {}) {
  return {
    v: 1,
    puzzle: puzzleSnapshot(p),
    entries: [],
    hintsUsed: 0,
    mistakesCharged: 0,
    elapsedMs: 12000,
    undoStack: [],
    backward: false,
    ...extra
  };
}

describe("saved session restore (free play snapshot)", () => {
  it("materializePuzzle round-trips v2 seeded boards through JSON", () => {
    const p = core.generateSeededV2(4, "medium", 987654321);
    const snap = puzzleSnapshot(p);
    const raw = JSON.stringify(sessionFromPuzzle(p));
    const loaded = JSON.parse(raw);
    const m = materialize(loaded.puzzle);
    assert.equal(fingerprint(m), fingerprint(p));
    assert.equal(m.version, 2);
    assert.equal(m.seed32, snap.seed32);
  });

  it("materializePuzzle round-trips v4 pool boards after pool load", () => {
    const pool = JSON.parse(fs.readFileSync(repoPath("play/freeplay-pool-v1.json"), "utf8"));
    assert.equal(core.setFreePool(pool), true);
    const rec = pool.boards.find((b) => b.version === 4 && b.side === 4);
    const p = core.boardFromFreePoolRecord(rec);
    p.diff = rec.diff;
    p.version = 4;
    p.poolCell = rec.cell;
    p.poolIndex = rec.index;
    p.seed32 = null;
    const m = materialize(puzzleSnapshot(p));
    assert.equal(m.poolIndex, rec.index);
    assert.equal(m.seed32, null);
    assert.equal(m.version, 4);
    assert.equal(fingerprint(m), fingerprint(p));
  });

  it("loadFreeSession rejects corrupted or oversized-side payloads", () => {
    assert.equal(loadFreeSession(null), null);
    assert.equal(loadFreeSession("{"), null);
    assert.equal(loadFreeSession(JSON.stringify({ v: 1 })), null);
    const big = sessionFromPuzzle(core.generateSeededV2(4, "easy", 1));
    big.puzzle.side = 5;
    const parsed = JSON.parse(JSON.stringify(big));
    assert.ok(parsed.puzzle.side > 4);
    assert.equal(loadFreeSession(JSON.stringify(parsed)).puzzle.side, 5);
  });
});

describe("link session and undo sanitization", () => {
  it("loadLinkSession requires a string code", () => {
    const src = loadSessionsSrc + "\nthis.out = loadLinkSession();";
    const ctx = runInPlayContext(src, {
      lsGet() { return JSON.stringify({ v: 1, entries: [] }); }
    });
    assert.equal(ctx.out, null);
  });

  it("saneUndoStack drops malformed snapshots without throwing", () => {
    const good = JSON.stringify([[0, 1]]);
    const badType = JSON.stringify({ entries: [[0, "x"]] });
    const out = saneUndo([null, 42, good, badType, "not-json", good], 2);
    assert.equal(out.length, 2);
    assert.equal(out[0], "[[0,1]]");
    assert.equal(out[1], "[[0,1]]");
  });
});