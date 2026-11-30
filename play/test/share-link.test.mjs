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
  check(`decode ${v.display}`, dec.ok && dec.mode === v.mode && dec.side === v.side && dec.diffKey === v.diffKey &&
    (v.mode === "daily" ? dec.day === v.day : dec.seed32 === v.seed32) && dec.code === v.code);
}
// The spec's four worked examples, pinned literally.
check("worked example 1", core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 987654321 }) === "44xdwt5hx");
check("worked example 2", core.encodeBoardCode({ mode: "free", side: 6, diffKey: "expert", seed32: 4294967294 }) === "5fzzzzzyv");
check("worked example 3", core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 30 }) === "6400040yy");
check("worked example 4", core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: -1 }) === "640003zz1");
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
check("liberal: uppercase grouped", core.decodeBoardCode("44X-DWT-5HX").seed32 === 987654321);
check("liberal: spaces", core.decodeBoardCode(" 44x dwt 5hx ").seed32 === 987654321);
check("liberal: O for 0", core.decodeBoardCode("64OOO4OYY").day === 30);
check("liberal: L for 1 (check char)", core.decodeBoardCode("640003ZZL").day === -1);
check("liberal: I for 1 (check char)", core.decodeBoardCode("640003ZZI").day === -1);
check("liberal: mixed case", core.decodeBoardCode("44xDwT5hX").seed32 === 987654321);

// ---- Rejections ----
check("reject: bad checksum", !core.decodeBoardCode("44xdwt5h9").ok);
check("reject: wrong length short", !core.decodeBoardCode("44xdwt5h").ok);
check("reject: wrong length long", !core.decodeBoardCode("44xdwt5hxx").ok);
check("reject: out-of-alphabet U", !core.decodeBoardCode("44xdwt5hu").ok);
check("reject: empty", !core.decodeBoardCode("").ok);
check("reject: non-string", !core.decodeBoardCode(null).ok);
check("reject: daily field 8192 (non-canonical)", (() => {
  // Hand-build a code with field 8192 and a valid checksum.
  const P = (((1 * 2 + 1) * 4 + 0) * 4 + 1) * 4294967296 + 8192;
  let x = P; const digits = [];
  for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
  let sum = 0; digits.forEach((d, i) => { sum += d * (i + 1); });
  const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") + core.BOARD_CODE_ALPHABET[sum % 31];
  const dec = core.decodeBoardCode(code);
  return !dec.ok && dec.reason === "invalid";
})());
check("future version: valid v2 code reports future-version", (() => {
  const P = (((2 * 2 + 0) * 4 + 0) * 4 + 1) * 4294967296 + 42;
  let x = P; const digits = [];
  for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
  let sum = 0; digits.forEach((d, i) => { sum += d * (i + 1); });
  const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") + core.BOARD_CODE_ALPHABET[sum % 31];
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
  let sum = 0; digits.forEach((d, i) => { sum += d * (i + 1); });
  const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") + core.BOARD_CODE_ALPHABET[sum % 31];
  const dec = core.decodeBoardCode(code);
  return dec.ok && dec.mode === "daily" && dec.day === 30 && dec.side === 4
    && dec.diffKey === "medium" && dec.code === "6400040yy";
})());

// ---- Exhaustive single-error mutations (SPEC §7.1: 279 per code) ----
// The §2.3 proof covers every substitution with |delta| <= 30 and
// every transposition of digits differing by < 31. The one class
// outside the proof is a 0<->Z swap in a PAYLOAD digit (delta = 31,
// and 31*w === 0 mod 31): the checksum cannot see it. This test
// pins the exact truth: every mutation is rejected EXCEPT that
// documented class, which is enumerated and counted — see the
// build report's spec-conflict note (§2.3 vs §7.1).
function mutationSweep(code, label) {
  const ALPHA = core.BOARD_CODE_ALPHABET;
  const upper = code.toUpperCase();
  let total = 0, rejected = 0, acceptedBlind = [];
  for (let pos = 0; pos < 9; pos++) {
    for (let a = 0; a < 32; a++) {
      const ch = ALPHA[a];
      if (ch === upper[pos]) continue;
      total++;
      const mutated = upper.slice(0, pos) + ch + upper.slice(pos + 1);
      const dec = core.decodeBoardCode(mutated);
      if (!dec.ok) { rejected++; continue; }
      // Accepted: must be exactly the 0<->Z payload class.
      const pair = [upper[pos], ch].sort().join("");
      if (pos < 8 && pair === "0Z") acceptedBlind.push(mutated);
      else check(`mutation ${label} pos${pos} ${upper[pos]}->${ch} unexpectedly accepted`, false, mutated);
    }
  }
  check(`mutation sweep ${label}: 279 mutations`, total === 279, `got ${total}`);
  console.log(`  mutation sweep ${label}: ${rejected} rejected, ${acceptedBlind.length} accepted (0<->Z payload class only)`);
  return acceptedBlind;
}
const blind1 = mutationSweep("44xdwt5hx", "ex1-free");   // no 0/Z payload digits
check("mutation sweep ex1: zero blind spots (no 0/Z payload digits)", blind1.length === 0);
const blind3 = mutationSweep("6400040yy", "ex3-daily"); // 0s in payload; field guard rejects most
console.log(`  ex3 blind spots accepted: ${blind3.join(", ") || "none"} (each still decodes to a DIFFERENT day — the §2.3 wart)`);
const blind2 = mutationSweep("5fzzzzzyv", "ex2-free");  // Z-heavy payload
console.log(`  ex2 blind spots accepted: ${blind2.length} (Z->0 payload swaps)`);

// ---- Board vectors: code -> board fingerprint + sha256 ----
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
// Daily goldens unchanged by the generateDaily refactor (days -1/0/1/365
// are the pre-existing Swift-pinned days; the vectors above carry them).
for (const day of [-1, 0, 1, 365]) {
  const v = vectors.boards.find((b) => b.mode === "daily" && b.day === day);
  check(`daily golden day ${day} present`, !!v);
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
