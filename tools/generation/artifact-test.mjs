#!/usr/bin/env node
/**
 * Batch pattern-artifact test for new board generation.
 *
 *   node tools/generation/artifact-test.mjs <batch.json> [--min-boards N] [--json]
 *
 * Run this over every generated batch before the batch
 * fills a pool or a Daily band. Difficulty metrics can't replace
 * it: they measure the board, not what a player has learned about
 * the generator that made it. The shipped pool's solutions take a
 * minimum-degree neighbour at essentially every choice point,
 * because the path search sorts that way and rarely backtracks,
 * and a batch that reads like that fails here however good its
 * difficulty numbers look.
 *
 * Input is JSON (an array, or an object with boards/records/days)
 * or NDJSON, in the pool-record shape: side, solution (cell per
 * number, starting at 1), givens ([number, cell] pairs), links
 * ("a-b" keys). Core-puzzle exports with solByNum also work.
 *
 * Bands come from a long backbite-MCMC baseline (600 paths per
 * size at 64 proposals per cell, well past mixing; the production
 * randomiser targets uniform Hamiltonian paths, Metropolis-
 * Hastings correction included). A batch mean may sit away from
 * the baseline by a selection allowance plus three standard
 * errors. The allowance exists because generation isn't a uniform
 * path sampler even when it's honest — corridor filters and
 * difficulty selection keep some paths and drop others — so the
 * bands are wide enough for that and still nowhere near wide
 * enough for a fingerprinted batch. Diamonds get the same
 * treatment against uniform link numbers, with a wider allowance
 * because load-bearing links aren't uniform either.
 *
 * Small batches prove little, and the output says so: the standard
 * error term does most of the widening, and fewer than --min-boards
 * boards in a cell (default 8) is a failure rather than a pass.
 * Exit code 0 means every cell passed, 1 means something didn't.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const core = createRequire(import.meta.url)(
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "play", "sixways-core.js"));

// Baseline mean/sd per board, plus the selection allowance each
// metric gets before sampling noise is added on top.
export const BASELINES = {
  4: { warnsdorff: [0.7394, 0.0892], straight: [0.2300, 0.0694], borderStart: [0.5383, 0.4985], borderEarly: [0.5142, 0.2916] },
  5: { warnsdorff: [0.7121, 0.0647], straight: [0.2201, 0.0584], borderStart: [0.4450, 0.4970], borderEarly: [0.3922, 0.2579] },
  6: { warnsdorff: [0.7084, 0.0531], straight: [0.2221, 0.0485], borderStart: [0.3733, 0.4837], borderEarly: [0.3480, 0.2114] },
};
export const ALLOWANCES = { warnsdorff: 0.04, straight: 0.03, borderStart: 0.08, borderEarly: 0.06 };
const LABELS = {
  warnsdorff: "Warnsdorff rate (min-degree next cell at choice points)",
  straight: "straight share (steps continuing in the same direction)",
  borderStart: "border-start share (number 1 on a border cell)",
  borderEarly: "early border share (first sixth of the numbers)",
};

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const pct = (x) => (100 * x).toFixed(1) + "%";

export function boardMetrics(cells, path) {
  const N = path.length;
  const visited = new Set([path[0]]);
  let warn = 0, choice = 0;
  for (let i = 0; i < N - 1; i++) {
    const cands = cells[path[i]].nbrs.filter((n) => !visited.has(n));
    if (cands.length > 1) {
      choice++;
      const degs = cands.map((c) => cells[c].nbrs.filter((n) => !visited.has(n) && n !== path[i]).length);
      if (degs[cands.indexOf(path[i + 1])] === Math.min(...degs)) warn++;
    }
    visited.add(path[i + 1]);
  }
  const dir = (a, b) => (cells[b].q - cells[a].q) + "," + (cells[b].r - cells[a].r);
  let straight = 0;
  for (let i = 1; i < N - 1; i++) if (dir(path[i - 1], path[i]) === dir(path[i], path[i + 1])) straight++;
  const border = (c) => cells[c].nbrs.length <= 4;
  const k = Math.max(1, Math.round(N / 6));
  return {
    warnsdorff: choice ? warn / choice : 0,
    choicePoints: choice,
    straight: straight / (N - 2),
    borderStart: border(path[0]) ? 1 : 0,
    borderEarly: path.slice(0, k).filter(border).length / k,
    borderLate: path.slice(-k).filter(border).length / k,
  };
}

function normalise(rec, i) {
  const side = rec.side ?? (rec.cell ? Number(String(rec.cell)[0]) : null);
  let path = rec.solution || rec.path || null;
  if (!path && rec.solByNum) path = rec.solByNum.slice(1);
  if (!side || !Array.isArray(path)) throw new Error(`record ${i}: needs side and solution`);
  const links = (rec.links || []).map((l) => Array.isArray(l) ? l : String(l).split("-").map(Number));
  const givens = (rec.givens || []).map((g) => Array.isArray(g) ? g : [g.number ?? g.num, g.cell]);
  return { side, diff: rec.diff || rec.diffKey || null, path, links, givens, id: rec.id ?? rec.cell ?? i };
}

function validate(cells, b) {
  const N = cells.length;
  if (b.path.length !== N || new Set(b.path).size !== N) return "solution isn't a permutation of the grid";
  for (let i = 1; i < N; i++) {
    if (!cells[b.path[i - 1]].nbrs.includes(b.path[i])) return `solution jumps between numbers ${i} and ${i + 1}`;
  }
  const pos = new Map(b.path.map((c, i) => [c, i + 1]));
  for (const [a, c] of b.links) {
    if (Math.abs(pos.get(a) - pos.get(c)) !== 1) return `link ${a}-${c} doesn't join consecutive numbers`;
  }
  for (const [n, c] of b.givens) if (pos.get(c) !== n) return `given ${n} disagrees with the solution`;
  return null;
}

// Positions in (0,1): a diamond joining numbers n and n+1 sits at
// (n-0.5)/(N-1), so uniform link numbers mean uniform positions.
function distributionChecks(kind, positions, allowance) {
  const L = positions.length;
  if (L < 10) return [{ name: `${kind} number distribution`, skipped: `only ${L} in the batch`, pass: true }];
  const sorted = [...positions].sort((a, b) => a - b);
  const low = positions.filter((x) => x < 0.1).length / L;
  const ks = Math.max(...sorted.map((x, i) => Math.max(Math.abs((i + 1) / L - x), Math.abs(x - i / L))));
  const deciles = Array.from({ length: 10 }, (_, d) => positions.filter((x) => x >= d / 10 && x < (d + 1) / 10).length);
  const check = (name, value, expected, band) => ({
    name, value, expected, band: [expected - band, expected + band],
    pass: Math.abs(value - expected) <= band,
  });
  return [
    { ...check(`${kind} mean position (0 = number 1, 1 = the end)`, mean(positions), 0.5,
        allowance.mean + 3 * 0.289 / Math.sqrt(L)), n: L, deciles },
    check(`${kind} share in the lowest tenth`, low, 0.1, allowance.low + 3 * Math.sqrt(0.09 / L)),
    { name: `${kind} KS distance from uniform`, value: ks, expected: 0,
      band: [0, allowance.ks + 1.6 / Math.sqrt(L)], pass: ks <= allowance.ks + 1.6 / Math.sqrt(L) },
  ];
}

export function analyzeBatch(records, { minBoards = 8 } = {}) {
  const boards = records.map(normalise);
  // Group by cell, not size alone. The shipped pool's low-number
  // diamonds lived in one origin difficulty and washed out in the
  // size total, so a size-level verdict can pass a skewed cell.
  const groups = new Map();
  for (const b of boards) {
    const key = b.side + "-" + (b.diff || "any");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  const sizes = [];
  for (const [key, bs] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const side = bs[0].side;
    const cells = core.buildGrid(side);
    const N = cells.length;
    const problems = bs.map((b) => validate(cells, b)).filter(Boolean);
    const ms = bs.filter((b) => !validate(cells, b)).map((b) => boardMetrics(cells, b.path));
    const checks = [];
    if (problems.length) checks.push({ name: "board shape", pass: false, problems });
    if (bs.length < minBoards) {
      checks.push({ name: "batch size", pass: false,
        problems: [`${bs.length} boards in this cell; ${minBoards} is the floor for a verdict`] });
    }
    for (const key of Object.keys(ALLOWANCES)) {
      if (!ms.length) continue;
      const [mu, sd] = BASELINES[side][key];
      const band = ALLOWANCES[key] + 3 * sd / Math.sqrt(ms.length);
      const value = mean(ms.map((m) => m[key]));
      checks.push({ name: LABELS[key], value, expected: mu, band: [mu - band, mu + band],
        pass: Math.abs(value - mu) <= band });
    }
    const linkPos = [], givenPos = [];
    for (const b of bs) {
      const pos = new Map(b.path.map((c, i) => [c, i + 1]));
      for (const [a, c] of b.links) linkPos.push((Math.min(pos.get(a), pos.get(c)) - 0.5) / (N - 1));
      // Interior givens only: 1 and N are always printed, and
      // including them would fake a bimodal distribution.
      for (const [n] of b.givens) if (n > 1 && n < N) givenPos.push((n - 1.5) / (N - 2));
    }
    checks.push(...distributionChecks("diamond", linkPos, { mean: 0.08, low: 0.07, ks: 0.12 }));
    // Givens aren't gated as tightly as diamonds — spread rules
    // shape them on purpose — but a scan-order repair still shows
    // up here, so they don't get a free pass either.
    checks.push(...distributionChecks("given", givenPos, { mean: 0.10, low: 0.10, ks: 0.18 }));
    sizes.push({ side, diff: bs[0].diff, cell: key, cells: N, boards: bs.length, diamonds: linkPos.length,
      borderLate: ms.length ? mean(ms.map((m) => m.borderLate)) : null,
      checks, pass: checks.every((c) => c.pass) });
  }
  return { pass: sizes.length > 0 && sizes.every((s) => s.pass), sizes };
}

function loadBatch(path) {
  const text = readFileSync(path, "utf8").trim();
  try {
    const d = JSON.parse(text);
    if (Array.isArray(d)) return d;
    for (const k of ["boards", "records", "days", "batch"]) if (Array.isArray(d[k])) return d[k];
    throw new Error("JSON object has no boards/records/days/batch array");
  } catch (e) {
    if (!text.includes("\n")) throw e;
    return text.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--min-boards");
  if (!file) { console.error("usage: node tools/generation/artifact-test.mjs <batch.json> [--min-boards N] [--json]"); process.exit(2); }
  const minBoards = args.includes("--min-boards") ? Number(args[args.indexOf("--min-boards") + 1]) : 8;
  const result = analyzeBatch(loadBatch(file), { minBoards });
  if (args.includes("--json")) { console.log(JSON.stringify(result, null, 1)); }
  else {
    for (const s of result.sizes) {
      console.log(`\n${s.cells} cells${s.diff ? " " + s.diff : ""} — ${s.boards} boards, ${s.diamonds} diamonds: ${s.pass ? "PASS" : "FAIL"}`);
      for (const c of s.checks) {
        if (c.problems) { console.log(`  FAIL ${c.name}: ${c.problems.join("; ")}`); continue; }
        if (c.skipped) { console.log(`  skip ${c.name} (${c.skipped})`); continue; }
        const fmt = c.name.includes("KS") || c.name.includes("mean position") ? (x) => x.toFixed(3) : pct;
        console.log(`  ${c.pass ? "pass" : "FAIL"} ${c.name}: ${fmt(c.value)} ` +
          `(baseline ${fmt(c.expected)}, band ${fmt(Math.max(0, c.band[0]))}–${fmt(Math.min(1, c.band[1]))})` +
          (c.deciles ? ` deciles ${c.deciles.join("/")}` : ""));
      }
      if (s.borderLate != null) console.log(`  note late border share ${pct(s.borderLate)} (not gated; a low reading beside a high early share is the old dive-for-the-edge shape)`);
    }
    console.log(`\n${result.pass ? "Batch passes the artifact test." : "Batch FAILS the artifact test — don't fill a pool with it, whatever its difficulty metrics say."}`);
  }
  process.exit(result.pass ? 0 : 1);
}
