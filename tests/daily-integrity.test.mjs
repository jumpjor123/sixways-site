import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import { core } from "./helpers/puzzle.mjs";
import { repoPath, ROOT } from "./helpers/repo.mjs";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

// Daily Race integrity (21 Dec 2026 sweep, Grok review L2.2 / L2.1 /
// L1.1 plus the pool-day fallback). Every test drives production
// code sliced from play/index.html or the real core — no
// reimplemented race rules. The native app is the parity oracle:
// no restart in a race, no future-day surface, write-once results.

const src = [
  slicePlaySource("function saneUndoStack", "/* ============ i18n"),
  slicePlaySource("function loadDailyHistory", "/* Free play:"),
  slicePlaySource("function currentElapsedMs", "/* Clock-chip tap"),
  slicePlaySource("function snapshot(", "function placeNum"),
  slicePlaySource("function clearAllPlaced", "function onCellTap"),
  slicePlaySource("function currentBoardCode", "function currentBoardLink"),
  slicePlaySource("function stripLinkParam", "function bootFromLink"),
  slicePlaySource("function newDailyGame", "// After a daily board commits"),
  slicePlaySource("function restoreDailyProgress", "/* ---------- Mode switch"),
  slicePlaySource("function openMenu", "function closeMenu"),
  slicePlaySource("function doRestart", 'document.getElementById("btn-clearall")'),
  slicePlaySource('document.getElementById("mode-daily").addEventListener',
    "// A page left open across local midnight"),
  slicePlaySource('document.getElementById("btn-undo").addEventListener',
    'document.getElementById("btn-erase")')
].join("\n");

function fakeBoard() {
  return {
    N: 36, side: 4, diff: "medium",
    givens: new Map([[0, 1]]), givenByNum: new Map([[1, 0]]),
    links: new Set(), cells: Array.from({ length: 36 }, (_, i) => ({ id: i, nbrs: [] }))
  };
}

