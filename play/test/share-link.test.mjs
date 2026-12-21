// Share-link tests (SPEC §7.1): codec vectors, round-trips,
// liberal decode, the exhaustive single-error mutation sweep,
// seeded-generation determinism, and the deal loop's purity rule.
// Run: node play/test/share-link.test.mjs   (exit 0 = all pass)
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const core = require(join(dirname(fileURLToPath(import.meta.url)), "..", "sixways-core.js"));
const vectors = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "share-link-vectors.json"), "utf8"));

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
const sha = (s) => createHash("sha256").update(s).digest("hex");

// ---- Encoding vectors: encode + decode round-trip ----
for (const v of vectors.encoding) {
  const code = v.mode === "daily"
    ? core.encodeBoardCode({ mode: "daily", side: v.side, diffKey: v.diffKey, day: v.day })
    : core.encodeBoardCode({ mode: "free", side: v.side, diffKey: v.diffKey, seed32: v.seed32 });
  check(`encode ${v.display}`, code === v.code, `got ${code}`);
  check(`display ${v.display}`, core.formatBoardCode(code) === v.display);
  const dec = core.decodeBoardCode(v.display);
  // Daily canonical codes follow the generator cutovers (v2 from
  // day 5, v3 pool from day 62): a code stamped with any other
  // version for a day canonicalizes to that day's version. Free
  // codes preserve their version.
  const expectedCode = v.mode === "daily"
    ? core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: v.day, version: core.dailyVersionForDay(v.day) })
    : v.code;
  check(`decode ${v.display}`, dec.ok && dec.mode === v.mode && dec.side === v.side && dec.diffKey === v.diffKey &&
    (v.mode === "daily" ? dec.day === v.day : dec.seed32 === v.seed32) && dec.code === expectedCode);
}
// The spec's four worked examples, pinned literally.
check("worked example 1", core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 987654321 }) === "44xdwt5hm");
check("worked example 2", core.encodeBoardCode({ mode: "free", side: 6, diffKey: "expert", seed32: 4294967294 }) === "5fzzzzzyn");
check("worked example 3", core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 30 }) === "6400040yk");
check("worked example 4", core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: -1 }) === "640003zzr");
check("worked example 1 stream seed", core.freeStreamSeed(987654321) === 0xBBDC8FE064D2F3E6n);

// ---- Round-trip property test (deterministic PRNG in the test) ----
let rngState = 0x2545F491;
function rnd32() { rngState ^= rngState << 13; rngState ^= rngState >>> 17; rngState ^= rngState << 5; rngState >>>= 0; return rngState; }
const DIFFS = ["easy", "medium", "hard", "expert"];
for (let i = 0; i < 500; i++) {
  const side = 4 + (rnd32() % 3), diffKey = DIFFS[rnd32() % 4], seed32 = rnd32();
  const code = core.encodeBoardCode({ mode: "free", side, diffKey, seed32 });
  const dec = core.decodeBoardCode(code);
  if (!(dec.ok && dec.side === side && dec.diffKey === diffKey && dec.seed32 === seed32)) {
    check(`round-trip free #${i}`, false, code); break;
  }
  if (i === 499) check("round-trip free x500", true);
}
for (let i = 0; i < 200; i++) {
  const day = (rnd32() % 8192) - 4096;
  const code = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day });
  const dec = core.decodeBoardCode(code);
  if (!(dec.ok && dec.mode === "daily" && dec.day === day)) { check(`round-trip daily #${i}`, false, code); break; }
  if (i === 199) check("round-trip daily x200", true);
}

// ---- Liberal decode: case, hyphens, spaces, O/I/L aliases ----
check("liberal: uppercase grouped", core.decodeBoardCode("44X-DWT-5HM").seed32 === 987654321);
check("liberal: spaces", core.decodeBoardCode(" 44x dwt 5hm ").seed32 === 987654321);
check("liberal: O for 0", core.decodeBoardCode("64OOO4OYK").day === 30);
check("liberal: L for 1", core.decodeBoardCode("6400040LW").day === 1);
check("liberal: I for 1", core.decodeBoardCode("6400040IW").day === 1);
check("liberal: mixed case", core.decodeBoardCode("44xDwT5hM").seed32 === 987654321);

