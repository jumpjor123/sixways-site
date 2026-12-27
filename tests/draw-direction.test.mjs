import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { slicePlaySource, runInPlayContext } from "./helpers/play-page.mjs";

// Production draw machine only — direction choice and extension
// come from the page, not a reimplementation here.
const drawSrc = slicePlaySource("function drawHeadCell", "function drawCommit");

// A straight row of cells 0..7, as in draw-givens.test.mjs.
function boot({ givens = [], placed = [], backward = false } = {}) {
  const cells = Array.from({ length: 8 }, (_, i) => ({
    id: i,
    nbrs: [i - 1, i + 1].filter((n) => n >= 0 && n < 8)
  }));
  const givenMap = new Map(givens);
  const givenByNum = new Map(givens.map(([c, n]) => [n, c]));
  const placedMap = new Map(placed);
  const placedByNum = new Map(placed.map(([c, n]) => [n, c]));
  return runInPlayContext(drawSrc, {
    G: { N: 36, cells, givens: givenMap, givenByNum },
    placed: placedMap,
    drawStroke: null,
    backwardEffective: () => backward,
    // Mirrors the page's cellOfNum: givens count as on the board.
    cellOfNum: (n) => (givenByNum.has(n) ? givenByNum.get(n) : placedByNum.has(n) ? placedByNum.get(n) : -1)
  });
}

function begin(ctx, anchorNum, startCell) {
  const dir = ctx.drawStrokeDir(anchorNum);
  ctx.drawStroke = { anchorNum, dir, trail: [], nums: new Map(), trailNums: 0, startCell };
  return ctx.drawStroke;
}

describe("draw direction follows the working-direction toggle", () => {
  it("counts down from a high given when reverse is on, even with the next number open", () => {
    // The reported board in miniature: 27 printed, 26 and 28 both
    // unplaced. Forward used to win unconditionally, so the
    // toggle changed nothing here.
    const ctx = boot({ givens: [[4, 27]], backward: true });
    const st = begin(ctx, 27, 4);
    assert.equal(st.dir, -1);
    ctx.drawExtend(3);
    ctx.drawExtend(2);
    assert.deepEqual([...st.nums.values()], [26, 25]);
  });

  it("still counts up when the toggle is forward", () => {
    const ctx = boot({ givens: [[4, 27]] });
    const st = begin(ctx, 27, 4);
    assert.equal(st.dir, 1);
    ctx.drawExtend(5);
    assert.deepEqual([...st.nums.values()], [28]);
  });

  it("numbers a fast reverse swipe's cells distinctly, descending", () => {
    const ctx = boot({ givens: [[4, 27]], backward: true });
    const st = begin(ctx, 27, 4);
    ctx.drawExtend(1); // one jump, three cells
    assert.deepEqual(st.trail, [3, 2, 1]);
    assert.deepEqual([...st.nums.values()], [26, 25, 24]);
  });

  it("stops at a given printed elsewhere rather than skipping it, going down", () => {
    const ctx = boot({ givens: [[4, 27], [7, 25]], backward: true });
    const st = begin(ctx, 27, 4);
    ctx.drawExtend(3); // 26 fits
    ctx.drawExtend(2); // 25 is printed at cell 7
    assert.deepEqual([...st.nums.values()], [26]);
  });

  it("locks through a given that is exactly next going down, then continues", () => {
    const ctx = boot({ givens: [[4, 27], [2, 25]], backward: true });
    const st = begin(ctx, 27, 4);
    ctx.drawExtend(3);
    ctx.drawExtend(2); // the given's own cell
    ctx.drawExtend(1); // 24 beyond it
    assert.deepEqual(st.trail, [3, 2, 1]);
    assert.deepEqual([...st.nums.values()], [26, 25, 24]);
  });

  it("falls back to the open side when the chosen side is sealed", () => {
    // Reverse on, but 17 already sits beside 18: the stroke runs
    // forward, mirroring forward mode at the top number.
    const ctx = boot({ givens: [[4, 18]], placed: [[0, 17]], backward: true });
    assert.equal(ctx.drawStrokeDir(18), 1);
    const fwd = boot({ givens: [[4, 36]] });
    assert.equal(fwd.drawStrokeDir(36), -1, "forward at 36 still counts down");
  });

  it("refuses a stroke when neither side is open", () => {
    const ctx = boot({ givens: [[4, 18]], placed: [[0, 17], [1, 19]], backward: true });
    assert.equal(ctx.drawStrokeDir(18), 0);
  });
});