function boot({ store = new Map(), today = 20 } = {}) {
  const capture = {
    toasts: [], msgs: [], statuses: [], commits: [], showWins: 0,
    freeSaves: 0, modeChrome: [], historyUrls: [], notes: []
  };
  const timers = [];
  let timerIdSeq = 1;
  const elements = new Map();
  const listeners = new Map();
  function el(id) {
    if (!elements.has(id)) {
      elements.set(id, {
        id, disabled: false, hidden: true, textContent: "",
        classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
        setAttribute() {}, focus() {},
        addEventListener(type, fn) { listeners.set(id + ":" + type, fn); }
      });
    }
    return elements.get(id);
  }
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(k)
  };
  let ctx;
  ctx = runInPlayContext(src, {
    localStorage,
    lsGet: (k) => localStorage.getItem(k),
    lsSet: (k, v) => localStorage.setItem(k, v),
    document: { getElementById: el },
    history: { replaceState: (_s, _t, url) => capture.historyUrls.push(url) },
    location: { pathname: "/play/", search: "" },
    window: {},
    performance: { now: () => 100000 },
    setTimeout(fn, ms) { const id = timerIdSeq++; timers.push({ id, fn, ms: ms || 0 }); return id; },
    clearTimeout(id) { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
    setInterval: () => 999,
    clearInterval() {},
    // Game state
    G: null, mode: "free", dailyDay: null, won: false, dailyReplay: false,
    placed: new Map(), placedByNum: new Map(), undoStack: [],
    hintsUsed: 0, mistakesCharged: 0, workBackward: false,
    selectedNum: 2, selectedCell: -1, armedCell: -1, pendingReplaceNum: -1,
    winRecord: null, completeCounted: false, conflictBaseline: false,
    elapsedAccum: 0, startedAt: null, timerId: null, lang: "en",
    genSeq: 0, isGenerating: false, genTimeoutId: null, genWorker: null,
    queuedRestart: false, menuOpen: false,
    linkSessionActive: false, activeLinkCode: null, pendingLinkOpen: null,
    pendingDailyLinkDay: null, viewedDailyFromLink: false,
    bootLinkParam: false, linkIntakeBanked: false,
    genNoteState: { kind: "puzzle", daily: false },
    dailyPoolSettled: true, dailyPoolLoaded: false,
    dailyPoolSettledPromise: Promise.resolve(),
    loadDailyPool: () => Promise.resolve(),
    // Core, for real
    decodeBoardCode: core.decodeBoardCode,
    encodeBoardCode: core.encodeBoardCode,
    dailyVersionForDay: core.dailyVersionForDay,
    dailyPoolRecord: core.dailyPoolRecord,
    generateDaily: core.generateDaily,
    effectiveStreak: core.effectiveStreak,
    streakEndingAt: core.streakEndingAt,
    isStarterPuzzle: () => false,
    emptyDailyHistory: core.emptyDailyHistory,
    DAILY_POOL_CUTOVER_DAY: core.DAILY_POOL_CUTOVER_DAY,
    DAILY_POOL_LAST_DAY: core.DAILY_POOL_LAST_DAY,
    dayNumberFor: () => today,
    // Page neighbours
    t: (k) => k,
    setMsg: (k) => capture.msgs.push(k),
    announceText() {}, refresh() {}, hideWin() {}, hideToast() {},
    clearHintRing() {}, cellLongPress: null,
    showWin: () => { ctx.won = true; capture.showWins++; },
    showToast: (k) => capture.toasts.push(k),
    renderGenNote: () => capture.notes.push({ ...ctx.genNoteState }),
    setBoardStatus: (kind, key) => capture.statuses.push([kind, key]),
    setModeChrome: (m) => capture.modeChrome.push(m),
    closeMenu() {}, closeDateMenu() {}, openModal() {}, closeModal() {},
    syncSharePuzzleRow() {},
    dateMenuOpen: false, openDateMenu: () => capture.notes.push({ kind: "dateMenu" }),
    setMode: (m) => capture.modeChrome.push(m),
    saveFreeProgress: () => capture.freeSaves++,
    bankStoredFreeSession: () => { capture.banks = (capture.banks || 0) + 1; return true; },
    openLinkBoard: () => { throw new Error("free link path not expected here"); },
    ensureWorker: () => null,
    dealFromFreePool: () => { const b = fakeBoard(); b.unranked = false; return b; },
    freePoolLoaded: () => true,
    freePoolNearestDiff: () => null,
    dealSeededV2: () => { throw new Error("generator must not deal while the free pool is loaded"); },
    drawSeed32: () => 1,
    dailyDateLabel: (d) => "day " + d,
    firstUnplacedNum: () => 2,
    isSolvedBoard: () => false,
    cellOfNum(n) {
      if (ctx.G && ctx.G.givenByNum.has(n)) return ctx.G.givenByNum.get(n);
      return ctx.placedByNum.has(n) ? ctx.placedByNum.get(n) : -1;
    },
    bestTime: () => null,
    commitPuzzle(puzzle) {
      // The slice of commitPuzzle these paths depend on: a fresh
      // board arrives cleared, unwon, and not a replay.
      capture.commits.push(puzzle);
      ctx.G = puzzle;
      ctx.placed = new Map(); ctx.placedByNum = new Map(); ctx.undoStack = [];
      ctx.hintsUsed = 0; ctx.mistakesCharged = 0; ctx.won = false;
      ctx.winRecord = null; ctx.dailyReplay = false;
      ctx.genNoteState = { kind: "puzzle", daily: false };
      ctx.resetTimer();
    }
  });
  async function flush() {
    for (let round = 0; round < 20; round++) {
      await Promise.resolve(); await Promise.resolve();
      if (!timers.length) break;
      timers.sort((a, b) => a.ms - b.ms);
      timers.shift().fn();
    }
    await Promise.resolve(); await Promise.resolve();
  }
  return { ctx, capture, store, flush, el, listeners, timers };
}