// ---- Rejections ----
check("reject: bad checksum", !core.decodeBoardCode("44xdwt5h9").ok);
check("reject: wrong length short", !core.decodeBoardCode("44xdwt5h").ok);
check("reject: wrong length long", !core.decodeBoardCode("44xdwt5hmx").ok);
check("reject: out-of-alphabet U", !core.decodeBoardCode("44xdwt5hu").ok);
check("reject: empty", !core.decodeBoardCode("").ok);
check("reject: non-string", !core.decodeBoardCode(null).ok);
check("reject: daily field 8192 (non-canonical)", (() => {
  // Hand-build a code with field 8192 and a valid checksum.
  const P = (((1 * 2 + 1) * 4 + 0) * 4 + 1) * 4294967296 + 8192;
  let x = P; const digits = [];
  for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
  const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") + core.BOARD_CODE_ALPHABET[core.boardCodeChecksum(digits)];
  const dec = core.decodeBoardCode(code);
  return !dec.ok && dec.reason === "invalid";
})());
check("future version: valid v5 code reports future-version", (() => {
  // Stored pool boards (2026-12-20) raised BOARD_CODE_VERSION to 4,
  // so the future-version probe moves to v5.
  const P = (((5 * 2 + 0) * 4 + 0) * 4 + 1) * 4294967296 + 42;
  let x = P; const digits = [];
  for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
  const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") + core.BOARD_CODE_ALPHABET[core.boardCodeChecksum(digits)];
  const dec = core.decodeBoardCode(code);
  return !dec.ok && dec.reason === "future-version";
})());
check("encode: NaN / fractional day rejected", core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: NaN }) === null
  && core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 1.5 }) === null);
check("daily alias (side/diff bits set) decodes to the canonical code", (() => {
  // Hand-build a daily code with sideCode 1 (side 5) + diffCode 3
  // (expert), day 30, valid checksum: the daily's parameters are
  // fixed (4/medium), so it must decode as the canonical day code.
  const P = (((1 * 2 + 1) * 4 + 1) * 4 + 3) * 4294967296 + (30 + 4096);
  let x = P; const digits = [];
  for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
  const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") + core.BOARD_CODE_ALPHABET[core.boardCodeChecksum(digits)];
  const dec = core.decodeBoardCode(code);
  return dec.ok && dec.mode === "daily" && dec.day === 30 && dec.side === 4
    && dec.diffKey === "medium" && dec.code === "a400040yb"; // day 30 is post-cutover: canonical code is the v2 code
})());

// ---- Exhaustive single-error mutations (SPEC §7.1: 279 per code) ----
// The corrected §2.3 checksum (GF(32) weighted sum, weights x^1..x^8)
// provably rejects EVERY single-character substitution: a payload
// substitution shifts the check by delta*w_i (nonzero in GF(32)) and
// a check-character substitution mismatches directly. These sweeps
// assert the full 279/279 on the three pinned codes. (The original
// mod-31 sum accepted the 0<->Z payload class — delta 31 === 0 mod
// 31 — which is why the checksum was replaced in place 2026-11-30.)
function mutationSweep(code, label) {
  const ALPHA = core.BOARD_CODE_ALPHABET;
  const upper = code.toUpperCase();
  let total = 0, rejected = 0;
  for (let pos = 0; pos < 9; pos++) {
    for (let a = 0; a < 32; a++) {
      const ch = ALPHA[a];
      if (ch === upper[pos]) continue;
      total++;
      const mutated = upper.slice(0, pos) + ch + upper.slice(pos + 1);
      if (!core.decodeBoardCode(mutated).ok) rejected++;
      else check(`mutation ${label} pos${pos} ${upper[pos]}->${ch} unexpectedly accepted`, false, mutated);
    }
  }
  check(`mutation sweep ${label}: 279 mutations`, total === 279, `got ${total}`);
  check(`mutation sweep ${label}: all 279 rejected`, rejected === 279, `${rejected} rejected`);
  console.log(`  mutation sweep ${label}: ${rejected}/279 rejected`);
}
mutationSweep("44xdwt5hm", "ex1-free");
mutationSweep("6400040yk", "ex3-daily");
mutationSweep("5fzzzzzyn", "ex2-free");

