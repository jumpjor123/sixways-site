import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repoPath } from "./helpers/repo.mjs";
import { START_SIZES, START_DIFFS } from "./helpers/events.mjs";

describe("stats readout includes coarse start counts", () => {
  const html = readFileSync(repoPath("stats.html"), "utf8");

  it("renders a starts-by-board table for every size, difficulty, and Daily", () => {
    assert.match(html, /id="stbl"/);
    assert.match(html, /Game starts by board/);
    assert.match(html, /startRow\("Daily Race", "play_daily", "win_daily_"\)/);
    assert.match(html, /\[\[36, "36"\], \[60, "60"\], \[90, "90"\]\]/);
    for (const d of START_DIFFS) {
      assert.match(html, new RegExp('\\["' + d + '",'));
    }
    assert.match(html, /"play_" \+ s\[0\] \+ "_" \+ d\[0\]/);
    assert.deepEqual(START_SIZES, [36, 60, 90]);
  });

  it("does not claim identifiers or raw times in the start readout", () => {
    assert.match(html, /never a board, never a time/);
    assert.equal(/ip address/i.test(html), false);
  });
});

describe("privacy pages describe coarse start counts", () => {
  const en = readFileSync(repoPath("privacy.html"), "utf8");
  const fr = readFileSync(repoPath("fr/privacy.html"), "utf8");

  it("English copy names size, difficulty, and Daily Race starts", () => {
    assert.match(en, /Games started are also counted by board size and difficulty/);
    assert.match(en, /36, 60 or 90/);
    assert.match(en, /Daily Race starts are counted on/);
    assert.match(en, /never which board, never a time/);
    assert.match(en, /no cookies, no identifiers and no/);
  });

  it("French copy uses Défi du jour (lowercase, 27 Dec ruling)", () => {
    assert.match(fr, /Les parties commencées sont aussi comptées selon la taille du plateau/);
    assert.match(fr, /Défi du jour/);
    assert.doesNotMatch(fr, /Défi du Jour/);
    assert.equal(/Course du jour/.test(fr), false);
    assert.equal(/course quotidienne/.test(fr), false);
    assert.match(fr, /jamais le plateau, jamais un temps, jamais un identifiant/);
  });
});