function dailyRace(h, { day = 10, entries = [[5, 4], [6, 5]], hints = 2, mistakes = 3, elapsed = 90000 } = {}) {
  h.ctx.mode = "daily"; h.ctx.dailyDay = day; h.ctx.G = fakeBoard();
  h.ctx.placed = new Map(entries);
  h.ctx.placedByNum = new Map(entries.map(([c, n]) => [n, c]));
  h.ctx.hintsUsed = hints; h.ctx.mistakesCharged = mistakes;
  h.ctx.elapsedAccum = elapsed; h.ctx.startedAt = null;
  h.ctx.genNoteState = { kind: "puzzle", daily: true };
  return h;
}

function dailyCode(day) {
  return core.encodeBoardCode({
    mode: "daily", side: 4, diffKey: "medium", day,
    version: core.dailyVersionForDay(day)
  });
}

describe("Daily Restart is not a mulligan", () => {
  it("doRestart refuses an in-progress race, and Undo then refunds nothing", () => {
    const h = dailyRace(boot());
    h.ctx.undoStack = [JSON.stringify({
      entries: [[5, 4]], undoneNum: 5, hintsUsed: 1, mistakesCharged: 1,
      won: false, elapsedMs: 60000, clockRunning: false
    })];
    h.ctx.saveDailyProgress();
    const savedBefore = h.store.get("sixways.daily.boards");

    h.ctx.doRestart();
    assert.deepEqual([...h.ctx.placed.entries()], [[5, 4], [6, 5]], "placements stand");
    assert.equal(h.ctx.hintsUsed, 2);
    assert.equal(h.ctx.mistakesCharged, 3);
    assert.equal(h.ctx.elapsedAccum, 90000, "the race clock is the result");
    assert.equal(h.ctx.undoStack.length, 1, "no restart snapshot was pushed");
    assert.equal(h.store.get("sixways.daily.boards"), savedBefore);

    // The old two-click refund: Restart, then Undo. Undo now rewinds
    // the real last move and, as always in a race, no counter moves.
    h.listeners.get("btn-undo:click")();
    assert.deepEqual([...h.ctx.placed.entries()], [[5, 4]]);
    assert.equal(h.ctx.hintsUsed, 2, "a spent hint stays spent");
    assert.equal(h.ctx.mistakesCharged, 3, "a charged mistake stays charged");
    assert.ok(h.ctx.currentElapsedMs() >= 90000);
  });

  it("the menu disables Restart in a race and the handler queues nothing", () => {
    const h = dailyRace(boot());
    h.ctx.openMenu();
    assert.equal(h.el("btn-restart").disabled, true);
    h.ctx.isGenerating = true;
    h.listeners.get("btn-restart:click")();
    assert.equal(h.ctx.queuedRestart, false, "a mid-generation tap must not queue a race restart");

    const free = boot();
    free.ctx.G = fakeBoard();
    free.ctx.openMenu();
    assert.equal(free.el("btn-restart").disabled, false, "positive control: Free Play keeps Restart");
  });

  it("Play Again after a win replays ephemerally; the saved won board survives", () => {
    const h = dailyRace(boot(), { entries: [[5, 4], [6, 5], [7, 6]] });
    h.ctx.won = true;
    h.ctx.winRecord = { day: 10, elapsed: 90, score: 700, hintsUsed: 2, streak: 1 };
    h.ctx.saveDailyProgress();
    const wonSave = h.store.get("sixways.daily.boards");

    h.ctx.doRestart(); // what btn-again calls in daily mode
    assert.equal(h.ctx.placed.size, 0, "the replay starts cleared");
    assert.equal(h.ctx.hintsUsed, 0);
    assert.equal(h.ctx.elapsedAccum, 0);
    assert.equal(h.ctx.won, false);
    assert.equal(h.store.get("sixways.daily.boards"), wonSave,
      "the replay must not un-win the board the daily slot holds");

    // Moves during the replay don't write through either: every
    // save path funnels into saveDailyProgress.
    h.ctx.placed = new Map([[9, 8]]);
    h.ctx.saveDailyProgress();
    assert.equal(h.store.get("sixways.daily.boards"), wonSave);

    // A reload therefore restores the won official board, not the
    // half-finished replay.
    const again = dailyRace(boot({ store: h.store }), { entries: [], hints: 0, mistakes: 0, elapsed: 0 });
    again.ctx.restoreDailyProgress(10);
    assert.equal(again.ctx.won, true);
    assert.deepEqual([...again.ctx.placed.entries()], [[5, 4], [6, 5], [7, 6]]);
  });

  it("Free Play restart still resets everything (positive control)", () => {
    const h = boot();
    h.ctx.G = fakeBoard();
    h.ctx.placed = new Map([[5, 4]]); h.ctx.placedByNum = new Map([[4, 5]]);
    h.ctx.hintsUsed = 2; h.ctx.mistakesCharged = 1; h.ctx.elapsedAccum = 5000;
    h.ctx.doRestart();
    assert.equal(h.ctx.placed.size, 0);
    assert.equal(h.ctx.hintsUsed, 0);
    assert.equal(h.ctx.elapsedAccum, 0);
    assert.equal(h.ctx.undoStack.length, 1);
  });
});

