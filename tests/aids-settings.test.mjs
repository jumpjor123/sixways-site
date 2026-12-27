import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { core } from "./helpers/puzzle.mjs";
import { repoPath } from "./helpers/repo.mjs";

const html = readFileSync(repoPath("play/index.html"), "utf8");

describe("Free Play aid defaults and Daily lock", () => {
  it("keeps the shipped per-difficulty defaults", () => {
    assert.deepEqual(core.defaultAidsForDiff("easy"), { glow: true, conflicts: true });
    assert.deepEqual(core.defaultAidsForDiff("medium"), { glow: true, conflicts: true });
    assert.deepEqual(core.defaultAidsForDiff("hard"), { glow: false, conflicts: true });
    assert.deepEqual(core.defaultAidsForDiff("expert"), { glow: false, conflicts: false });
  });

  it("locks Daily to the shipped Medium aids, ignoring stored Free Play prefs", () => {
    const store = {
      easy: { glow: false, conflicts: false },
      medium: { glow: false, conflicts: false },
      hard: { glow: true, conflicts: false },
      expert: { glow: true, conflicts: true }
    };
    assert.deepEqual(core.dailyAids(), { glow: true, conflicts: true });
    assert.deepEqual(
      core.resolveAids({ mode: "daily", diff: "medium", store, guideActive: false }),
      { glow: true, conflicts: true }
    );
    assert.deepEqual(
      core.resolveAids({ mode: "daily", diff: "expert", store }),
      { glow: true, conflicts: true }
    );
  });

  it("lets Free Play follow stored prefs, falling back to difficulty defaults", () => {
    assert.deepEqual(
      core.resolveAids({ mode: "free", diff: "hard", store: null }),
      { glow: false, conflicts: true }
    );
    const store = core.parseAidStore({
      hard: { glow: true, conflicts: false }
    });
    assert.deepEqual(
      core.resolveAids({ mode: "free", diff: "hard", store }),
      { glow: true, conflicts: false }
    );
    assert.deepEqual(
      core.resolveAids({ mode: "free", diff: "easy", store }),
      { glow: true, conflicts: true }
    );
  });

  it("forces glow and conflicts on for the guided starter", () => {
    const store = { easy: { glow: false, conflicts: false } };
    assert.deepEqual(
      core.resolveAids({ mode: "free", diff: "easy", store, guideActive: true }),
      { glow: true, conflicts: true }
    );
  });

  it("round-trips persisted settings and ignores malformed rows", () => {
    const raw = core.serializeAidStore({
      expert: { glow: true, conflicts: true },
      hard: { glow: "yes", conflicts: 0 }
    });
    const parsed = core.parseAidStore(raw);
    assert.deepEqual(parsed.expert, { glow: true, conflicts: true });
    assert.deepEqual(parsed.hard, { glow: false, conflicts: true });
    assert.deepEqual(core.parseAidStore("not-json").easy, { glow: true, conflicts: true });
    assert.deepEqual(core.parseAidStore({ easy: { glow: false } }).easy, {
      glow: false,
      conflicts: true
    });
  });
});

