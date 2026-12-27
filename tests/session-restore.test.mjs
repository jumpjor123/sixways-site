import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { core, fingerprint } from "./helpers/puzzle.mjs";
import { repoPath } from "./helpers/repo.mjs";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

// Production slices only — no reimplemented session/load/restore bodies.
const sessionSrc = slicePlaySource("var FREE_SESSION_KEY", "/* ---------- Timer helpers ---------- */");
const materializeSrc = slicePlaySource("function materializePuzzle", "function commitPuzzle");
const saneUndoSrc = slicePlaySource("function saneUndoStack", "/* ============ i18n");

const FREE_KEY = "sixways.free.session";
const LINK_KEY = "sixways.link.session";

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  const writes = [];
  return {
    map,
    writes,
    localStorage: {
      getItem(k) { return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { writes.push(String(k)); map.set(String(k), String(v)); },
      removeItem(k) { map.delete(String(k)); }
    }
  };
}

function bootSession(seed = {}) {
  const storage = makeStorage(seed);
  const state = {
    committed: null,
    commitCount: 0,
    refreshed: 0,
    msgs: [],
    resumedFrom: null,
    elapsedMs: 12000
  };
  const ctx = runInPlayContext(
    sessionSrc + "\n" + materializeSrc + "\n" + saneUndoSrc,
    {
      localStorage: storage.localStorage,
      lsGet(k) { return storage.localStorage.getItem(k); },
      lsSet(k, v) { storage.localStorage.setItem(k, v); },
      mode: "free",
      G: null,
      pendingLinkOpen: null,
      pendingDailyLinkDay: null,
      linkIntakeBanked: false,
      won: false,
      placed: new Map(),
      placedByNum: new Map(),
      hintsUsed: 0,
      mistakesCharged: 0,
      undoStack: [],
      workBackward: false,
      desiredSide: 4,
      desiredDiff: "medium",
      isGenerating: false,
      genTimeoutId: null,
      genSeq: 0,
      genWorker: null,
      guideActive: false,
      selectedNum: 1,
      selectedCell: -1,
      conflictBaseline: false,
      bootLinkParam: true,
      msgToken: 0,
      currentElapsedMs() { return state.elapsedMs; },
      commitPuzzle(puzzle) {
        state.committed = puzzle;
        state.commitCount++;
        ctx.G = puzzle;
      },
      applyAids() {},
      refresh() { state.refreshed++; },
      setMsg(key) { state.msgs.push(key); },
      resumeTimerFrom(ms) { state.resumedFrom = ms; },
      firstUnplacedNum() { return 1; },
      isStarterPuzzle() { return false; },
      setTimeout() { return 0; },
      clearTimeout() {}
    }
  );
  return { ctx, storage, state };
}

function firstOpenEntries(puzzle, n = 2) {
  const entries = [];
  for (const [cell, num] of puzzle.solution.entries()) {
    if (!puzzle.givens.has(cell)) {
      entries.push([cell, num]);
      if (entries.length === n) break;
    }
  }
  return entries;
}

function stampV2(p) {
  p.seedDiff = p.seedDiff || p.diff;
  p.poolCell = null;
  p.poolIndex = null;
  return p;
}

function stampV4(rec) {
  // Exactly as production materializes it — no field overrides, so a
  // core change to identity fields can't be papered over here.
  return core.boardFromFreePoolRecord(rec);
}

