#!/usr/bin/env node
/**
 * Shared generator-v3 benchmark harness.
 *
 * Loads a generator module that implements INTERFACE.md, walks a
 * frozen seed list per cell, and independently verifies every
 * returned board with the shipped core. Generator claims are
 * recorded for profiling and ignored for acceptance.
 *
 *   node experiments/generator-v3/harness.mjs --quick
 *   node experiments/generator-v3/harness.mjs
 *   node experiments/generator-v3/harness.mjs --mode stage2
 *   node experiments/generator-v3/harness.mjs --generator ./my-gen.mjs --mode stage2
 */

import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";
import { CELL_KEYS, MODES, median, rangeOf, parseCell } from "./cells.mjs";
import { verifyBoard, fingerprint, strictLoadBearing } from "./verify.mjs";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const core = require(join(here, "..", "..", "play", "sixways-core.js"));

function parseArgs(argv) {
  const out = {
    mode: "default",
    generator: join(here, "v2-baseline.mjs"),
    jsonOut: null,
    cells: null,
    seeds: null,
    strictGate4: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--quick") out.mode = "quick";
    else if (a === "--mode") out.mode = argv[++i];
    else if (a === "--generator") out.generator = resolve(argv[++i]);
    else if (a === "--json-out") out.jsonOut = resolve(argv[++i]);
    else if (a === "--cells") out.cells = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--seeds") out.seeds = argv[++i].split(",").map((s) => Number(s) >>> 0);
    else if (a === "--strict-gate4") out.strictGate4 = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else throw new Error("unknown arg: " + a);
  }
  return out;
}

function emptyRejects() {
  return { gate1: 0, gate2: 0, gate3: 0, gate4: 0, gate6: 0, timeout: 0, exhausted: 0, malformed: 0, error: 0 };
}

function fmtMs(ms) {
  if (ms == null) return "—";
  if (ms < 1000) return ms.toFixed(0) + "ms";
  return (ms / 1000).toFixed(2) + "s";
}

function fmtRange(r) {
  if (!r) return "—";
  return fmtMs(r.min) + "–" + fmtMs(r.max);
}

async function loadGenerator(path) {
  const mod = await import(pathToFileURL(path).href);
  for (const key of ["id", "label", "outputKind", "generate"]) {
    if (mod[key] == null) throw new Error("generator missing export: " + key);
  }
  if (typeof mod.generate !== "function") throw new Error("generate is not a function");
  return mod;
}

function candidateNodes(stats, verify) {
  const gen = stats && (stats.carveNodes != null || stats.postNodes != null)
    ? (stats.carveNodes || 0) + (stats.postNodes || 0)
    : null;
  const verifyNodes = verify && verify.uniqueness ? verify.uniqueness.nodes : null;
  return { generation: gen, verifyUniqueness: verifyNodes };
}

