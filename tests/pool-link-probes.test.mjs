import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { core, fingerprint } from "./helpers/puzzle.mjs";
import { repoPath } from "./helpers/repo.mjs";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

// Page-level probes for pool links. Schema 2 moved identity minting
// and lookup into freeBoardCode / freePoolRecordForCode; the page
// still owns openLinkBoard, intakeLink, and currentBoardCode.

const sessionSrc = slicePlaySource("var FREE_SESSION_KEY", "/* ---------- Timer helpers ---------- */");
const materializeSrc = slicePlaySource("function materializePuzzle", "function commitPuzzle");
const saneUndoSrc = slicePlaySource("function saneUndoStack", "/* ============ i18n");
const currentCodeSrc = slicePlaySource("function currentBoardCode", "function currentBoardLink");
const openLinkSrc = slicePlaySource("function openLinkBoard", "function stripLinkParam");
const intakeSrc = slicePlaySource("function stripLinkParam", "function bootFromLink");

const pool = JSON.parse(fs.readFileSync(repoPath("play/freeplay-pool-v1.json"), "utf8"));
assert.equal(core.setFreePool(pool), true);

function findV2Side4() {
  const rec = pool.boards.find((b) => b.version === 2 && b.side === 4);
  assert.ok(rec, "shipped pool carries a side-4 v2 record");
  return rec;
}

function findV4Side4() {
  const rec = pool.boards.find((b) => b.version === 4 && b.side === 4);
  assert.ok(rec, "shipped pool carries a side-4 v4 record");
  return rec;
}

function findV2OriginMismatch() {
  const rec = pool.boards.find((b) =>
    b.version === 2 && b.side === 4 && b.originDiff && b.originDiff !== b.dealDiff
  );
  assert.ok(rec, "shipped pool carries a side-4 v2 record whose dealt label differs from originDiff");
  assert.notEqual(rec.originDiff, rec.dealDiff);
  return rec;
}

function makeTimers() {
  let nextId = 1;
  const pending = [];
  return {
    pending,
    setTimeout(fn, ms) {
      const id = nextId++;
      pending.push({ id, fn, ms: ms || 0 });
      return id;
    },
    clearTimeout(id) {
      const i = pending.findIndex((t) => t.id === id);
      if (i >= 0) pending.splice(i, 1);
    },
    async flush() {
      while (pending.length) {
        pending.sort((a, b) => a.ms - b.ms);
        const job = pending.shift();
        job.fn();
        await Promise.resolve();
        await Promise.resolve();
      }
    }
  };
}

function bootProbe() {
  const timers = makeTimers();
  const store = new Map();
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(k); }
  };
  const capture = {
    committed: null,
    commitCount: 0,
    finished: 0,
    failed: 0,
    toasts: [],
    poolCalls: 0
  };
  const outgoing = { sentinel: true, side: 4, diff: "easy" };

  function freePoolRecordForCode(dec) {
    capture.poolCalls++;
    return core.freePoolRecordForCode(dec);
  }

  const ctx = runInPlayContext(
    [
      sessionSrc,
      materializeSrc,
      saneUndoSrc,
      currentCodeSrc,
      openLinkSrc,
      intakeSrc
    ].join("\n"),
    {
      localStorage,
      lsGet(k) { return localStorage.getItem(k); },
      lsSet(k, v) { localStorage.setItem(k, v); },
      document: {
        getElementById() { return { disabled: false }; }
      },
      history: { replaceState() {} },
      location: { pathname: "/play/", search: "" },
      window: {},
      mode: "free",
      G: outgoing,
      dailyDay: null,
      pendingLinkOpen: null,
      pendingDailyLinkDay: null,
      linkIntakeBanked: false,
      bootLinkParam: false,
      won: false,
      placed: new Map(),
      placedByNum: new Map(),
      hintsUsed: 0,
      mistakesCharged: 0,
      undoStack: [],
      workBackward: false,
      desiredSide: 4,
      desiredDiff: "medium",
      genSeq: 0,
      isGenerating: false,
      genTimeoutId: null,
      genWorker: null,
      genNoteState: { kind: "puzzle" },
      guideActive: false,
      selectedNum: 1,
      selectedCell: -1,
      conflictBaseline: false,
      msgToken: 0,
      freePoolSettledPromise: Promise.resolve(),
      freePoolRecordForCode,
      freeBoardCode: core.freeBoardCode,
      boardFromFreePoolRecord: core.boardFromFreePoolRecord,
      generateSeeded: core.generateSeeded,
      generateSeededV2: core.generateSeededV2,
      decodeBoardCode: core.decodeBoardCode,
      encodeBoardCode: core.encodeBoardCode,
      dailyVersionForDay: core.dailyVersionForDay,
      ensureWorker() { return null; },
      renderGenNote() {},
      setBoardStatus() {},
      hideToast() {},
      showToast(key) { capture.toasts.push(key); },
      setModeChrome() {},
      freezeTimer() {},
      saveDailyProgress() {},
      newDailyGame() {},
      bankStoredFreeSession() { return false; },
      restoreBankedGame() { return false; },
      commitPuzzle(puzzle) {
        capture.committed = puzzle;
        capture.commitCount++;
        ctx.G = puzzle;
      },
      applyAids() {},
      finishLinkOpen() { capture.finished++; },
      failLinkOpen() { capture.failed++; },
      refresh() {},
      setMsg() {},
      resumeTimerFrom() {},
      firstUnplacedNum() { return 1; },
      isStarterPuzzle() { return false; },
      currentElapsedMs() { return 0; },
      setTimeout: timers.setTimeout,
      clearTimeout: timers.clearTimeout
    }
  );

  return { ctx, capture, timers, store, outgoing };
}

