// Daily pool tests (SPEC §7, sixways-daily-pool-2026-12-05):
// pool integrity, day routing across the v1/v2/pool/post-horizon
// boundaries, and v3 share-code canonicalisation.
// Run: node play/test/daily-pool.test.mjs   (exit 0 = all pass)
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const core = require(join(here, "..", "sixways-core.js"));
const pool = JSON.parse(readFileSync(join(here, "..", "daily-pool-v1.json"), "utf8"));

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; }
  else { failed++; console.log("FAIL: " + name + (extra ? " — " + extra : "")); }
}
function fingerprint(p) {
  const g = [...p.givens.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(",");
  const l = [...p.links].sort().join(",");
  const s = [];
  for (let n = 1; n <= p.N; n++) s.push(String(p.solByNum[n]));
  return `${g}|${l}|${s.join(",")}`;
}
function recordFingerprint(rec) {
  const g = rec.givens.map(([num, cell]) => [cell, num]).sort((a, b) => a[0] - b[0]).map(([c, n]) => `${c}:${n}`).join(",");
  const l = [...rec.links].sort().join(",");
  return `${g}|${l}|${rec.solution.join(",")}`;
}

// ---- Pool file integrity: header hash over the canonical payload ----
const payloadSha = createHash("sha256").update(JSON.stringify(pool.days)).digest("hex");
check("pool payload sha256 == header", payloadSha === pool.sha256, payloadSha);
check("pool header shape", pool.poolFormat === 1 && pool.cutoverDay === 62 && pool.firstDay === 62 && pool.lastDay === 792 && pool.days.length === 731);
check("cutover constants", core.DAILY_POOL_CUTOVER_DAY === 62 && core.DAILY_POOL_LAST_DAY === 792 && core.BOARD_CODE_VERSION === 4);
check("version map", core.dailyVersionForDay(0) === 1 && core.dailyVersionForDay(4) === 1 &&
  core.dailyVersionForDay(5) === 2 && core.dailyVersionForDay(61) === 2 &&
  core.dailyVersionForDay(62) === 3 && core.dailyVersionForDay(792) === 3 &&
  core.dailyVersionForDay(793) === 2 && core.dailyVersionForDay(5000) === 2);

// ---- Baseline: derivation with NO pool loaded ----
const baseline = new Map();
for (let d = 0; d <= 61; d++) baseline.set(d, fingerprint(core.generateDaily(d)));
for (const d of [793, 800]) baseline.set(d, fingerprint(core.generateDaily(d)));
// A pool day has no second board: without a verified pool the
// core refuses it rather than deriving a substitute under a v3
// code (21 Dec 2026; this check used to pin the derivation).
check("no pool: pool days refuse, never derive", core.generateDaily(62) === null && core.generateDaily(400) === null && core.generateDaily(792) === null);

// ---- Load the pool: structural validation accepts the real file ----
check("setDailyPool accepts the shipped pool", core.setDailyPool(pool) === true);
check("malformed pool refused", core.setDailyPool({ poolFormat: 1, cutoverDay: 62, firstDay: 62, lastDay: 792, days: pool.days.slice(1) }) === false);
{
  // Deep validation: a structurally complete pool whose day-100
  // record carries a given that contradicts its solution is refused.
  const tampered = JSON.parse(JSON.stringify(pool));
  tampered.days[38].givens[0] = [tampered.days[38].givens[0][0], (tampered.days[38].givens[0][1] + 1) % 36];
  if (tampered.days[38].solution[tampered.days[38].givens[0][0] - 1] === tampered.days[38].givens[0][1]) tampered.days[38].givens[0][1] = (tampered.days[38].givens[0][1] + 1) % 36;
  check("given contradicting solution refused", core.setDailyPool(tampered) === false);
  const badLink = JSON.parse(JSON.stringify(pool));
  badLink.days[0].links = ["99-100"];
  check("out-of-range link refused", core.setDailyPool(badLink) === false);
}
check("pool still loaded after refused load", core.dailyPoolRecord(62) !== null);

// ---- Routing sweep: pre-cutover days identical to derivation ----
let preOk = true;
for (let d = 0; d <= 61; d++) {
  if (fingerprint(core.generateDaily(d)) !== baseline.get(d)) { preOk = false; console.log("  pre-cutover changed: day", d); break; }
}
check("days 0-61 identical with pool loaded", preOk);

// ---- Routing sweep: every pool day renders its record ----
let poolOk = true, poolVersionOk = true;
for (let d = 62; d <= 792; d++) {
  const p = core.generateDaily(d);
  if (!p || fingerprint(p) !== recordFingerprint(pool.days[d - 62])) { poolOk = false; console.log("  pool mismatch: day", d); break; }
  if (p.version !== 3 || p.fallback) poolVersionOk = false;
}
check("days 62-792 render their pool records", poolOk);
check("pool boards carry version 3, never fallback", poolVersionOk);

// ---- Post-horizon: v2 derivation, exactly the pre-pool behaviour ----
for (const d of [793, 800]) {
  check(`day ${d} post-horizon == derivation`, fingerprint(core.generateDaily(d)) === baseline.get(d));
}

// ---- Spot gate check: pool boards pass the core gate set ----
for (const d of [62, 63, 200, 427, 792]) {
  const p = core.generateDaily(d);
  check(`day ${d} evaluateGates pass`, core.evaluateGates(p, Date.now() + 30000).pass === true);
}

// ---- Share codes: v3 canonicalisation ----
for (const d of [4, 5, 61, 62, 63, 400, 792, 793]) {
  const code = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: d, version: core.dailyVersionForDay(d) });
  const dec = core.decodeBoardCode(code);
  check(`daily code day ${d}`, dec.ok && dec.day === d && dec.version === core.dailyVersionForDay(d) && dec.code === code);
}
// A v1-stamped alias for a pool day canonicalizes to the v3 code.
{
  const alias = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 62, version: 1 });
  const canon = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 62, version: 3 });
  const dec = core.decodeBoardCode(alias);
  check("v1 alias for day 62 -> v3 canonical", dec.ok && dec.version === 3 && dec.code === canon);
}
// A v3-stamped alias for a v2 day canonicalizes DOWN to the day's version.
{
  const alias = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 30, version: 3 });
  const dec = core.decodeBoardCode(alias);
  check("v3 alias for day 30 -> v2 canonical", dec.ok && dec.version === 2 && dec.code === core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 30, version: 2 }));
}
// Free codes: version 3 is defined ONLY for pool dailies — no free
// generation carries it and no encoder can mint it, so a free code
// stamped 3 reports future-version (it must not silently deal the
// v1 board under a v3 label). Version 4 is the stored-pool free
// code: it encodes only with a poolIndex, and that code decodes as
// version 4 with the same index. A v4 stamp without poolIndex is
// refused by the encoder (null) — decode(null) is invalid, which
// is not a future-version result.
{
  const code = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 12345, version: 3 });
  const dec = core.decodeBoardCode(code);
  check("free v3 code rejected as future-version", !dec.ok && dec.reason === "future-version");
  const freePool = JSON.parse(readFileSync(join(here, "..", "freeplay-pool-v1.json"), "utf8"));
  const rec = freePool.boards.find((b) => b.version === 4 && b.side === 4);
  check("shipped pool has a side-4 v4 record", !!rec);
  const v4 = rec && core.encodeBoardCode({
    mode: "free", side: rec.side, diffKey: rec.diff, poolIndex: rec.index, version: 4
  });
  const v4dec = core.decodeBoardCode(v4);
  check("free v4 with poolIndex encodes and decodes as version 4",
    typeof v4 === "string" && v4dec.ok && v4dec.version === 4 && v4dec.poolIndex === rec.index);
  const refused = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 12345, version: 4 });
  check("free v4 without poolIndex is refused by the encoder", refused === null);
}

console.log(`\ndaily-pool tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