describe("charged mistakes ignore conflict display", () => {
  it("charges a conflicting non-hint placement even when conflicts are hidden", () => {
    assert.equal(core.shouldChargeMistake(false, true), true);
    assert.equal(core.shouldChargeMistake(false, false), false);
    assert.equal(core.shouldChargeMistake(true, true), false);
  });

  it("charges a draw stroke that leaves any placed cell in conflict", () => {
    assert.equal(core.shouldChargeDrawStroke(true), true);
    assert.equal(core.shouldChargeDrawStroke(false), false);
  });

  it("keeps the frozen score formula: hint 150, mistake 25, aids unused", () => {
    const shown = core.computeScore(36, "expert", 0, 2, 10_000);
    const hiddenWouldHaveBeen = core.computeScore(36, "expert", 0, 2, 10_000);
    assert.equal(shown, hiddenWouldHaveBeen);
    assert.equal(core.computeScore(36, "expert", 0, 0, 10_000) - shown, 50);
    assert.equal(core.computeScore(36, "medium", 1, 0, 10_000), core.computeScore(36, "medium", 0, 0, 10_000) - 150);
    assert.equal(core.computeScore(36, "medium", 0, 1, 10_000), core.computeScore(36, "medium", 0, 0, 10_000) - 25);
    assert.equal(core.computeScore.length, 5);
  });

  it("does not let toggling display dodge a penalty the board earned", () => {
    const cells = core.buildGrid(4);
    const values = new Array(36).fill(0);
    values[0] = 1;
    const far = cells.findIndex((c) => c.id !== 0 && cells[0].nbrs.indexOf(c.id) === -1);
    assert.ok(far > 0);
    values[far] = 2;
    const bad = core.conflictCells(cells, values, new Set());
    assert.equal(bad.has(far), true);
    const chargedHidden = core.shouldChargeMistake(false, bad.has(far));
    const chargedShown = core.shouldChargeMistake(false, bad.has(far));
    assert.equal(chargedHidden, true);
    assert.equal(chargedShown, chargedHidden);
    const score = core.computeScore(36, "expert", 0, chargedHidden ? 1 : 0, 10_000);
    const clean = core.computeScore(36, "expert", 0, 0, 10_000);
    assert.equal(clean - score, 25);
  });
});

describe("play page wires aids without touching share strings or Daily copy", () => {
  it("charges mistakes without reading the conflict-display flag", () => {
    assert.match(html, /if \(shouldChargeMistake\(isHint, conflicts\(\)\.has\(cell\)\)\) mistakesCharged\+\+/);
    assert.match(html, /if \(shouldChargeDrawStroke\(cellsToPlace\.some\(function \(c\) \{ return conf\.has\(c\); \}\)\)\) mistakesCharged\+\+/);
    assert.doesNotMatch(html, /if \(!isHint && showErrors && conflicts\(\)\.has\(cell\)\) mistakesCharged\+\+/);
    assert.doesNotMatch(html, /if \(showErrors\) \{\s*var conf = conflicts\(\);/);
  });

  it("paints glow from the glow setting rather than difficulty alone", () => {
    assert.match(html, /if \(!showGlow\) return set;/);
    assert.match(html, /var guidesOn = showGlow;/);
    assert.match(html, /id="chk-glow"/);
    assert.match(html, /id="chk-errors"/);
  });

  it("hides Free Play aid toggles on Daily and persists Free Play prefs", () => {
    assert.match(html, /sixways\.aids\.v1/);
    assert.match(html, /function applyAids\(/);
    assert.match(html, /if \(typeof renderGenNote === "function"\) renderGenNote\(\);/);
    assert.match(html, /mode === "daily"/);
    assert.match(html, /row-glow/);
    assert.match(html, /row-errors/);
  });

  it("mirrors both aid toggles in home settings and locks Daily at the switch", () => {
    assert.match(html, /id="home-chk-glow"/);
    assert.match(html, /id="home-chk-errors"/);
    assert.match(html, /id="home-aids-note"/);
    assert.match(html, /\["home-chk-glow", showGlow\]/);
    assert.match(html, /if \(next === "daily"\) applyAids\(\); else syncAidChrome\(\);/);
  });

  it("keeps shipped share strings and the French Daily name", () => {
    assert.match(html, /"shareDaily": "🏁 Sixways Daily · \{label\} — ⏱ \{time\} · Score \{score\} · 🔥 \{streakPhrase\}"/);
    assert.match(html, /"shareDaily": "🏁 Sixways · Défi du jour · \{label\} — ⏱ \{time\} · Score \{score\} · 🔥 \{streakPhrase\}"/);
    assert.match(html, /"shareFreeplay": "Sixways — \{cells\}-cell \{diff\} completed in \{time\} · Score \{score\}"/);
    assert.match(html, /"modeDaily": "Défi du jour"/);
    assert.doesNotMatch(html, /"modeDaily": "Course du jour"/);
    assert.doesNotMatch(html, /"shareDaily": "[^"]*course quotidienne/);
  });
});
