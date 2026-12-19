#!/usr/bin/env node
/**
 * Harness self-test.
 *
 * 1. Instrumented v2 matches generateSeededV2 on a frozen seed sample.
 * 2. A known-good pool board passes independent verification.
 * 3. A board with a deliberately redundant link is rejected (gate 4).
 * 4. A board with two solutions is rejected (gate 1).
 *
 * Exit 0 only if every check passes.
 */

import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { frozenSeeds } from "./cells.mjs";
import {
  verifyBoard,
  fingerprint,
  addRedundantPathLink,
  stripToEndpoints,
  uniquenessRecount,
} from "./verify.mjs";
import { generateSeededV2Instrumented, fingerprint as fp2 } from "./v2-instrumented.mjs";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const core = require(join(here, "..", "..", "play", "sixways-core.js"));
const pool = JSON.parse(readFileSync(join(here, "..", "..", "play", "freeplay-pool-v1.json"), "utf8"));

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log("ok  " + name); }
  else { failed++; console.log("FAIL " + name + (extra ? " — " + extra : "")); }
}

// ---- 1. bit-identity of the instrumented copy ----
const identitySeeds = frozenSeeds(3);
const identityCells = [
  [4, "easy"], [4, "medium"], [4, "hard"], [4, "expert"],
  [5, "medium"],
];
for (const [side, diff] of identityCells) {
  for (const seed of identitySeeds) {
    const shipped = core.generateSeededV2(side, diff, seed);
    const copied = generateSeededV2Instrumented(side, diff, seed, null);
    const same = shipped && copied.puzzle && fingerprint(shipped) === fp2(copied.puzzle);
    check(
      `identity ${side}-${diff} seed ${seed}`,
      same,
      same ? "" : `shipped=${shipped && fingerprint(shipped)} copy=${copied.puzzle && fp2(copied.puzzle)}`
    );
  }
}

// ---- 2. known-good pool board ----
const goodRec = pool.boards.find((b) => b.cell === "4-medium" && b.links.length > 0) || pool.boards.find((b) => b.cell === "4-hard");
const good = core.boardFromFreePoolRecord(goodRec);
const goodVerdict = verifyBoard(good, core, { side: goodRec.side, diff: goodRec.diff, cells: 36 });
check("known-good pool board accepted", goodVerdict.pass === true, JSON.stringify(goodVerdict.gates));

// ---- 3. redundant link ----
let redundant = addRedundantPathLink(good);
check("constructed a board with an extra path link", !!redundant && redundant.links.size === good.links.size + 1);
if (redundant) {
  const uniq = uniquenessRecount(redundant, core);
  check("redundant-link board is still unique", uniq.unique === true, JSON.stringify(uniq));
  const v = verifyBoard(redundant, core, { side: good.side, diff: good.diff, cells: 36 });
  check(
    "harness rejects redundant link",
    v.pass === false && (v.bucket === "gate4" || (v.gates && v.gates.gate4 === false)),
    JSON.stringify({ bucket: v.bucket, gates: v.gates, added: redundant.addedLink })
  );
}

// If the first pool board had no spare path edge, try a 4-hard board.
if (!redundant) {
  const rec = pool.boards.find((b) => b.cell === "4-hard");
  const p = core.boardFromFreePoolRecord(rec);
  redundant = addRedundantPathLink(p);
  const v = verifyBoard(redundant, core, { side: 4, diff: "hard", cells: 36 });
  check("harness rejects redundant link (fallback board)", v.pass === false && v.bucket === "gate4", JSON.stringify(v.gates));
}

// ---- 4. two solutions ----
const loose = stripToEndpoints(good);
const looseUniq = uniquenessRecount(loose, core);
check("endpoint-only board has two solutions", looseUniq.count >= 2 && !looseUniq.capped, JSON.stringify(looseUniq));
const looseVerdict = verifyBoard(loose, core, { side: good.side, diff: good.diff, cells: 36 });
check(
  "harness rejects two-solution board",
  looseVerdict.pass === false && looseVerdict.bucket === "gate1",
  JSON.stringify({ bucket: looseVerdict.bucket, uniqueness: looseVerdict.uniqueness })
);

// Gate 4 exemption note: a fully-linked unique board can pass core
// gate 4 via the cap exemption. The cheat we care about is a
// decorative diamond on an otherwise sparse board, which the
// redundant-link case covers.

console.log(`\nself-test: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
