// Free Play pool tests (2026-12-05, Phase 2 Job B):
//  A. The shipped pool file's header digest matches the payload and
//     the digest PINNED in play/index.html (FREE_POOL_SHA256).
//  B. setFreePool accepts the shipped file; per-cell counts match
//     the header; every record materializes to a board whose
//     givens/links/solution agree with the record, stamped
//     servePath "pool" with the record's measured metrics.
//  C. Every pool board passes the core's v2 cheap verdict under the
//     band it was generated in (originDiff, not the dealt label);
//     every 36-cell board also passes the full evaluateGates set.
//  D. Share codes: a stratified sample round-trips — v2 records
//     regenerate the identical board from their origin seed, v4
//     stored records look up cell-for-cell through the decoded
//     cell+poolIndex (they carry no seed).
// CI-gated since 2026-12-27 as its own parallel job in
// .github/workflows/test.yml (section D regenerates side-5/6 boards,
// so it is the slow leg); `npm run test:free-pool` runs it alone.
//  E. Malformed pools are refused and prior state survives.
//  F. Deal discipline after the fallback removal: dealSeededV2 /
//     dealSeeded never return the floor board (fallback+unranked),
//     and every returned board carries a serve-path tag.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const playDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const core = require(join(playDir, "sixways-core.js"));
const pool = JSON.parse(readFileSync(join(playDir, "freeplay-pool-v1.json"), "utf8"));
const html = readFileSync(join(playDir, "index.html"), "utf8");

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) passed++;
  else { failed++; console.log("FAIL:", name, extra || ""); }
}

/* ---- A. file integrity + pin ---- */
const payloadHash = createHash("sha256").update(JSON.stringify(pool.boards)).digest("hex");
check("header sha256 == payload hash", pool.sha256 === payloadHash, pool.sha256);
const pin = /var FREE_POOL_SHA256 = "([0-9a-f]{64})"/.exec(html);
check("page pins a free-pool digest", !!pin);
check("pinned digest == file digest", !!pin && pin[1] === pool.sha256, pin && pin[1]);

/* ---- B. install + materialization ---- */
check("setFreePool accepts shipped pool", core.setFreePool(pool) === true);
let total = 0;
for (const [cell, count] of Object.entries(pool.cells)) {
  check(`count ${cell}`, core.freePoolCount(cell) === count, `${core.freePoolCount(cell)} != ${count}`);
  total += count;
}
check("header total == boards length", total === pool.boards.length, `${total} != ${pool.boards.length}`);
check("absent cell counts 0", core.freePoolCount("7-easy") === 0); // all 12 real cells are populated
let materialized = 0;
for (const rec of pool.boards) {
  const p = core.boardFromFreePoolRecord(rec);
  const givensOk = p.givens.size === rec.givens.length &&
    rec.givens.every(([n, c]) => p.givens.get(c) === n && p.solution.get(c) === n);
  const linksOk = p.links.size === rec.links.length && rec.links.every(l => p.links.has(l));
  const solOk = rec.solution.every((cell, i) => p.solByNum[i + 1] === cell);
  if (givensOk && linksOk && solOk && p.servePath === "pool" && p.poolIndex === rec.index &&
      p.poolCell === rec.cell && p.seed32 === rec.seed32 && p.fallback === false &&
      p.metrics && p.metrics.nodes === rec.metrics.nodes) materialized++;
  else console.log("  bad materialization:", rec.cell, rec.index);
}
check("all records materialize faithfully", materialized === pool.boards.length, `${materialized}/${pool.boards.length}`);

/* ---- C. gate verdicts ---- */
// Gates judge the band a board was GENERATED under (originDiff for
// re-binned v2 records), not the label it is dealt at: the pool
// deliberately deals hundreds of boards at a different difficulty,
// and grading those against the played label's gate-6 limit fails
// boards that are exactly as designed. Stored v4 records carry no
// originDiff; their own diff is the band.
const asGenerated = (rec) => {
  const p = core.boardFromFreePoolRecord(rec);
  p.diff = rec.originDiff || rec.diff;
  return p;
};
let cheapOk = 0;
for (const rec of pool.boards) {
  if (core.v2CheapVerdict(asGenerated(rec)).pass) cheapOk++;
}
check("all pool boards pass v2CheapVerdict", cheapOk === pool.boards.length, `${cheapOk}/${pool.boards.length}`);
let fullOk = 0, fullN = 0;
for (const rec of pool.boards) {
  if (rec.side !== 4) continue;
  fullN++;
  if (core.evaluateGates(asGenerated(rec), Date.now() + 30000).pass) fullOk++;
}
check("all 36-cell pool boards pass evaluateGates", fullOk === fullN, `${fullOk}/${fullN}`);

/* ---- D. share-code round trip on a stratified sample ---- */
const sig = (x) => JSON.stringify([
  Array.from(x.givens.entries()).sort((a, b) => a[0] - b[0]),
  Array.from(x.links).sort(), x.solByNum.slice(1)]);
