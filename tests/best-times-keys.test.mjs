import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { slicePlaySource, runInPlayContext, playIndexHtml } from "./helpers/play-page.mjs";

// Epoch 0 still keys bests by cell count x dealt difficulty, using
// the original unversioned names. Slice from BEST_EPOCH so bestKey
// is the function the readers actually call.
const bestFns = slicePlaySource("var BEST_EPOCH", "function loadDailyHistory");

function makeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    get(k) { return map.has(k) ? map.get(k) : null; },
    set(k, v) { map.set(k, v); }
  };
}

describe("best score and best time localStorage keys", () => {
  it("epoch 0 keeps the original sixways.best/besttime.{N}.{diff} keys", () => {
    const ctx = runInPlayContext(
      bestFns +
        "\nthis.epoch = BEST_EPOCH;" +
        "\nthis.scoreKey = bestKey('best', 36, 'medium');" +
        "\nthis.timeKey = bestKey('besttime', 60, 'expert');" +
        "\nthis.sideWouldBeWrong = bestKey('best', 4, 'medium');",
      {}
    );
    assert.equal(ctx.epoch, 0);
    assert.equal(ctx.scoreKey, "sixways.best.36.medium");
    assert.equal(ctx.timeKey, "sixways.besttime.60.expert");
    assert.notEqual(ctx.sideWouldBeWrong, "sixways.best.36.medium");
    assert.match(playIndexHtml, /var BEST_EPOCH = 0;/);
  });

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
    // regexes tolerate spacing/formatting while still requiring N
    // and the dealt difficulty, now routed through bestKey.
    assert.match(playIndexHtml, /lsSet\(\s*bestKey\(\s*["']besttime["']\s*,\s*G\.N\s*,\s*G\.diff\s*\)/);
    assert.match(playIndexHtml, /lsSet\(\s*bestKey\(\s*["']best["']\s*,\s*G\.N\s*,\s*G\.diff\s*\)/);
    assert.match(playIndexHtml, /bestTime\(\s*G\.N\s*,\s*G\.diff\s*\)/);
    assert.match(playIndexHtml, /bestScore\(\s*G\.N\s*,\s*G\.diff\s*\)/);
    assert.doesNotMatch(playIndexHtml, /bestKey\(\s*["']best(?:time)?["']\s*,\s*G\.side\s*,/);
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
