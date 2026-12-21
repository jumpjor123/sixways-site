import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

// Production draw machine only — no reimplemented stroke logic.
const drawSrc = slicePlaySource("function drawHeadCell", "function drawCommit");

// A straight row of cells 0..7, each adjacent only to its neighbours,
// so adjacency and the fast-swipe BFS have exactly one possible path.
function boot({ givens = [], placed = [] } = {}) {
  const cells = Array.from({ length: 8 }, (_, i) => ({
    id: i,
    nbrs: [i - 1, i + 1].filter((n) => n >= 0 && n < 8)
  }));
  const givenMap = new Map(givens);
  const ctx = runInPlayContext(drawSrc, {
    G: {
      N: 36,
      cells,
      givens: givenMap,
      givenByNum: new Map(givens.map(([c, n]) => [n, c]))
    },
    placed: new Map(placed),
    drawStroke: null
  });
  return ctx;
}

function stroke(ctx, { anchorNum, dir = 1, startCell }) {
  ctx.drawStroke = { anchorNum, dir, trail: [], nums: new Map(), trailNums: 0, startCell };
  return ctx.drawStroke;
}

describe("draw-a-path and printed givens (production drawExtend)", () => {
  it("refuses to stamp a given number into an empty cell", () => {
    // The reported board in miniature: 2 placed, 3 printed elsewhere,
    // and the finger drags from 2 into the empty cell beside it.
    const ctx = boot({ givens: [[5, 3]], placed: [[1, 2]] });
    const st = stroke(ctx, { anchorNum: 2, startCell: 1 });
    ctx.drawExtend(2);
    assert.deepEqual(st.trail, [], "3 is already on the board; the stroke must not lay a second copy");
    assert.equal(st.nums.size, 0);
  });

  it("refuses a given number going backward too", () => {
    const ctx = boot({ givens: [[6, 4]], placed: [[3, 5]] });
    const st = stroke(ctx, { anchorNum: 5, dir: -1, startCell: 3 });
    ctx.drawExtend(2);
    assert.deepEqual(st.trail, []);
  });

  it("still locks through a given that is exactly next, then continues", () => {
    const ctx = boot({ givens: [[2, 3]], placed: [[1, 2]] });
    const st = stroke(ctx, { anchorNum: 2, startCell: 1 });
    ctx.drawExtend(2); // the given's own cell
    ctx.drawExtend(3); // 4 into the empty cell beyond it
    assert.deepEqual(st.trail, [2, 3]);
    assert.equal(st.nums.get(2), 3);
    assert.equal(st.nums.get(3), 4);
  });

  it("numbers a fast swipe's cells in sequence, not all the same", () => {
    const ctx = boot({ placed: [[0, 2]] });
    const st = stroke(ctx, { anchorNum: 2, startCell: 0 });
    ctx.drawExtend(3); // one jump, three cells
    assert.deepEqual(st.trail, [1, 2, 3]);
    assert.deepEqual([...st.nums.values()], [3, 4, 5]);
  });

  it("refuses the whole jump when an intermediate number is given elsewhere", () => {
    const ctx = boot({ givens: [[7, 4]], placed: [[0, 2]] });
    const st = stroke(ctx, { anchorNum: 2, startCell: 0 });
    ctx.drawExtend(3); // would lay 3, 4, 5 — 4 is printed at cell 7
    assert.deepEqual(st.trail, [], "a jump is all-or-nothing");
  });

  it("stops at the board's edge instead of numbering past it", () => {
    const ctx = boot({ placed: [[0, 35]] });
    const st = stroke(ctx, { anchorNum: 35, startCell: 0 });
    ctx.drawExtend(3); // 36 fits, 37 and 38 do not
    assert.deepEqual(st.trail, [], "the whole jump refuses rather than laying 37");
    ctx.drawExtend(1);
    assert.deepEqual([...st.nums.values()], [36]);
  });
});