describe("saved session restore (production load/save/restore)", () => {
  it("saveFreeProgress writes the literal free-session key", () => {
    const { ctx, storage } = bootSession();
    const p = stampV2(core.generateSeededV2(4, "medium", 987654321));
    ctx.G = p;
    ctx.placed = new Map(firstOpenEntries(p));
    ctx.hintsUsed = 2;
    ctx.saveFreeProgress();
    assert.ok(storage.map.has(FREE_KEY), "existing players' saves live at sixways.free.session");
    assert.deepEqual(storage.writes, [FREE_KEY]);
    const saved = JSON.parse(storage.map.get(FREE_KEY));
    assert.equal(saved.puzzle.version, 2);
    assert.equal(saved.puzzle.seed32, p.seed32);
    assert.equal(saved.hintsUsed, 2);
    assert.equal(saved.puzzle.cells.length, p.cells.length);
  });

  it("saveFreeProgress in link mode writes sixways.link.session with code+progress only", () => {
    const { ctx, storage } = bootSession();
    const p = stampV2(core.generateSeededV2(4, "easy", 424242));
    ctx.G = p;
    ctx.linkSessionActive = true;
    ctx.activeLinkCode = "84xdwt5hc";
    ctx.placed = new Map(firstOpenEntries(p, 1));
    ctx.hintsUsed = 1;
    ctx.saveFreeProgress();
    assert.ok(storage.map.has(LINK_KEY));
    assert.equal(storage.map.has(FREE_KEY), false);
    assert.deepEqual(storage.writes, [LINK_KEY]);
    const saved = JSON.parse(storage.map.get(LINK_KEY));
    assert.equal(saved.code, "84xdwt5hc");
    assert.equal(saved.puzzle, undefined);
    assert.equal(saved.hintsUsed, 1);
    assert.ok(Array.isArray(saved.entries));
  });

  it("loadFreeSession returns a payload seeded under the literal key", () => {
    const p = stampV2(core.generateSeededV2(4, "medium", 111));
    const { ctx: saver, storage } = bootSession();
    saver.G = p;
    saver.saveFreeProgress();
    const raw = storage.map.get(FREE_KEY);
    const { ctx } = bootSession({ [FREE_KEY]: raw });
    const loaded = ctx.loadFreeSession();
    assert.ok(loaded);
    assert.equal(loaded.puzzle.seed32, p.seed32);
    assert.equal(loaded.puzzle.version, 2);
  });

  it("loadFreeSession rejects missing, corrupt, and incomplete payloads", () => {
    assert.equal(bootSession().ctx.loadFreeSession(), null);
    assert.equal(bootSession({ [FREE_KEY]: "{" }).ctx.loadFreeSession(), null);
    assert.equal(bootSession({ [FREE_KEY]: JSON.stringify({ v: 1 }) }).ctx.loadFreeSession(), null);
    assert.equal(bootSession({
      [FREE_KEY]: JSON.stringify({ v: 1, puzzle: { cells: [] } })
    }).ctx.loadFreeSession(), null);
    assert.equal(bootSession({
      [FREE_KEY]: JSON.stringify({ v: 1, puzzle: { solution: [] } })
    }).ctx.loadFreeSession(), null);
  });

  it("restoreFreeSession refuses side > 4 without committing or touching storage", () => {
    const p = stampV2(core.generateSeededV2(4, "easy", 7));
    const { ctx: saver, storage: savedStore } = bootSession();
    saver.G = p;
    saver.saveFreeProgress();
    const payload = JSON.parse(savedStore.map.get(FREE_KEY));
    payload.puzzle.side = 5;
    const raw = JSON.stringify(payload);
    const { ctx, storage, state } = bootSession({ [FREE_KEY]: raw });
    const loaded = ctx.loadFreeSession();
    assert.ok(loaded, "the loader itself does not apply the size guard");
    assert.equal(loaded.puzzle.side, 5);
    assert.equal(ctx.restoreFreeSession(), false);
    assert.equal(state.commitCount, 0);
    assert.equal(state.committed, null);
    assert.equal(storage.map.get(FREE_KEY), raw);
  });

  it("restoreFreeSession commits the materialized board and re-applies progress", () => {
    const p = stampV2(core.generateSeededV2(4, "hard", 13579));
    const entries = firstOpenEntries(p, 2);
    const saver = bootSession();
    saver.ctx.G = p;
    saver.ctx.placed = new Map(entries);
    saver.ctx.hintsUsed = 3;
    saver.state.elapsedMs = 45000;
    saver.ctx.saveFreeProgress();
    const { ctx, state } = bootSession({ [FREE_KEY]: saver.storage.map.get(FREE_KEY) });
    assert.equal(ctx.restoreFreeSession(), true);
    assert.equal(state.commitCount, 1);
    assert.equal(fingerprint(state.committed), fingerprint(p));
    assert.equal(state.committed.version, 2);
    assert.equal(state.committed.seed32, p.seed32);
    assert.equal(ctx.hintsUsed, 3);
    assert.equal(state.resumedFrom, 45000);
    assert.equal(ctx.placed.size, entries.length);
    for (const [cell, num] of entries) assert.equal(ctx.placed.get(cell), num);
  });

  it("round-trips a v2 seeded side-4 board through save, storage, and restore", () => {
    const p = stampV2(core.generateSeededV2(4, "medium", 987654321));
    const { ctx: saver, storage } = bootSession();
    saver.G = p;
    saver.saveFreeProgress();
    const { ctx, state } = bootSession({ [FREE_KEY]: storage.map.get(FREE_KEY) });
    assert.equal(ctx.restoreFreeSession(), true);
    assert.equal(fingerprint(state.committed), fingerprint(p));
    assert.equal(state.committed.version, 2);
    assert.equal(state.committed.seed32, p.seed32);
    assert.equal(state.committed.poolIndex, null);
  });

  it("round-trips a v4 pool board through save, storage, and restore", () => {
    const pool = JSON.parse(fs.readFileSync(repoPath("play/freeplay-pool-v1.json"), "utf8"));
    assert.equal(core.setFreePool(pool), true);
    const rec = pool.boards.find((b) => b.version === 4 && b.side === 4);
    assert.ok(rec, "shipped pool carries a side-4 v4 record");
    const p = stampV4(rec);
    const { ctx: saver, storage } = bootSession();
    saver.G = p;
    saver.saveFreeProgress();
    const saved = JSON.parse(storage.map.get(FREE_KEY));
    assert.equal(saved.puzzle.version, 4);
    assert.equal(saved.puzzle.poolIndex, rec.index);
    assert.equal(saved.puzzle.poolCell, rec.cell);
    const { ctx, state } = bootSession({ [FREE_KEY]: storage.map.get(FREE_KEY) });
    assert.equal(ctx.restoreFreeSession(), true);
    assert.equal(fingerprint(state.committed), fingerprint(p));
    assert.equal(state.committed.version, 4);
    assert.equal(state.committed.poolIndex, rec.index);
    assert.equal(state.committed.poolCell, rec.cell);
    assert.equal(state.committed.seed32, null);
  });
});

