import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { repoPath } from "./helpers/repo.mjs";

// Extract the real eligibility function from the page so the test
// cannot drift from what ships.
const html = readFileSync(repoPath("play/index.html"), "utf8");
const start = html.indexOf("function freePoolEligibleIndices");
const end = html.indexOf("\n/* Deal one Free Play board", start);
assert.ok(start > 0 && end > start, "eligibility function found");
const src = html.slice(start, end);

function eligible({ n, recent = [], session = [] }) {
  const ctx = {
    freePoolCount: () => n,
    freePoolRecentMap: () => ({ "6-expert": recent }),
    freePoolSessionDealt: { "6-expert": new Set(session) },
  };
  vm.createContext(ctx);
  vm.runInContext(src + "\nthis.f = freePoolEligibleIndices;", ctx);
  return [...ctx.f(6, "expert")]; // copy out of the vm realm
}
const range = (n) => [...Array(n).keys()];

test("strict window: recent and session both excluded", () => {
  assert.deepEqual(eligible({ n: 5, recent: [0, 1], session: [2] }), [3, 4]);
});
test("6-expert shape (75 boards, recent-100): exhaustion recycles, never empties", () => {
  // Every board in the persistent recent list, fresh session. The old
  // policy returned [] here forever, because the recent list only
  // slides on a pool deal.
  // 74, not 75: board 74 was dealt most recently (last session), so
  // recycling must not serve it again immediately.
  assert.deepEqual(eligible({ n: 75, recent: range(75) }), range(74));
});
test("tier 2 keeps the session exclusion", () => {
  assert.deepEqual(eligible({ n: 75, recent: range(75), session: [0, 1, 2] }), range(74).slice(3));
});
test("tier 3: session dealt the whole cell, only the last board is held back", () => {
  const out = eligible({ n: 75, recent: [...range(74), 74], session: range(75) });
  assert.equal(out.length, 74);
  assert.ok(!out.includes(74));
});
test("absent cell still returns empty (generator remains the only path)", () => {
  assert.deepEqual(eligible({ n: 0 }), []);
});

test("single-board cell still deals (no alternative to hold back for)", () => {
  assert.deepEqual(eligible({ n: 1, recent: [0], session: [0] }), [0]);
});