describe("a cleared race survives a reload", () => {
  it("Clear All, reload: clock, counters and the undo snapshot all come back", () => {
    const h = dailyRace(boot());
    h.ctx.clearAllPlaced();
    const saved = JSON.parse(h.store.get("sixways.daily.boards"))["10"];
    assert.deepEqual(saved.entries, [], "the saver already recorded the zero-entry race");

    const re = dailyRace(boot({ store: h.store }), { entries: [], hints: 0, mistakes: 0, elapsed: 0 });
    re.ctx.restoreDailyProgress(10);
    assert.equal(re.ctx.placed.size, 0);
    assert.equal(re.ctx.hintsUsed, 2, "hints are not refunded by a reload");
    assert.equal(re.ctx.mistakesCharged, 3);
    assert.equal(re.ctx.elapsedAccum, 90000, "study time stays on the clock");
    assert.equal(re.ctx.undoStack.length, 1, "the Clear All snapshot survives");

    re.listeners.get("btn-undo:click")();
    assert.deepEqual([...re.ctx.placed.entries()], [[5, 4], [6, 5]],
      "one Undo after the reload restores the cleared board");
    assert.equal(re.ctx.hintsUsed, 2);
  });

  it("a fresh day still starts fresh, and a won-but-empty save shows no win", () => {
    const fresh = dailyRace(boot(), { entries: [], hints: 0, mistakes: 0, elapsed: 0 });
    fresh.ctx.restoreDailyProgress(10);
    assert.ok(fresh.capture.msgs.includes("dailyFresh"));
    assert.equal(fresh.capture.showWins, 0);

    const h = boot();
    h.store.set("sixways.daily.boards", JSON.stringify({
      10: { entries: [], hintsUsed: 0, mistakesCharged: 0, elapsedMs: 1000, undoStack: [], won: true }
    }));
    h.store.set("sixways.daily.history", JSON.stringify({
      results: { 10: { day: 10, elapsed: 60, score: 800, hintsUsed: 0, streak: 1 } },
      currentStreak: 1, lastCompletedDay: 10, totalCompleted: 1, bestTime: 60
    }));
    dailyRace(h, { entries: [], hints: 0, mistakes: 0, elapsed: 0 });
    h.ctx.restoreDailyProgress(10);
    assert.equal(h.capture.showWins, 0, "an empty board is never presented as solved");
    assert.ok(h.capture.msgs.includes("dailyCompleteMsg"));
  });
});