const byCell = {};
for (const rec of pool.boards) (byCell[rec.cell] ||= []).push(rec);
let roundTripped = 0, sampled = 0;
for (const [cell, recs] of Object.entries(byCell)) {
  // Regenerating a seeded 60/90-cell board takes tens of seconds, so
  // the large cells sample thinly; stored v4 lookups are cheap and
  // every sampled one still runs. A script nobody can wait for is a
  // script nobody runs.
  const side = recs[0].side;
  const wanted = side === 4 ? 12 : side === 5 ? 3 : 2;
  const stride = Math.max(1, Math.floor(recs.length / wanted));
  for (let i = 0; i < recs.length; i += stride) {
    sampled++;
    const rec = recs[i];
    let ok = false;
    if (rec.version === 4) {
      const code = core.encodeBoardCode({ mode: "free", side: rec.side, diffKey: rec.diff, poolIndex: rec.index, version: 4 });
      const dec = core.decodeBoardCode(code);
      const looked = dec.ok && core.freePoolRecord(dec.side + "-" + dec.diffKey, dec.poolIndex);
      ok = dec.ok && dec.version === 4 && dec.poolIndex === rec.index && dec.seed32 === null &&
        dec.side === rec.side && dec.diffKey === rec.diff && looked &&
        sig(core.boardFromFreePoolRecord(looked)) === sig(core.boardFromFreePoolRecord(rec));
    } else {
      const mine = core.boardFromFreePoolRecord(rec);
      const diffKey = rec.originDiff || rec.diff;
      const code = core.encodeBoardCode({ mode: "free", side: rec.side, diffKey, seed32: rec.seed32, version: 2 });
      const dec = core.decodeBoardCode(code);
      const regen = core.generateSeededV2(rec.side, diffKey, rec.seed32);
      ok = dec.ok && dec.seed32 === rec.seed32 && regen && sig(regen) === sig(mine);
    }
    if (ok) roundTripped++;
    else console.log("  code mismatch:", cell, rec.index, "v" + rec.version);
  }
}
check("sampled pool boards round-trip via share code", roundTripped === sampled, `${roundTripped}/${sampled}`);

/* ---- E. malformed pools refused ---- */
const clone = () => JSON.parse(JSON.stringify(pool));
const badLink = clone(); badLink.boards[0].links = ["0-35"];
check("non-edge link refused", core.setFreePool(badLink) === false);
const badCount = clone(); badCount.cells["4-easy"] = 1;
check("header count mismatch refused", core.setFreePool(badCount) === false);
const badSol = clone(); badSol.boards[5].solution[0] = badSol.boards[5].solution[1];
check("non-permutation solution refused", core.setFreePool(badSol) === false);
const badIdx = clone(); badIdx.boards[3].index = 999;
check("index gap refused", core.setFreePool(badIdx) === false);
const badPath = clone();
{ // swap two solution cells so the path jumps (still a permutation,
  // givens repaired to stay consistent — only adjacency can catch it)
  const r = badPath.boards[0];
  const s = r.solution; [s[5], s[20]] = [s[20], s[5]];
  r.givens = r.givens.map(([n, c]) => [n, s[n - 1]]);
  r.links = [];
}
check("non-path solution refused", core.setFreePool(badPath) === false);
const badMetrics = clone(); badMetrics.boards[0].metrics.nodes = "266";
check("string metrics.nodes refused", core.setFreePool(badMetrics) === false);
check("state intact after refusals", core.freePoolCount("4-easy") === pool.cells["4-easy"]);

/* ---- F. deal discipline (fallback removal) ---- */
// A draw source stuck on one seed: every attempt produces the same
// board, so the deal either accepts it (tagged) or exhausts to the
// held best-effort / null — never the floor.
function stuckDeal(fn, side, diff, seed) {
  const p = fn(side, diff, () => seed);
  if (p === null) return "null";
  if (p.fallback && p.unranked) return "FLOOR";
  return p.servePath || "UNTAGGED";
}
const r1 = stuckDeal(core.dealSeededV2, 5, "hard", 123456789);
check("dealSeededV2 stuck-seed never floors", r1 === "generator" || r1 === "best-effort" || r1 === "null", r1);
const r2 = stuckDeal(core.dealSeeded, 4, "medium", 987654321);
check("dealSeeded stuck-seed never floors", r2 === "generator" || r2 === "best-effort" || r2 === "null", r2);
// Random deals at the fast cell are tagged and never floors.
let tagged = 0;
for (let i = 0; i < 8; i++) {
  const p = core.dealSeededV2(4, "medium", () => (Math.random() * 4294967296) >>> 0);
  if (p && !p.fallback && (p.servePath === "generator" || p.servePath === "best-effort")) tagged++;
}
check("dealSeededV2 random deals tagged, never floor", tagged === 8, `${tagged}/8`);

console.log(`\nfree-pool tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
