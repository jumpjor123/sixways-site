// Dead-end warning + first-game goal line regressions for play/index.html.
// Run: node play/test/deadend-goalline.test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, "..", "index.html"), "utf8");

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; }
  else { failed++; console.log("FAIL: " + name + (extra ? " — " + extra : "")); }
}

function countNeedle(haystack, needle) {
  let n = 0, from = 0;
  while (true) {
    const i = haystack.indexOf(needle, from);
    if (i < 0) return n;
    n++;
    from = i + needle.length;
  }
}

function sliceSource(startNeedle, endNeedle) {
  const start = src.indexOf(startNeedle);
  if (start < 0) throw new Error("start missing: " + startNeedle);
  const end = src.indexOf(endNeedle, start);
  if (end < 0) throw new Error("end missing: " + endNeedle);
  return src.slice(start, end);
}

function extractQuoted(key) {
  const needle = '"' + key + '": "';
  const hits = [];
  let from = 0;
  while (true) {
    const i = src.indexOf(needle, from);
    if (i < 0) break;
    let j = i + needle.length;
    let out = "";
    while (j < src.length) {
      const ch = src[j];
      if (ch === "\\") { out += src[j + 1]; j += 2; continue; }
      if (ch === '"') break;
      out += ch;
      j++;
    }
    hits.push(out);
    from = j + 1;
  }
  return hits;
}

// --- Static DOM / CSS wiring ---
check("dead-end banner element in coach row slot",
  src.includes('id="deadend-warning"') && src.includes('class="coach deadend"'));
check("dead-end announced once via announceText live region",
  src.includes("announceText(deadText)") && !/id="deadend-warning"[^>]*aria-live/.test(src));
check("goal line under board in board-wrap",
  src.includes('id="goal-line"') && /class="goal-line"/.test(src));
check("grid :has() reserves coach row for dead-end bar",
  (src.match(/#deadend-warning\.show/g) || []).length >= 6);
check("undo-deadend highlight class wired in syncChrome",
  src.includes('classList.toggle("undo-deadend", deadEnd)'));
check("no new hint-cost label/badge/confirm UI",
  !src.includes('id="hint-cost"') && !src.includes("hint-cost-badge"));

const deadWarn = extractQuoted("deadEndWarn");
const goalEn = extractQuoted("goalLine");
check("deadEndWarn EN copy",
  deadWarn[0] === "{n} has nowhere to go — undo a move");
check("deadEndWarn FR copy",
  deadWarn[1] === "Le {n} n'a nulle part où aller — annule un coup");
check("goalLine EN copy",
  goalEn[0] === "Fill 1 to {n} so consecutive numbers share a side. ◆ = must be consecutive");
check("goalLine FR copy",
  goalEn[1] === "Remplis de 1 à {n} pour que les nombres consécutifs se touchent. ◆ = doivent se suivre");

check("legalCellsFor exists for glow-independent dead-end detection",
  src.includes("function legalCellsFor(n)") &&
  src.includes("if (!showGlow) return set;") &&
  src.includes("return candidateCellsFor(n, true);"));
check("deadEndActive gates on showErrors (Show Mistakes)",
  /function deadEndActive\(\)[\s\S]{0,200}!showErrors/.test(src));
check("goal line uses hasCompletedPuzzle without new storage key",
  src.includes("!hasCompletedPuzzle()") && !src.includes("sixways.goal"));

// --- VM: legal cells independent of glow ---
const cellSrc = sliceSource("function cellOfNum(num)", "function firstUnplacedNum()");
const deadSrc = sliceSource("function deadEndActive()", "function syncChrome()");
const glowSrc = sliceSource("function candidateCellsFor(n)", "function refresh()"); // includes legalCellsFor wrapper

const ctx = {
  G: {
    N: 6,
    cells: [
      { id: 0, nbrs: [1] },
      { id: 1, nbrs: [0, 2] },
      { id: 2, nbrs: [1] }
    ],
    linkNbrs: {},
    givens: new Map([[0, 1], [2, 6]]),
    givenByNum: new Map([[1, 0], [6, 2]])
  },
  placed: new Map([[0, 1], [2, 6]]),
  placedByNum: new Map([[1, 0], [6, 2]]),
  selectedNum: 3,
  won: false,
  guideActive: false,
  showGlow: false,
  showErrors: true
};
ctx.valueAt = function (id) {
  if (ctx.placed.has(id)) return ctx.placed.get(id);
  if (ctx.G.givens.has(id)) return ctx.G.givens.get(id);
  return 0;
};
vm.createContext(ctx);
vm.runInContext(cellSrc + "\n" + glowSrc + "\n" + deadSrc, ctx);

check("with glow off, glow set empty but legalCellsFor can be non-empty",
  ctx.candidateCellsFor(3).size === 0 && ctx.legalCellsFor(3).size > 0);
check("deadEndActive false when legal cells exist under mistakes on",
  ctx.deadEndActive() === false);

ctx.placed.set(1, 3);
ctx.placedByNum.set(3, 1);
ctx.selectedNum = 4;
check("deadEndActive true when selected unplaced has zero legal cells",
  ctx.legalCellsFor(4).size === 0 && ctx.deadEndActive() === true);

ctx.showErrors = false;
check("deadEndActive false when Show Mistakes off",
  ctx.deadEndActive() === false);

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exit(1);