describe("future Daily links open nothing", () => {
  it("tomorrow's link at boot refuses with the future-day note and deals nothing", async () => {
    const h = boot({ today: 20 });
    assert.equal(h.ctx.intakeLink(dailyCode(21), true), false,
      "false lets the normal boot flow deal the player's own game");
    await h.flush();
    assert.deepEqual(h.capture.toasts, ["linkFutureDay"]);
    assert.equal(h.capture.commits.length, 0);
    assert.equal(h.ctx.mode, "free");
    assert.equal(h.ctx.dailyDay, null);
    assert.deepEqual(h.capture.historyUrls, ["/play/"], "the dead ?b= is stripped");
  });

  it("a future link tapped mid-game leaves the outgoing game untouched", async () => {
    const h = boot({ today: 20 });
    h.ctx.G = fakeBoard();
    h.ctx.placed = new Map([[5, 4]]);
    h.ctx.elapsedAccum = 12345;
    assert.equal(h.ctx.intakeLink(dailyCode(400), false), false);
    await h.flush();
    assert.deepEqual(h.capture.toasts, ["linkFutureDay"]);
    assert.equal(h.capture.freeSaves, 0, "refusal happens before any banking");
    assert.deepEqual([...h.ctx.placed.entries()], [[5, 4]]);
    assert.equal(h.ctx.elapsedAccum, 12345);
  });

  it("today, a past day, and the pre-epoch path all still open", async () => {
    for (const [today, day] of [[20, 20], [20, 19], [20, -1], [-5, -5], [-5, -30]]) {
      const h = boot({ today });
      assert.equal(h.ctx.intakeLink(dailyCode(day), true), true, `day ${day} with today ${today}`);
      await h.flush();
      assert.equal(h.capture.commits.length, 1, `day ${day} commits a board`);
      assert.equal(h.ctx.dailyDay, day);
      assert.deepEqual(h.capture.toasts, []);
    }
    // Relative to the device's today, even before the epoch: a
    // pre-epoch clock doesn't get tomorrow either.
    const h = boot({ today: -5 });
    assert.equal(h.ctx.intakeLink(dailyCode(-4), true), false);
    await h.flush();
    assert.deepEqual(h.capture.toasts, ["linkFutureDay"]);
  });
});

