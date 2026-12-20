import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { slicePlaySource, runInPlayContext, playIndexHtml } from "./helpers/play-page.mjs";

const bestFns = slicePlaySource("function bestScore", "function loadDailyHistory");

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    get(k) { return map.has(k) ? map.get(k) : null; },
    set(k, v) { map.set(k, v); }
  };
}

describe("best score and best time localStorage keys", () => {
  it("reads numeric values only for sixways.best.{N}.{diff}", () => {
    const store = makeStorage({
      "sixways.best.36.medium": "4200",
      "sixways.best.36.hard": "nope",
      "sixways.best.60.easy": "1"
    });
    const ctx = runInPlayContext(
      "function lsGet(key) { return store.get(key); }\n" + bestFns +
        "\nthis.score = bestScore(36, 'medium');\nthis.bad = bestScore(36, 'hard');\nthis.missing = bestScore(36, 'expert');",
      { store }
    );
    assert.equal(ctx.score, 4200);
    assert.equal(ctx.bad, null);
    assert.equal(ctx.missing, null);
  });

  it("reads elapsed seconds for sixways.besttime.{N}.{diff}", () => {
    const store = makeStorage({ "sixways.besttime.36.expert": "187" });
    const ctx = runInPlayContext(
      "function lsGet(key) { return store.get(key); }\n" + bestFns +
        "\nthis.t = bestTime(36, 'expert');\nthis.none = bestTime(60, 'medium');",
      { store }
    );
    assert.equal(ctx.t, 187);
    assert.equal(ctx.none, null);
  });

  it("uses cell count N in keys, not side index (showWin contract)", () => {
    // Static contract only: executing showWin needs the whole win UI
    // (dialog nodes, share/C1 chrome, daily vs free branches). These
    // regexes tolerate spacing/formatting while still requiring N.
    assert.match(playIndexHtml, /lsSet\(\s*["']sixways\.besttime\.["']\s*\+\s*G\.N\s*\+\s*["']\.["']\s*\+\s*G\.diff/);
    assert.match(playIndexHtml, /lsSet\(\s*["']sixways\.best\.["']\s*\+\s*G\.N\s*\+\s*["']\.["']\s*\+\s*G\.diff/);
    assert.match(playIndexHtml, /bestTime\(\s*G\.N\s*,\s*G\.diff\s*\)/);
    assert.match(playIndexHtml, /bestScore\(\s*G\.N\s*,\s*G\.diff\s*\)/);
  });

  it("hasCompletedPuzzle treats sixways.best.* but not sixways.besttime.* as signal", () => {
    const src = slicePlaySource("function hasCompletedPuzzle", "function noteCompletedPuzzle");
    function localStorageFrom(seed) {
      const keys = Object.keys(seed);
      const map = new Map(Object.entries(seed));
      return {
        get length() { return keys.length; },
        key(i) { return keys[i] ?? null; },
        getItem(k) { return map.get(k) ?? null; }
      };
    }
    const ctx = runInPlayContext(
      "var lsGet = function (k) { return localStorage.getItem(k); };\n" +
        "function loadDailyHistory() { return { results: {} }; }\n" +
        src + "\nthis.no = hasCompletedPuzzle();",
      { localStorage: localStorageFrom({ "sixways.besttime.36.medium": "10" }) }
    );
    assert.equal(ctx.no, false);
    const ctx2 = runInPlayContext(
      "var lsGet = function (k) { return localStorage.getItem(k); };\n" +
        "function loadDailyHistory() { return { results: {} }; }\n" +
        src + "\nthis.yes = hasCompletedPuzzle();",
      { localStorage: localStorageFrom({ "sixways.best.36.medium": "1" }) }
    );
    assert.equal(ctx2.yes, true);
  });
});