async function settle(harness) {
  await Promise.resolve();
  await Promise.resolve();
  await harness.timers.flush();
  await Promise.resolve();
}

describe("pool link probes", () => {
  it("a v4 code aimed at a seeded index opens nothing; a real v4 record commits", async () => {
    const v2 = findV2Side4();
    const forged = core.encodeBoardCode({
      mode: "free", side: v2.side, diffKey: v2.diff, poolIndex: v2.index, version: 4
    });
    const forgedDec = core.decodeBoardCode(forged);
    assert.equal(forgedDec.ok, true);
    assert.equal(forgedDec.version, 4);
    assert.equal(forgedDec.poolIndex, v2.index);

    const miss = bootProbe();
    miss.ctx.openLinkBoard(forgedDec);
    await settle(miss);
    assert.equal(miss.capture.failed, 1);
    assert.equal(miss.capture.finished, 0);
    assert.equal(miss.capture.commitCount, 0);
    assert.equal(miss.ctx.G, miss.outgoing);
    assert.ok(miss.capture.poolCalls >= 1, "v4 open consults the pool");

    const v4 = findV4Side4();
    const real = core.encodeBoardCode({ mode: "free", side: v4.side, diffKey: v4.diff, poolIndex: v4.index, version: 4 });
    assert.equal(core.freeBoardCode(core.boardFromFreePoolRecord(v4)), real);
    const realDec = core.decodeBoardCode(real);
    const hit = bootProbe();
    hit.ctx.openLinkBoard(realDec);
    await settle(hit);
    assert.equal(hit.capture.failed, 0);
    assert.equal(hit.capture.finished, 1);
    assert.equal(hit.capture.commitCount, 1);
    assert.equal(
      fingerprint(hit.capture.committed),
      fingerprint(core.boardFromFreePoolRecord(v4))
    );
    assert.equal(hit.capture.committed.diff, v4.dealDiff);
    assert.equal(hit.capture.committed.poolId, v4.id);
  });

  it("a v1 code never resolves through the pool, even on a seed collision", async () => {
    // Scan rather than pin the first record: a future pool rebuild
    // could put a zero-edit board first, where v1 and v2 coincide.
    let rec = null, origin = null, poolBoard = null, v1Board = null;
    for (const candidate of pool.boards) {
      if (candidate.version !== 2 || candidate.side !== 4) continue;
      const o = candidate.originDiff || candidate.diff;
      const v1 = core.generateSeeded(candidate.side, o, candidate.seed32);
      const shipped = core.boardFromFreePoolRecord(candidate);
      if (v1 && fingerprint(v1) !== fingerprint(shipped)) {
        rec = candidate; origin = o; poolBoard = shipped; v1Board = v1; break;
      }
    }
    assert.ok(rec, "some side-4 v2 record differs from the v1 board for its seed");

    const code = core.encodeBoardCode({
      mode: "free", side: rec.side, diffKey: origin, seed32: rec.seed32, version: 1
    });
    const dec = core.decodeBoardCode(code);
    assert.equal(dec.ok, true);
    assert.equal(dec.version, 1);
    assert.equal(dec.seed32, rec.seed32);

    const h = bootProbe();
    h.ctx.openLinkBoard(dec);
    await settle(h);
    assert.equal(h.capture.poolCalls, 0);
    assert.equal(h.capture.failed, 0);
    assert.equal(h.capture.commitCount, 1);
    assert.equal(fingerprint(h.capture.committed), fingerprint(v1Board));
    assert.notEqual(fingerprint(h.capture.committed), fingerprint(poolBoard));
  });

  it("free v3 stays future-version through production intakeLink", async () => {
    const v3 = core.encodeBoardCode({
      mode: "free", side: 4, diffKey: "medium", seed32: 12345, version: 3
    });
    assert.equal(typeof v3, "string");
    const decoded = core.decodeBoardCode(v3);
    assert.equal(decoded.ok, false);
    assert.equal(decoded.reason, "future-version");

    const h = bootProbe();
    const handled = h.ctx.intakeLink(v3, true);
    assert.equal(handled, false);
    await settle(h);
    assert.deepEqual(h.capture.toasts, ["linkFutureVersion"]);
    assert.equal(h.capture.poolCalls, 0);
    assert.equal(h.capture.commitCount, 0);
    assert.equal(h.capture.finished, 0);
    assert.equal(h.ctx.G, h.outgoing);

    const v2 = findV2Side4();
    const origin = v2.originDiff || v2.diff;
    const okCode = core.encodeBoardCode({
      mode: "free", side: v2.side, diffKey: origin, seed32: v2.seed32, version: 2
    });
    const ok = bootProbe();
    assert.equal(ok.ctx.intakeLink(okCode, true), true);
    await settle(ok);
    assert.equal(ok.capture.commitCount, 1, "positive control: a valid v2 link commits");
    assert.equal(ok.capture.failed, 0);
    assert.equal(ok.capture.committed.diff, v2.dealDiff);
    assert.equal(ok.capture.committed.poolId, v2.id);
  });

  it("a restored session still mints its identity code", () => {
    const v4 = findV4Side4();
    const v4Board = core.boardFromFreePoolRecord(v4);
    const v4Code = core.encodeBoardCode({ mode: "free", side: v4.side, diffKey: v4.diff, poolIndex: v4.index, version: 4 });
    const v4h = bootProbe();
    v4h.ctx.G = v4Board;
    v4h.ctx.saveFreeProgress();
    const v4raw = v4h.store.get("sixways.free.session");
    assert.ok(v4raw);
    const saved = JSON.parse(v4raw);
    assert.equal(saved.puzzle.poolId, v4.id);
    assert.equal(saved.puzzle.poolCell, v4.cell);
    const v4restore = bootProbe();
    v4restore.store.set("sixways.free.session", v4raw);
    assert.equal(v4restore.ctx.restoreFreeSession(), true);
    assert.equal(v4restore.ctx.G.poolId, v4.id);
    const mintedV4 = v4restore.ctx.currentBoardCode();
    assert.equal(mintedV4, v4Code);
    const mintedV4Dec = core.decodeBoardCode(mintedV4);
    assert.equal(mintedV4Dec.poolIndex, v4.index);
    assert.equal(mintedV4Dec.side + "-" + mintedV4Dec.diffKey, v4.cell);

    const seeded = findV2OriginMismatch();
    const seededBoard = core.boardFromFreePoolRecord(seeded);
    assert.equal(seededBoard.diff, seeded.dealDiff);
    assert.equal(seededBoard.seedDiff, seeded.originDiff);
    const originCode = core.encodeBoardCode({
      mode: "free",
      side: seeded.side,
      diffKey: seeded.originDiff,
      seed32: seeded.seed32,
      version: 2
    });
    const playedCode = core.encodeBoardCode({
      mode: "free",
      side: seeded.side,
      diffKey: seeded.dealDiff,
      seed32: seeded.seed32,
      version: 2
    });
    assert.notEqual(originCode, playedCode);

    const sh = bootProbe();
    sh.ctx.G = seededBoard;
    sh.ctx.saveFreeProgress();
    const sraw = sh.store.get("sixways.free.session");
    const srestore = bootProbe();
    srestore.store.set("sixways.free.session", sraw);
    assert.equal(srestore.ctx.restoreFreeSession(), true);
    assert.equal(srestore.ctx.G.poolId, seeded.id);
    const mintedSeeded = srestore.ctx.currentBoardCode();
    assert.equal(mintedSeeded, originCode);
    assert.notEqual(mintedSeeded, playedCode);
    const mintedSeededDec = core.decodeBoardCode(mintedSeeded);
    assert.equal(mintedSeededDec.diffKey, seeded.originDiff);
    assert.equal(mintedSeededDec.seed32, seeded.seed32);
  });
});