describe("a pool day without its pool is a labelled practice board, never a silent substitute", () => {
  it("the core returns null in-range and still derives outside it", () => {
    const script = `
      const core = require(${JSON.stringify(repoPath("play/sixways-core.js"))});
      const out = {};
      for (const d of [61, 62, 100, 792, 793]) {
        const p = core.generateDaily(d);
        out[d] = p ? p.version : null;
      }
      process.stdout.write(JSON.stringify(out));`;
    const r = spawnSync(process.execPath, ["-e", script], { cwd: ROOT, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout), { 61: 2, 62: null, 100: null, 792: null, 793: 2 },
      "no verified record, no board — and no v3 code can be minted for a derived substitute");
  });

  it("newDailyGame deals a labelled unranked practice board in Free Play, recording nothing Daily", async () => {
    const h = boot();
    h.ctx.mode = "daily"; h.ctx.dailyDay = 100;
    h.ctx.newDailyGame(100);
    await h.flush();
    assert.equal(h.capture.commits.length, 1, "a practice board is dealt");
    assert.equal(h.capture.commits[0].unranked, true, "unranked: no best, no Daily result, no streak");
    assert.equal(h.ctx.mode, "free", "practice is Free Play, not the Daily under another board");
    assert.equal(h.ctx.dailyDay, null, "nothing can file it under the day that failed");
    assert.ok(h.capture.msgs.includes("dailyFallbackPractice"), "labelled, in the message line");
    assert.ok(!h.capture.toasts.includes("dailyFallbackPractice"), "hud-msg only — no duplicate toast");
    assert.ok(!h.capture.statuses.some(([k]) => k === "error"), "no error state when a practice board deals");
    assert.equal(h.store.get("sixways.daily.history"), undefined, "no Daily history written");
    assert.equal(h.store.get("sixways.daily.boards"), undefined, "no Daily board slot written");
    assert.equal(h.capture.banks, 1, "stored Free Play game banked, not overwritten by practice saves");
    assert.equal(h.el("btn-new").disabled, false);
  });

  it("when no practice board can be dealt either, the Daily error state still surfaces", async () => {
    const h = boot();
    h.ctx.mode = "daily"; h.ctx.dailyDay = 100;
    h.ctx.dealFromFreePool = () => null; // loaded pool, nothing dealable at side 4
    h.ctx.newDailyGame(100);
    await h.flush();
    assert.equal(h.capture.commits.length, 0);
    assert.ok(h.capture.statuses.some(([k, key]) => k === "error" && key === "statusErrorDaily"));
    assert.ok(h.capture.notes.some((n) => n.kind === "genHiccupDaily"));
    assert.equal(h.el("btn-new").disabled, false, "the player can leave or retry");
  });

  it("the error note's retry tap retries the same day", async () => {
    const h = boot();
    h.ctx.mode = "daily"; h.ctx.dailyDay = 100;
    h.ctx.dealFromFreePool = () => null; // force the error state this tap retries from
    let loads = 0;
    h.ctx.loadDailyPool = () => { loads++; return Promise.resolve(); };
    h.ctx.newDailyGame(100);
    await h.flush();
    assert.equal(h.ctx.genNoteState.kind, "genHiccupDaily");
    const firstSeq = h.ctx.genSeq;
    h.listeners.get("mode-daily:click")({ stopPropagation() {}, detail: 1 });
    await h.flush();
    assert.ok(h.ctx.genSeq > firstSeq, "a new request for the same day");
    assert.ok(loads >= 2, "and the pool fetch is retried with it");
    assert.equal(h.ctx.dailyDay, 100);
    assert.ok(!h.capture.notes.some((n) => n.kind === "dateMenu"),
      "the retry doesn't detour through the date menu");
  });

  it("the pool loader retries a failed fetch instead of settling forever", async () => {
    const loaderSrc = slicePlaySource("var DAILY_POOL_SHA256", "/* ============ Free Play pool loader");
    const pool = JSON.parse(readFileSync(repoPath("play/daily-pool-v1.json"), "utf8"));
    let fetches = 0, handed = null;
    const ctx = runInPlayContext(loaderSrc, {
      window: { crypto: webcrypto }, crypto: webcrypto, TextEncoder, setTimeout,
      fetch: () => {
        fetches++;
        return fetches === 1
          ? Promise.reject(new Error("offline"))
          : Promise.resolve({ ok: true, json: () => Promise.resolve(pool) });
      },
      setDailyPool: (p) => { handed = p; return true; }
    });
    // Backoff retries ride the real clock here (400 ms), so the
    // first load already recovers from the transient failure.
    await ctx.dailyPoolSettledPromise;
    assert.equal(fetches, 2, "the failed fetch was retried with backoff inside the load");
    assert.equal(handed, pool, "the hash-verified pool reaches the core");
    assert.equal(ctx.dailyPoolLoaded, true);
    assert.equal(typeof ctx.loadDailyPool, "function", "a retry must be callable");
    await ctx.loadDailyPool();
    assert.equal(fetches, 2, "a loaded pool is not refetched");
  });
  it("a pool fetch slower than the watchdog lands in practice, and the late pool cannot replace it", async () => {
    const h = boot();
    h.ctx.mode = "daily"; h.ctx.dailyDay = 100;
    const workers = [];
    h.ctx.ensureWorker = () => {
      if (h.ctx.genWorker) return h.ctx.genWorker;
      const w = { messages: [], terminated: false,
        postMessage(m) { this.messages.push(m); }, terminate() { this.terminated = true; } };
      workers.push(w); h.ctx.genWorker = w; return w;
    };
    let release;
    h.ctx.loadDailyPool = () => new Promise((r) => { release = r; });
    h.ctx.newDailyGame(100);
    // The 25s watchdog fires while the fetch is still out.
    const watchdog = h.timers.find((t) => t.ms === 25000);
    assert.ok(watchdog); watchdog.fn();
    assert.equal(h.capture.commits.length, 1, "the labelled practice board is dealt");
    assert.equal(h.capture.commits[0].unranked, true);
    assert.ok(h.capture.msgs.includes("dailyFallbackPractice"));
    assert.equal(h.ctx.mode, "free");
    assert.equal(workers[0].terminated, true);
    // Then the pool arrives: the request was superseded, so
    // nothing posts and the practice board stands.
    h.ctx.dailyPoolRecord = () => ({ day: 100, version: 3 });
    release(); await Promise.resolve(); await Promise.resolve();
    assert.equal(workers[0].messages.length, 0, "nothing posts to the dead worker");
    assert.equal(workers.length, 1, "no live worker takes the superseded request");
    assert.equal(h.capture.commits.length, 1, "the late pool does not replace the practice board");
  });

  it("a failed race mints no share code for the leftover board", () => {
    const h = dailyRace(boot());
    assert.ok(h.ctx.currentBoardCode(), "positive control: a committed race shares");
    h.ctx.genNoteState = { kind: "genHiccupDaily" };
    assert.equal(h.ctx.currentBoardCode(), null);
  });
});