// ---- Exhaustive transpositions (SPEC §2.3: every pair, every code) ----
// Swapping any two different characters must also fail: a payload
// pair shifts the check by delta*(w_i XOR w_j) != 0 (distinct
// weights), and a payload<->check swap could only survive if some
// weight were 1 — none is (weights are x^1..x^8).
function transpositionSweep(code, label) {
  const upper = code.toUpperCase();
  let total = 0, rejected = 0;
  for (let i = 0; i < 9; i++) {
    for (let j = i + 1; j < 9; j++) {
      if (upper[i] === upper[j]) continue;
      total++;
      const arr = upper.split("");
      [arr[i], arr[j]] = [arr[j], arr[i]];
      if (!core.decodeBoardCode(arr.join("")).ok) rejected++;
      else check(`transposition ${label} pos${i}<->${j} unexpectedly accepted`, false, arr.join(""));
    }
  }
  check(`transposition sweep ${label}: all rejected`, rejected === total, `${rejected}/${total}`);
  console.log(`  transposition sweep ${label}: ${rejected}/${total} rejected`);
}
transpositionSweep("44xdwt5hm", "ex1-free");
transpositionSweep("6400040yk", "ex3-daily");
transpositionSweep("5fzzzzzyn", "ex2-free");

// ---- Board vectors: code -> board fingerprint + sha256 ----
// Day 365 is a pool day, so its board is the bundled record and
// the pool has to be loaded to serve it at all. Until 21 Dec 2026
// this vector pinned the v2 derivation instead — the different
// puzzle a failed pool fetch used to deal under a code that
// canonicalizes to v3. The fingerprint now carries the pool
// board; the v2-era alias code stays, so the vector also proves
// the alias opens the canonical board.
check("daily pool loads for the board vectors",
  core.setDailyPool(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "daily-pool-v1.json"), "utf8"))) === true);
for (const v of vectors.boards) {
  const p = v.mode === "daily" ? core.generateDaily(v.day) : core.generateSeeded(v.side, v.diffKey, v.seed32);
  check(`board vector ${v.code}`, !!p, "generation returned null");
  if (!p) continue;
  const fp = fingerprint(p);
  check(`board fingerprint ${v.code}`, fp === v.fingerprint && sha(fp) === v.sha256);
  if (v.mode === "free") check(`board seed32 ${v.code}`, p.seed32 === v.seed32);
}

// ---- Determinism: same code -> same board, repeated runs ----
for (const [side, diffKey, seed32] of [[4, "medium", 987654321], [5, "hard", 123456789], [6, "easy", 20261130]]) {
  const a = fingerprint(core.generateSeeded(side, diffKey, seed32));
  const b = fingerprint(core.generateSeeded(side, diffKey, seed32));
  check(`determinism ${side}/${diffKey}/${seed32}`, a === b);
}
// Fallback-path determinism: the floor for a seed is the same board
// on every run (the chain's last rung is by construction).
{
  const fpOf = (p) => fingerprint(p);
  const v = vectors.boards.find((b) => b.mode === "free");
  const again = core.generateSeeded(v.side, v.diffKey, v.seed32);
  check("vector regeneration is stable", fpOf(again) === v.fingerprint);
}
// Daily goldens: days -1/0/1 are pre-cutover and unchanged; day 365
// is a pool day and its vector above carries the pool record
// (repointed 2026-12-21 — it had pinned the derived substitute).
for (const day of [-1, 0, 1, 365]) {
  const v = vectors.boards.find((b) => b.mode === "daily" && b.day === day);
  check(`daily golden day ${day} present`, !!v);
}