async function runCell(gen, cellKey, modeSpec, seeds, opts) {
  const cell = parseCell(cellKey);
  const box = modeSpec.cells[cellKey];
  if (!box) throw new Error("mode " + modeSpec.name + " has no box for " + cellKey);
  const rejects = emptyRejects();
  const attempts = [];
  const accepted = [];
  const timeToAccept = [];
  const acceptedGenMs = [];
  const candGenNodes = [];
  const accGenNodes = [];
  const accVerifyNodes = [];
  const stageRollup = {
    pathOnlyRejects: 0, carveFails: 0, postFailsCheap: 0, postFailsGate4: 0,
    pathMs: 0, pathOnlyMs: 0, carveMs: 0, minimizeMs: 0, corridorMs: 0,
    spreadMs: 0, remminimizeMs: 0, a3Ms: 0, givenMinMs: 0, postMs: 0,
    carveNodes: 0, postNodes: 0, minimizeNodes: 0, corridorNodes: 0,
  };
  const cellStart = performance.now();
  let lastAcceptAt = cellStart;
  const seedList = seeds.slice(0, box.maxSeeds);

  for (let i = 0; i < seedList.length; i++) {
    const elapsed = performance.now() - cellStart;
    if (elapsed >= box.cellBudgetMs) break;
    const remaining = box.cellBudgetMs - elapsed;
    const seedBudget = Math.min(box.seedBudgetMs, remaining);
    if (seedBudget < 50) break;
    const seed32 = seedList[i] >>> 0;
    const t0 = performance.now();
    const result = await Promise.resolve(gen.generate({
      side: cell.side,
      cells: cell.cells,
      diff: cell.diff,
      cell: cell.key,
      seed32,
      budgetMs: seedBudget,
      core,
    }));
    const genMs = performance.now() - t0;
    const stats = result && result.stats ? result.stats : null;
    if (stats) {
      for (const k of Object.keys(stageRollup)) {
        if (typeof stats[k] === "number") stageRollup[k] += stats[k];
      }
    }

    const attempt = {
      seed32,
      genMs,
      reason: result ? result.reason : "error",
      fingerprint: null,
      verify: null,
      nodes: null,
      stats: stats ? summarizeStats(stats) : null,
    };

    if (!result || result.reason === "timeout" || (result.reason !== "board" && !result.puzzle)) {
      const bucket = !result ? "error"
        : result.reason === "timeout" ? "timeout"
        : result.reason === "exhausted" ? "exhausted"
        : result.reason === "error" ? "error"
        : "exhausted";
      rejects[bucket]++;
      attempt.bucket = bucket;
      attempts.push(attempt);
      continue;
    }

    const verdict = verifyBoard(result.puzzle, core, cell);
    attempt.verify = {
      pass: verdict.pass,
      bucket: verdict.bucket,
      uniqueness: verdict.uniqueness,
      gates: verdict.gates,
      ms: verdict.ms,
    };
    attempt.fingerprint = fingerprint(result.puzzle);
    attempt.nodes = candidateNodes(stats, verdict);
    if (attempt.nodes.generation != null) candGenNodes.push(attempt.nodes.generation);
    else if (verdict.uniqueness) candGenNodes.push(verdict.uniqueness.nodes);

    if (!verdict.pass) {
      const bucket = verdict.bucket || "malformed";
      rejects[bucket] = (rejects[bucket] || 0) + 1;
      attempt.bucket = bucket;
      attempts.push(attempt);
      continue;
    }

    if (opts.strictGate4) {
      const strict = strictLoadBearing(result.puzzle, core);
      attempt.verify.strictGate4 = { pass: strict.pass, decorative: strict.decorative, capped: strict.capped };
    }

    const now = performance.now();
    const since = now - lastAcceptAt;
    lastAcceptAt = now;
    timeToAccept.push(since);
    acceptedGenMs.push(genMs);
    if (attempt.nodes.generation != null) accGenNodes.push(attempt.nodes.generation);
    if (verdict.uniqueness) accVerifyNodes.push(verdict.uniqueness.nodes);
    attempt.bucket = "accepted";
    attempt.timeToAcceptMs = since;
    accepted.push({
      seed32,
      genMs,
      verifyMs: verdict.ms,
      fingerprint: attempt.fingerprint,
      givens: result.puzzle.givens.size,
      links: result.puzzle.links.size,
      uniquenessNodes: verdict.uniqueness.nodes,
      gates: verdict.gates,
    });
    attempts.push(attempt);
  }

  const cellMs = performance.now() - cellStart;
  return {
    cell: cellKey,
    side: cell.side,
    diff: cell.diff,
    attempts: attempts.length,
    accepted: accepted.length,
    cellMs,
    timeToAcceptedMs: { median: median(timeToAccept), range: rangeOf(timeToAccept), samples: timeToAccept },
    acceptedGenMs: { median: median(acceptedGenMs), range: rangeOf(acceptedGenMs), samples: acceptedGenMs },
    rejects,
    solverNodes: {
      perCandidate: { median: median(candGenNodes), range: rangeOf(candGenNodes), n: candGenNodes.length },
      perAcceptedGeneration: { median: median(accGenNodes), range: rangeOf(accGenNodes), n: accGenNodes.length },
      perAcceptedVerify: { median: median(accVerifyNodes), range: rangeOf(accVerifyNodes), n: accVerifyNodes.length },
    },
    stageRollup,
    acceptedBoards: accepted,
    attemptLog: attempts,
    independentVerification: accepted.every((b) => b.gates && b.gates.pass),
  };
}

function summarizeStats(stats) {
  const keys = [
    "pathsTried", "pathFails", "pathOnlyRejects", "carveFails", "carveTimeouts",
    "postFailsCheap", "postFailsGate4", "acceptedInternal", "bestEffortHeld",
    "carveMs", "pathMs", "pathOnlyMs", "minimizeMs", "corridorMs", "spreadMs",
    "reminimizeMs", "a3Ms", "givenMinMs", "postMs", "carveNodes", "postNodes",
    "minimizeNodes", "corridorNodes", "spreadNodes", "a3Nodes", "givenMinNodes",
    "solverCalls", "bestEffort", "ms",
  ];
  const out = {};
  for (const k of keys) if (stats[k] != null) out[k] = stats[k];
  if (Array.isArray(stats.deaths)) {
    const counts = {};
    for (const d of stats.deaths) counts[d.reason] = (counts[d.reason] || 0) + 1;
    out.deathCounts = counts;
  }
  return out;
}

