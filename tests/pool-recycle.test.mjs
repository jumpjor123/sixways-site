import test from "node:test";
import assert from "node:assert/strict";
import { core, makePool, seeded4 } from "./helpers/pool.mjs";

/* Recycling tiers, now over records and immutable ids. The core owns
   eligibility, so these run the shipped function directly rather
   than extracting page source. */
function setup(n, { retiredIds = [] } = {}) {
  const p = makePool(seeded4.slice(0, n).map((source, i) => ({
    source, cell: "4-expert", retired: retiredIds.includes(i),
  })));
  assert.equal(core.setFreePool(p), true);
  return (recent = [], session = []) =>
    core.freePoolEligibleRecords(4, "expert", recent, new Set(session)).map((r) => r.id);
}
const range = (n) => [...Array(n).keys()];

test("strict window: recent and session both excluded", () => {
  assert.deepEqual(setup(5)([0, 1], [2]), [3, 4]);
});
test("thin label (75 boards, recent-100): exhaustion recycles, never empties", () => {
  // Every board in the persistent recent list, fresh session. The old
  // policy returned [] here forever, because the recent list only
  // slides on a pool deal. 74, not 75: board 74 was dealt most
  // recently (last session), so recycling must not serve it again.
  assert.deepEqual(setup(75)(range(75)), range(74));
});
test("tier 2 keeps the session exclusion", () => {
  assert.deepEqual(setup(75)(range(75), [0, 1, 2]), range(74).slice(3));
});
test("tier 3: session dealt everything dealable, only the last board is held back", () => {
  const out = setup(75)(range(75), range(75));
  assert.equal(out.length, 74);
  assert.ok(!out.includes(74));
});
test("a label with no passing boards returns empty, for the caller to surface", () => {
  setup(5);
  assert.deepEqual(core.freePoolEligibleRecords(4, "easy", [], new Set()), []);
  assert.deepEqual(core.freePoolEligibleRecords(6, "expert", [], new Set()), []);
});
test("single-board label still deals (no alternative to hold back for)", () => {
  assert.deepEqual(setup(1)([0], [0]), [0]);
});
test("retired boards never recycle back, in any tier", () => {
  const eligible = setup(5, { retiredIds: [3, 4] });
  assert.deepEqual(eligible(), [0, 1, 2]);
  assert.deepEqual(eligible([0, 1, 2]), [0, 1]);           // tier 2
  assert.deepEqual(eligible([0, 1, 2], [0, 1, 2]), [0, 1]); // tier 3
  // Even when the only recent entry is retired, dealing stays clean.
  assert.deepEqual(eligible([4], [0, 1, 2]), [0, 1, 2]);
});
test("all retired is empty, not a fallback", () => {
  assert.deepEqual(setup(3, { retiredIds: [0, 1, 2] })(), []);
});

/* Nearest-difficulty fallback (Jordan's ruling 2026-12-22): empty
   label deals nearest at same size, ties prefer easier, null only
   when nothing at the size is dealable. */
test("nearest diff: asked label dealable returns itself", () => {
  setup(3); // 4-expert only
  assert.equal(core.freePoolNearestDiff(4, "expert"), "expert");
});
test("nearest diff: empty label walks to nearest, tie prefers easier", () => {
  // Only expert dealable: hard->expert, medium->expert (only option).
  setup(3);
  assert.equal(core.freePoolNearestDiff(4, "hard"), "expert");
  assert.equal(core.freePoolNearestDiff(4, "easy"), "expert");
  // Nothing at another size: null (the remaining error case).
  assert.equal(core.freePoolNearestDiff(6, "easy"), null);
  assert.equal(core.freePoolNearestDiff(4, "bogus"), null);
});
test("nearest diff: equidistant prefers easier, retired doesn't count", () => {
  const p = makePool([
    ...seeded4.slice(0, 2).map((source) => ({ source, cell: "4-easy" })),
    ...seeded4.slice(2, 4).map((source) => ({ source, cell: "4-hard" })),
  ]);
  assert.equal(core.setFreePool(p), true);
  assert.equal(core.freePoolNearestDiff(4, "medium"), "easy"); // tie easy/hard
  assert.equal(core.freePoolNearestDiff(4, "expert"), "hard");
});