// ---- Generator v2 (2026-12-04): codec, cutover, purity ----
// v2 codes round-trip with their version preserved.
{
  const code = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 987654321, version: 2 });
  check("v2 code value", code === "84xdwt5hc", code);
  const dec = core.decodeBoardCode(code);
  check("v2 code decodes as v2", dec.ok && dec.version === 2 && dec.seed32 === 987654321 && dec.code === code);
  const dcode = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 30, version: 2 });
  const ddec = core.decodeBoardCode(dcode);
  check("v2 daily code round-trips", ddec.ok && ddec.version === 2 && ddec.day === 30 && ddec.code === dcode);
  const stale = core.decodeBoardCode("6400040yk"); // the v1 day-30 code
  check("v1 code for a post-cutover day canonicalizes to v2", stale.ok && stale.version === 2 && stale.code === dcode);
  const pre = core.decodeBoardCode("64000401w"); // day 1, pre-cutover
  check("v1 code for a pre-cutover day stays v1", pre.ok && pre.version === 1 && pre.day === 1 && pre.code === "64000401w");
}
// Cutover: day 4 is the v1 chain's board; day 5 is a v2 board.
{
  const p4 = core.generateDaily(4);
  const v1Day4 = core.generateSeededChain(4, "medium", core.dailySeed(4), null, null);
  check("day 4 stays v1", p4.version === 1 && fingerprint(p4) === fingerprint(v1Day4));
  const p5 = core.generateDaily(5);
  check("day 5 is v2", p5.version === 2);
  check("day 5 differs from the v1 board", fingerprint(p5) !== fingerprint(core.generateSeededChain(4, "medium", core.dailySeed(5), null, null)));
}
// v2 seeded generation is deterministic and pure: a v2 code's
// board regenerates identically, and dealSeededV2 deals boards
// that are exactly generateSeededV2(seed32).
{
  const a = core.generateSeededV2(4, "medium", 987654321);
  const b = core.generateSeededV2(4, "medium", 987654321);
  check("v2 determinism", fingerprint(a) === fingerprint(b) && a.version === 2);
  const draws = [1958538367, 987654321, 424242];
  let di = 0;
  const dealt = core.dealSeededV2(4, "medium", () => draws[di++ % draws.length]);
  check("v2 deal: returns a puzzle with a seed32", !!dealt && dealt.seed32 != null);
  if (dealt) {
    const regen = core.generateSeededV2(4, "medium", dealt.seed32);
    check("v2 deal: dealt board == generateSeededV2(seed32)", fingerprint(regen) === fingerprint(dealt));
  }
}

// ---- Deal loop: dealt boards carry their seed's board ----
// dealSeeded with a scripted draw: the dealt puzzle's seed32 must
// be one of the drawn seeds, and regenerating that seed must give
// the identical board (a dealt board's code never lies).
{
  const draws = [111, 222, 333, 444];
  let di = 0;
  const p = core.dealSeeded(4, "medium", () => draws[di++ % draws.length]);
  check("deal: returns a puzzle with a seed32", !!p && p.seed32 != null);
  if (p) {
    const regen = core.generateSeeded(4, "medium", p.seed32);
    check("deal: dealt board == generateSeeded(seed32)", fingerprint(regen) === fingerprint(p));
    const code = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: p.seed32 });
    const dec = core.decodeBoardCode(code);
    check("deal: code round-trips to the dealt seed", dec.ok && dec.seed32 === p.seed32);
  }
}
// Budgeted attempt purity: an attempt that finishes inside its
// budget produces exactly the unlimited chain's board.
{
  const p1 = core.generateSeededAttempt(4, "medium", 987654321, 20);
  const p2 = core.generateSeeded(4, "medium", 987654321);
  check("attempt purity (side 4 medium)", !!p1 && fingerprint(p1) === fingerprint(p2));
}

console.log(`\nshare-link tests: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