function printReport(report) {
  console.log("");
  console.log("generator-v3 harness");
  console.log("  generator : " + report.generator.id + " — " + report.generator.label);
  console.log("  output    : " + report.generator.outputKind);
  console.log("  mode      : " + report.mode);
  console.log("  master    : 0x" + report.masterSeed.toString(16));
  console.log("  wall      : " + fmtMs(report.wallMs));
  console.log("");
  console.log(
    pad("cell", 10) +
    pad("att", 5) +
    pad("acc", 5) +
    pad("tAccept med", 13) +
    pad("range", 18) +
    pad("g1", 4) + pad("g2", 4) + pad("g3", 4) + pad("g4", 4) + pad("g6", 4) +
    pad("to", 4) +
    pad("nodes/acc", 12)
  );
  for (const cell of report.cells) {
    const nodes = cell.solverNodes.perAcceptedVerify.median;
    console.log(
      pad(cell.cell, 10) +
      pad(String(cell.attempts), 5) +
      pad(String(cell.accepted), 5) +
      pad(fmtMs(cell.timeToAcceptedMs.median), 13) +
      pad(fmtRange(cell.timeToAcceptedMs.range), 18) +
      pad(String(cell.rejects.gate1), 4) +
      pad(String(cell.rejects.gate2), 4) +
      pad(String(cell.rejects.gate3), 4) +
      pad(String(cell.rejects.gate4), 4) +
      pad(String(cell.rejects.gate6), 4) +
      pad(String(cell.rejects.timeout), 4) +
      pad(nodes == null ? "—" : String(Math.round(nodes)), 12)
    );
  }
  console.log("");
  for (const cell of report.cells) {
    const s = cell.stageRollup;
    const n = (x) => (typeof x === "number" ? x : 0);
    const stageSum = n(s.carveMs) + n(s.minimizeMs) + n(s.corridorMs) + n(s.spreadMs) + n(s.reminimizeMs) + n(s.a3Ms) + n(s.givenMinMs) + n(s.pathMs) + n(s.pathOnlyMs);
    if (stageSum <= 0) continue;
    console.log(cell.cell + " stage ms:" +
      " path=" + n(s.pathMs).toFixed(0) +
      " pathOnly=" + n(s.pathOnlyMs).toFixed(0) +
      " carve=" + n(s.carveMs).toFixed(0) +
      " minLinks=" + n(s.minimizeMs).toFixed(0) +
      " corridor=" + n(s.corridorMs).toFixed(0) +
      " spread=" + n(s.spreadMs).toFixed(0) +
      " reMin=" + n(s.reminimizeMs).toFixed(0) +
      " a3=" + n(s.a3Ms).toFixed(0) +
      " givenMin=" + n(s.givenMinMs).toFixed(0));
    console.log("         deaths: pathOnly=" + s.pathOnlyRejects +
      " carveFail=" + s.carveFails +
      " cheap=" + s.postFailsCheap +
      " gate4unproven=" + s.postFailsGate4);
  }
}

function pad(s, n) {
  s = String(s);
  return s + " ".repeat(Math.max(1, n - s.length));
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log("Usage: node harness.mjs [--quick|--mode default|quick|stage2] [--generator path] [--cells a,b] [--seeds 1,2] [--json-out path] [--strict-gate4]");
    return;
  }
  const modeSpec = MODES[args.mode];
  if (!modeSpec) throw new Error("unknown mode: " + args.mode);
  const gen = await loadGenerator(args.generator);
  const cellKeys = args.cells || Object.keys(modeSpec.cells);
  for (const k of cellKeys) {
    if (!CELL_KEYS.includes(k)) throw new Error("unknown cell " + k);
    if (!modeSpec.cells[k] && !args.cells) throw new Error("cell not in mode: " + k);
  }
  const seeds = args.seeds || modeSpec.seeds;
  const wall0 = performance.now();
  const cells = [];
  for (const key of cellKeys) {
    const spec = modeSpec.cells[key] || { cellBudgetMs: 30_000, seedBudgetMs: 20_000, maxSeeds: seeds.length };
    process.stderr.write("… " + key + "\n");
    const row = await runCell(gen, key, { name: modeSpec.name, cells: { [key]: spec } }, seeds, args);
    cells.push(row);
  }
  const report = {
    generator: { id: gen.id, label: gen.label, outputKind: gen.outputKind, notes: gen.notes || null, path: args.generator },
    mode: modeSpec.name,
    masterSeed: 0x51c0ffee,
    seeds,
    wallMs: performance.now() - wall0,
    cells,
  };
  if (args.jsonOut) {
    mkdirSync(dirname(args.jsonOut), { recursive: true });
    writeFileSync(args.jsonOut, JSON.stringify(report, null, 2));
  }
  printReport(report);
  if (args.jsonOut) console.log("wrote " + args.jsonOut);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
