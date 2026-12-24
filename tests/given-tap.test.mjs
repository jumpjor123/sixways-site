import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

// Production tap machine only — no reimplemented selection logic.
// Slices: cellOfNum, advanceSelection, onCellTap.
const src = [
  slicePlaySource("function cellOfNum", "function firstUnplacedNum"),
  slicePlaySource("function advanceSelection", "function prevUnplacedNum"),
  slicePlaySource("function onCellTap", "function onChipTap")
].join("\n");

// Board in miniature: 36 cells, given 10 printed at cell 20.
// placed: [cell, num] pairs already on the board.
function boot({ backward = false, placed = [] } = {}) {
  const placedMap = new Map(placed);
  const ctx = runInPlayContext(src, {
    G: {
      N: 36,
      givens: new Map([[20, 10]]),
      givenByNum: new Map([[10, 20]])
    },
    placed: placedMap,
    placedByNum: new Map(placed.map(([c, n]) => [n, c])),
    selectedNum: 1,
    selectedCell: -1,
    armedCell: -1,
    pendingReplaceNum: -1,
    won: false,
    backwardEffective: () => backward,
    refresh: () => {},
    setMsg: (key) => { ctx.lastMsg = key; },
    placeNum: (num, cell) => { ctx.placedCall = [num, cell]; },
    eraseCell: () => {},
    lastMsg: null,
    placedCall: null
  });
  return ctx;
}

describe("tapping a given arms the next number (production onCellTap)", () => {
  it("normal mode: given 10 arms 11, empty-cell tap places 11", () => {
    const ctx = boot();
    ctx.onCellTap(20); // the given 10
    assert.equal(ctx.selectedNum, 11);
    assert.equal(ctx.selectedCell, -1);
    ctx.onCellTap(21); // empty cell
    assert.deepEqual(ctx.placedCall, [11, 21]);
    assert.notEqual(ctx.lastMsg, "msgFixed");
  });

  it("backward mode: given 10 arms 9, empty-cell tap places 9", () => {
    const ctx = boot({ backward: true });
    ctx.onCellTap(20);
    assert.equal(ctx.selectedNum, 9);
    assert.equal(ctx.selectedCell, -1);
    ctx.onCellTap(19); // empty cell
    assert.deepEqual(ctx.placedCall, [9, 19]);
    assert.notEqual(ctx.lastMsg, "msgFixed");
  });

  it("skips a placed next number: 11 placed, given 10 arms 12", () => {
    const ctx = boot({ placed: [[21, 11]] });
    ctx.onCellTap(20);
    assert.equal(ctx.selectedNum, 12);
  });

  it("skips a placed previous number backward: 9 placed, given 10 arms 8", () => {
    const ctx = boot({ backward: true, placed: [[19, 9]] });
    ctx.onCellTap(20);
    assert.equal(ctx.selectedNum, 8);
  });
});