describe("the live streak agrees with the results map", () => {
  const rec = (h, day, elapsed = 60) =>
    core.recordingDaily(h, { day, elapsed, score: 800, hintsUsed: 0 });

  it("a backfilled gap day can't leave the banner and the share stamp disagreeing", () => {
    let h = core.emptyDailyHistory();
    h = rec(h, 10);
    h = rec(h, 9); // yesterday via a share link
    assert.equal(h.results[9].streak, 1, "the backfill keeps its own frozen stamp");
    assert.equal(h.results[10].streak, 1, "frozen stamps are never restated");
    assert.equal(h.totalCompleted, 1, "a backfill still mints nothing");
    assert.equal(core.effectiveStreak(h, 11), 2, "the banner counts the run that exists");

    h = rec(h, 11);
    assert.equal(h.results[11].streak, 3, "the share stamp");
    assert.equal(h.currentStreak, 3, "and the live counter say the same thing");
    assert.equal(core.effectiveStreak(h, 11), 3);
  });

  it("a history the old fold already split is repaired on load", () => {
    const h = boot();
    h.store.set("sixways.daily.history", JSON.stringify({
      results: {
        9: { day: 9, elapsed: 60, score: 800, hintsUsed: 0, streak: 1 },
        10: { day: 10, elapsed: 60, score: 800, hintsUsed: 0, streak: 1 },
        11: { day: 11, elapsed: 60, score: 800, hintsUsed: 0, streak: 3 }
      },
      currentStreak: 2, lastCompletedDay: 11, totalCompleted: 2, bestTime: 60
    }));
    const loaded = h.ctx.loadDailyHistory();
    assert.equal(loaded.currentStreak, 3);
    assert.equal(loaded.results[10].streak, 1, "frozen stamps stay frozen");
  });

  it("ordinary runs, gaps and write-once are unchanged", () => {
    let h = core.emptyDailyHistory();
    h = rec(h, 5); h = rec(h, 6); h = rec(h, 7);
    assert.equal(h.currentStreak, 3);
    h = rec(h, 10); // a real gap
    assert.equal(h.currentStreak, 1);
    assert.equal(h.results[10].streak, 1);
    assert.equal(core.effectiveStreak(h, 13), 0, "a stale streak still reads zero");
    const before = JSON.stringify(h);
    assert.equal(JSON.stringify(rec(h, 10, 5)), before, "write-once per day");
    // Pre-epoch frontier days record, as designed.
    let p = core.emptyDailyHistory();
    p = rec(p, -2); p = rec(p, -1);
    assert.equal(p.currentStreak, 2);
    assert.equal(p.totalCompleted, 2);
  });
});