describe("link session and undo sanitization", () => {
  it("loadLinkSession returns a valid code payload seeded under the literal key", () => {
    const raw = JSON.stringify({ v: 1, code: "84xdwt5hc", entries: [] });
    const { ctx } = bootSession({ [LINK_KEY]: raw });
    const loaded = ctx.loadLinkSession();
    assert.ok(loaded, "literal sixways.link.session key must resolve LINK_SESSION_KEY");
    assert.equal(loaded.code, "84xdwt5hc");
    assert.equal(loaded.v, 1);
  });

  it("loadLinkSession rejects missing code, non-string code, and corrupt JSON", () => {
    assert.equal(bootSession().ctx.loadLinkSession(), null);
    assert.equal(bootSession({
      [LINK_KEY]: JSON.stringify({ v: 1, entries: [] })
    }).ctx.loadLinkSession(), null);
    assert.equal(bootSession({
      [LINK_KEY]: JSON.stringify({ v: 1, code: 12 })
    }).ctx.loadLinkSession(), null);
    assert.equal(bootSession({ [LINK_KEY]: "{" }).ctx.loadLinkSession(), null);
  });

  it("saneUndoStack keeps the newest distinct survivors and accepts object form", () => {
    const { ctx } = bootSession();
    const oldest = JSON.stringify([[0, 1]]);
    const middle = JSON.stringify([[2, 3]]);
    const newest = JSON.stringify([[4, 5]]);
    const objectForm = JSON.stringify({ entries: [[6, 7]] });
    const malformed = JSON.stringify({ entries: [[0, "x"]] });
    const out = ctx.saneUndoStack(
      [null, 42, oldest, "not-json", malformed, middle, objectForm, newest],
      2
    );
    assert.equal(out.length, 2);
    assert.equal(out[0], objectForm);
    assert.equal(out[1], newest);
    const accepted = ctx.saneUndoStack([objectForm], 4);
    assert.equal(accepted.length, 1);
    assert.equal(accepted[0], objectForm);
  });
});
