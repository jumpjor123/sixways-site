/**
 * v2 candidate pipeline with the incremental solver swapped in.
 *
 * Copied from experiments/generator-v3/v2-instrumented.mjs, which
 * itself copied these symbols from play/sixways-core.js:
 * - carveAndProveSeeded
 * - v2Count, v2Proven, linkKeyCmp, v2PostProcess
 * - generateV2Board
 *
 * Why copy: makeSolver is closed over inside the core, and the
 * post-process stages are private. The candidate walk, RNG stream,
 * path-only gate-6 filter, repair loop, and post-process edits are
 * the v2 algorithm. The only substitution is the uniqueness counter:
 * core.makeSolver is replaced by makeIncSolver.
 *
 * Imported unchanged from the core: grid, seeded RNG, seeded
 * Hamiltonian path, gate walks, v2CheapVerdict, v2PathOnlyRun,
 * freeStreamSeed, DIFFS, budgets.
 *
 * A completed run is not required to match generateSeededV2: the
 * finder and the solution cache can change which alternative the
 * repair loop pins, and post-process caps can classify links
 * differently if node counts change.
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { makeIncSolver } from "./solver.mjs";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
export const core = require(join(here, "..", "..", "..", "play", "sixways-core.js"));

const V2_EDIT_CAP = 1200;
const V2_A3_CAP = 8000;
const V2_MAX_PATHS = 48;

function now() {
  return performance.now();
}

function emptyStats() {
  return {
    pathsTried: 0,
    pathFails: 0,
    pathOnlyRejects: 0,
    carveFails: 0,
    carveTimeouts: 0,
    postFailsCheap: 0,
    postFailsGate4: 0,
    acceptedInternal: 0,
    bestEffortHeld: 0,
    carveMs: 0,
    pathMs: 0,
    pathOnlyMs: 0,
    minimizeMs: 0,
    corridorMs: 0,
    spreadMs: 0,
    reminimizeMs: 0,
    a3Ms: 0,
    givenMinMs: 0,
    cheapVerdictMs: 0,
    postMs: 0,
    carveNodes: 0,
    postNodes: 0,
    minimizeNodes: 0,
    corridorNodes: 0,
    spreadNodes: 0,
    a3Nodes: 0,
    givenMinNodes: 0,
    solverCalls: 0,
    cacheHits: 0,
    finderCalls: 0,
    finderHits: 0,
    exhaustiveCaps: 0,
    deaths: [],
  };
}

function attachSolverStats(stats, engine) {
  if (!engine || !engine.stats) return;
  stats.solverCalls = engine.stats.solverCalls;
  stats.cacheHits = engine.stats.cacheHits;
  stats.finderCalls = engine.stats.finderCalls;
  stats.finderHits = engine.stats.finderHits;
  stats.exhaustiveCaps = engine.stats.exhaustiveCaps;
}

function addDeath(stats, reason, extra) {
  stats.deaths.push(Object.assign({ reason }, extra || {}));
}

function carveAndProveSeededTimed(cells, path, side, diffKey, rng, isFallback, budget, stats, engine) {
  const spec = core.DIFFS[diffKey];
  const N = cells.length;
  const cap = Math.max(150000, spec.cap - (side - 4) * 125000);
  budget = budget || core.unlimitedBudget();
  const solution = new Map(), solByNum = new Array(N + 1);
  path.forEach(function (cell, i) { solution.set(cell, i + 1); solByNum[i + 1] = cell; });
  const givens = new Map(), givenByNum = new Map();
  function addGiven(cell) {
    const n = solution.get(cell);
    givens.set(cell, n); givenByNum.set(n, cell);
  }
  addGiven(path[0]); addGiven(path[N - 1]);
  const midCells = core.detShuffled(path.slice(1, N - 1), rng);
  const wantGivens = Math.max(2, Math.round(N * spec.givenFrac));
  for (let i = 0; i < midCells.length && givens.size < wantGivens; i++) addGiven(midCells[i]);

  const pathEdges = [];
  for (let e = 0; e < N - 1; e++) pathEdges.push(core.edgeKey(path[e], path[e + 1]));
  const links = new Set();
  const shuffledEdges = core.detShuffled(pathEdges.slice(), rng);
  const wantLinks = Math.round((N - 1) * spec.linkFrac);
  for (let l = 0; l < shuffledEdges.length && links.size < wantLinks; l++) links.add(shuffledEdges[l]);

  let proven = false;
  let repairs = 0;
  repairLoop: while (true) {
    if (budget.isStopped()) return null;
    engine.setClues(givens, givenByNum, links);
    const res = engine.count(2, cap, budget);
    stats.carveNodes += res.nodes;
    if (res.count === 1 && !res.capped && !res.aborted) {
      if (budget.isStopped()) return null;
      proven = true;
      break;
    }
    if (res.aborted) return null;
    if (res.capped) {
      if (repairs >= 120) break;
      repairs++;
      const extra = core.detShuffled(path.slice(1, N - 1), rng);
      let addedC = 0;
      for (let ei = 0; ei < extra.length && addedC < 3; ei++) {
        if (!givens.has(extra[ei])) { addGiven(extra[ei]); addedC++; }
      }
      let addedLinkC = false;
      for (let pj = 0; pj < pathEdges.length; pj++) {
        if (!links.has(pathEdges[pj])) { links.add(pathEdges[pj]); addedLinkC = true; break; }
      }
      if (addedC === 0 && !addedLinkC) break;
      continue;
    }
    if (res.count === 0) break;
    if (repairs >= 120) break;
    repairs++;
    let alt = null;
    [res.first, res.second].forEach(function (cand) {
      if (!cand || alt) return;
      for (let ci = 0; ci < N; ci++) if (cand[ci] !== solution.get(cells[ci].id)) { alt = cand; break; }
    });
    let fixed = false;
    if (alt) {
      const order = core.detShuffled(cells.map(function (c) { return c.id; }), rng);
      for (let oi = 0; oi < order.length; oi++) {
        const cell2 = order[oi];
        if (!givens.has(cell2) && alt[cell2] !== solution.get(cell2)) { addGiven(cell2); fixed = true; break; }
      }
    }
    if (!fixed) {
      let addedL = false;
      for (let pe = 0; pe < pathEdges.length; pe++) if (!links.has(pathEdges[pe])) { links.add(pathEdges[pe]); addedL = true; break; }
      if (!addedL) break repairLoop;
    }
  }
  if (!proven) return null;
  return { cells: cells, N: N, solution: solution, solByNum: solByNum, givens: givens, givenByNum: givenByNum, links: links, side: side, diff: diffKey, fallback: !!isFallback };
}

function linkKeyCmp(a, b) {
  const pa = a.split("-"), pb = b.split("-");
  return (pa[0] - pb[0]) || (pa[1] - pb[1]);
}

function v2PostProcessTimed(p, stats, engine) {
  const cap = V2_EDIT_CAP;
  let givens = new Map(p.givens), givenByNum = new Map(p.givenByNum), links = new Set(p.links);
  const limit = core.gate6Limit(p.N, p.diff);
  const pp = { counts: 0, removedGivens: 0, removedLinks: 0, corridorRounds: 0, spreadRounds: 0, addedGivens: 0 };
  let stage = "minimize";
  function note(r) {
    stats.postNodes += r.nodes;
    if (stage === "minimize" || stage === "reminimize") stats.minimizeNodes += r.nodes;
    else if (stage === "corridor") stats.corridorNodes += r.nodes;
    else if (stage === "spread") stats.spreadNodes += r.nodes;
    else if (stage === "a3") stats.a3Nodes += r.nodes;
    else if (stage === "givenMin") stats.givenMinNodes += r.nodes;
    return r;
  }
  function C(g, gb, l, cp) {
    pp.counts++;
    engine.setClues(g, gb, l);
    return note(engine.count(2, cp || cap, null));
  }
  function P(g, gb, l) {
    const r = C(g, gb, l, cap);
    return (r.count === 1 && !r.capped && !r.aborted) ? r : null;
  }

  const dirtyLinks = new Set();
  function testLinkRemoval(lset, key) {
    const l2 = new Set(lset); l2.delete(key);
    const r = C(givens, givenByNum, l2);
    if (r.count === 1 && !r.capped && !r.aborted) return { ok: true, set: l2 };
    if (r.capped) dirtyLinks.add(key); else dirtyLinks.delete(key);
    return { ok: false };
  }
  function minimizeLinks() {
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      const keys = Array.from(links).sort(linkKeyCmp);
      for (let i = 0; i < keys.length; i++) {
        const t = testLinkRemoval(links, keys[i]);
        if (t.ok) { links = t.set; dirtyLinks.delete(keys[i]); changed = true; pp.removedLinks++; }
      }
      if (!changed) break;
    }
  }

  let t = now();
  stage = "minimize";
  minimizeLinks();
  stats.minimizeMs += now() - t;

  t = now();
  stage = "corridor";
  if (limit !== null) {
    const longestBad = function () {
      const runs = core.gate6Runs(p, givens, givenByNum, links);
      let worst = 0;
      for (let i = 0; i < runs.length; i++) if (runs[i].length >= limit && runs[i].length > worst) worst = runs[i].length;
      return { worst: worst, runs: runs };
    };
    for (let round = 0; round < 16; round++) {
      const lb = longestBad();
      if (!lb.worst) break;
      pp.corridorRounds++;
      let R = null;
      for (let ri = 0; ri < lb.runs.length; ri++) if (lb.runs[ri].length === lb.worst) { R = lb.runs[ri]; break; }
      const mid = (R.from + R.to) / 2;
      const runCells = new Set(), adjCells = new Set();
      for (let v = R.from; v <= R.to; v++) runCells.add(p.solByNum[v]);
      runCells.forEach(function (c) {
        p.cells[c].nbrs.forEach(function (nb) { if (!runCells.has(nb)) adjCells.add(nb); });
      });
      const pinSet = new Set();
      R.pins.forEach(function (v) { if (v !== 1 && v !== p.N) pinSet.add(v); });
      let candVals = Array.from(pinSet).sort(function (a, b) { return (Math.abs(a - mid) - Math.abs(b - mid)) || (a - b); });
      const blockers = [];
      givens.forEach(function (num, cell) {
        if (num === 1 || num === p.N || pinSet.has(num)) return;
        if (adjCells.has(cell)) blockers.push(num);
      });
      blockers.sort(function (a, b) { return (Math.abs(a - mid) - Math.abs(b - mid)) || (a - b); });
      candVals = candVals.concat(blockers);
      let progress = false;
      for (let ci = 0; ci < candVals.length && !progress; ci++) {
        const val = candVals[ci];
        const cell2 = givenByNum.get(val);
        const g2 = new Map(givens), gb2 = new Map(givenByNum);
        g2.delete(cell2); gb2.delete(val);
        const rr = C(g2, gb2, links);
        if (rr.count === 1 && !rr.capped && !rr.aborted) {
          const keepG = givens, keepGb = givenByNum;
          givens = g2; givenByNum = gb2;
          if (longestBad().worst < lb.worst) progress = true;
          else { givens = keepG; givenByNum = keepGb; }
          continue;
        }
        if (rr.capped || rr.aborted || rr.count === 0) continue;
        let cand = null;
        const foundCands = [rr.first, rr.second];
        for (let fi = 0; fi < 2 && !cand; fi++) {
          const fc = foundCands[fi];
          if (!fc) continue;
          let differs = false;
          for (let cj = 0; cj < p.N; cj++) if (fc[cj] !== p.solution.get(p.cells[cj].id)) { differs = true; break; }
          if (differs) cand = fc;
        }
        if (!cand) continue;
        for (let u = 1; u <= p.N && !progress; u++) {
          if (u >= R.from && u <= R.to) continue;
          if (gb2.has(u)) continue;
          const solCell = p.solByNum[u];
          if (cand[solCell] === u) continue;
          const g3 = new Map(g2), gb3 = new Map(gb2);
          g3.set(solCell, u); gb3.set(u, solCell);
          const r3 = C(g3, gb3, links);
          if (r3.count !== 1 || r3.capped || r3.aborted) continue;
          const keepG2 = givens, keepGb2 = givenByNum;
          givens = g3; givenByNum = gb3;
          if (longestBad().worst < lb.worst) { pp.addedGivens++; progress = true; }
          else { givens = keepG2; givenByNum = keepGb2; }
        }
      }
      if (progress) continue;
      const linkKeys = Array.from(links).sort(linkKeyCmp);
      for (let li = 0; li < linkKeys.length && !progress; li++) {
        const parts = linkKeys[li].split("-"), la = +parts[0], lb2 = +parts[1];
        if (!runCells.has(la) && !runCells.has(lb2) && !adjCells.has(la) && !adjCells.has(lb2)) continue;
        const l2 = new Set(links); l2.delete(linkKeys[li]);
        const rl = C(givens, givenByNum, l2);
        if (rl.count !== 1 || rl.capped || rl.aborted) continue;
        const keepL = links;
        links = l2;
        if (longestBad().worst < lb.worst) progress = true;
        else links = keepL;
      }
      if (!progress) break;
    }
  }
  stats.corridorMs += now() - t;

  t = now();
  stage = "spread";
  if (p.diff !== "easy") {
    for (let sround = 0; sround < 6; sround++) {
      const probe = { cells: p.cells, N: p.N, givens: givens, givenByNum: givenByNum, links: links, solByNum: p.solByNum, side: p.side, diff: p.diff };
      if (core.gateSpreadOk(core.gateBuildModel(probe))) break;
      pp.spreadRounds++;
      const vals = Array.from(givenByNum.keys()).sort(function (a, b) { return a - b; });
      const thirds = [0, 0, 0];
      vals.forEach(function (v) { thirds[Math.min(2, Math.floor((v - 1) * 3 / p.N))]++; });
      let deficient = -1;
      for (let ti = 0; ti < 3; ti++) if (thirds[ti] < 2) { deficient = ti; break; }
      const adds = [];
      if (deficient >= 0) {
        for (let av = 1; av <= p.N; av++) {
          if (Math.min(2, Math.floor((av - 1) * 3 / p.N)) === deficient && !givenByNum.has(av)) adds.push(av);
        }
      }
      const rems = [];
      for (let rvi = 0; rvi < vals.length; rvi++) {
        const rv0 = vals[rvi];
        if (rv0 === 1 || rv0 === p.N) continue;
        const tt = Math.min(2, Math.floor((rv0 - 1) * 3 / p.N));
        if (thirds[tt] > 2 || rv0 <= 6 || rv0 >= p.N - 5) rems.push(rv0);
      }
      let sProgress = false;
      swapLoop:
      for (let rj = 0; rj < rems.length; rj++) {
        const addList = adds.length ? adds : [null];
        for (let aj = 0; aj < addList.length; aj++) {
          const rv = rems[rj], av2 = addList[aj];
          const g4 = new Map(givens), gb4 = new Map(givenByNum);
          g4.delete(givenByNum.get(rv)); gb4.delete(rv);
          if (av2 !== null) { g4.set(p.solByNum[av2], av2); gb4.set(av2, p.solByNum[av2]); }
          if (!P(g4, gb4, links)) continue;
          const probe2 = { cells: p.cells, N: p.N, givens: g4, givenByNum: gb4, links: links, solByNum: p.solByNum, side: p.side, diff: p.diff };
          const thirds2 = [0, 0, 0];
          gb4.forEach(function (cell, v) { thirds2[Math.min(2, Math.floor((v - 1) * 3 / p.N))]++; });
          const thirdsOk = thirds2[0] >= 2 && thirds2[1] >= 2 && thirds2[2] >= 2;
          if (core.gateSpreadOk(core.gateBuildModel(probe2)) || thirdsOk) {
            if (av2 !== null) pp.addedGivens++;
            givens = g4; givenByNum = gb4; sProgress = true;
            break swapLoop;
          }
        }
      }
      if (!sProgress) break;
    }
  }
  stats.spreadMs += now() - t;

  t = now();
  stage = "reminimize";
  if (pp.addedGivens > 0) {
    links.forEach(function (key) { dirtyLinks.add(key); });
    minimizeLinks();
  }
  stats.reminimizeMs += now() - t;

  t = now();
  stage = "a3";
  const dirty = Array.from(dirtyLinks).sort(linkKeyCmp);
  for (let di = 0; di < dirty.length; di++) {
    const dkey = dirty[di];
    if (!links.has(dkey)) continue;
    const dl = new Set(links); dl.delete(dkey);
    const dr = C(givens, givenByNum, dl, V2_A3_CAP);
    if (dr.count === 1 && !dr.capped && !dr.aborted) { links = dl; pp.removedLinks++; }
  }
  stats.a3Ms += now() - t;

  t = now();
  stage = "givenMin";
  const okAfter = function (g, gb, l) {
    if (limit !== null) {
      const runs = core.gate6Runs(p, g, gb, l);
      for (let i = 0; i < runs.length; i++) if (runs[i].length >= limit) return false;
    }
    if (p.diff !== "easy") {
      const probe = { cells: p.cells, N: p.N, givens: g, givenByNum: gb, links: l, solByNum: p.solByNum, side: p.side, diff: p.diff };
      if (!core.gateSpreadOk(core.gateBuildModel(probe))) return false;
    }
    return true;
  };
  const dVals = Array.from(givenByNum.keys()).sort(function (a, b) { return a - b; });
  for (let dvi = 0; dvi < dVals.length; dvi++) {
    const dv = dVals[dvi];
    if (dv === 1 || dv === p.N) continue;
    const dCell = givenByNum.get(dv);
    const dg = new Map(givens), dgb = new Map(givenByNum);
    dg.delete(dCell); dgb.delete(dv);
    const dRes = C(dg, dgb, links);
    if (dRes.count === 1 && !dRes.capped && !dRes.aborted && okAfter(dg, dgb, links)) {
      givens = dg; givenByNum = dgb; pp.removedGivens++;
    }
  }
  stats.givenMinMs += now() - t;

  const out = { cells: p.cells, N: p.N, solution: p.solution, solByNum: p.solByNum, givens: givens, givenByNum: givenByNum, links: links, side: p.side, diff: p.diff, fallback: !!p.fallback, seed32: p.seed32, version: 2 };
  let gate4Proven = true;
  dirtyLinks.forEach(function (key) { if (links.has(key)) gate4Proven = false; });
  t = now();
  const verdict = core.v2CheapVerdict(out);
  stats.cheapVerdictMs += now() - t;
  return { puzzle: out, verdict: verdict, stats: pp, gate4Proven: gate4Proven };
}

/**
 * Instrumented generateV2Board. budget is a core budget object.
 * When unlimited, a completed run matches generateV2Board.
 */
export function generateV2BoardInstrumented(side, diffKey, streamSeed, budget) {
  budget = budget || core.unlimitedBudget();
  const stats = emptyStats();
  const rng = core.makeSeededRNG(streamSeed);
  const cells = core.buildGrid(side);
  const engine = makeIncSolver(cells);
  const N = cells.length;
  const limit = core.gate6Limit(N, diffKey);
  let best = null;
  for (let a = 0; a < V2_MAX_PATHS; a++) {
    if (budget.isStopped()) {
      addDeath(stats, "timeout", { pathIndex: a });
      stats.timeout = true;
      attachSolverStats(stats, engine);
      return { puzzle: null, stats, timedOut: true };
    }
    stats.pathsTried++;
    let t = now();
    const path = core.seededHamiltonianPath(cells, rng, budget);
    stats.pathMs += now() - t;
    if (!path) {
      if (budget.isStopped()) {
        addDeath(stats, "timeout", { pathIndex: a, where: "path" });
        stats.timeout = true;
        attachSolverStats(stats, engine);
        return { puzzle: null, stats, timedOut: true };
      }
      stats.pathFails++;
      addDeath(stats, "path-fail", { pathIndex: a });
      continue;
    }
    t = now();
    const pathRun = limit !== null ? core.v2PathOnlyRun(cells, path, diffKey) : 0;
    stats.pathOnlyMs += now() - t;
    if (limit !== null && pathRun >= limit - 1) {
      stats.pathOnlyRejects++;
      addDeath(stats, "path-only-gate6", { pathIndex: a, pathRun, limit });
      continue;
    }
    t = now();
    const raw = carveAndProveSeededTimed(cells, path, side, diffKey, rng, false, budget, stats, engine);
    stats.carveMs += now() - t;
    if (!raw) {
      if (budget.isStopped()) {
        stats.carveTimeouts++;
        addDeath(stats, "timeout", { pathIndex: a, where: "carve" });
        stats.timeout = true;
        attachSolverStats(stats, engine);
        return { puzzle: null, stats, timedOut: true };
      }
      stats.carveFails++;
      addDeath(stats, "carve-unproven", { pathIndex: a });
      continue;
    }
    t = now();
    const res = v2PostProcessTimed(raw, stats, engine);
    stats.postMs += now() - t;
    if (budget.isStopped()) {
      addDeath(stats, "timeout", { pathIndex: a, where: "post" });
      stats.timeout = true;
      attachSolverStats(stats, engine);
      return { puzzle: null, stats, timedOut: true };
    }
    if (res.verdict.pass && res.gate4Proven) {
      stats.acceptedInternal++;
      stats.internalVerdict = res.verdict;
      stats.gate4Proven = true;
      stats.postProcess = res.stats;
      attachSolverStats(stats, engine);
      return { puzzle: res.puzzle, stats, timedOut: false };
    }
    if (!res.verdict.pass) stats.postFailsCheap++;
    if (!res.gate4Proven) stats.postFailsGate4++;
    addDeath(stats, !res.verdict.pass ? "cheap-gates" : "gate4-unproven", {
      pathIndex: a,
      gate2: res.verdict.gate2,
      gate3: res.verdict.gate3,
      gate6: res.verdict.gate6,
      gate4Proven: res.gate4Proven,
      longestRun: res.verdict.longestRun,
    });
    const failed = (res.verdict.gate2 ? 0 : 1) + (res.verdict.gate3 ? 0 : 1) + (res.verdict.gate6 ? 0 : 1) + (res.gate4Proven ? 0 : 1);
    if (!best || failed < best.failed || (failed === best.failed && res.verdict.longestRun < best.run)) {
      best = { puzzle: res.puzzle, failed: failed, run: res.verdict.longestRun };
    }
  }
  if (best) {
    stats.bestEffortHeld = 1;
    attachSolverStats(stats, engine);
    return { puzzle: best.puzzle, stats, timedOut: false, bestEffort: true };
  }
  attachSolverStats(stats, engine);
  return { puzzle: null, stats, timedOut: false };
}

export function generateSeededV2Instrumented(side, diffKey, seed32, budgetSeconds) {
  const stream = core.freeStreamSeed(seed32);
  const budget = budgetSeconds == null ? null : core.makeBudget(budgetSeconds);
  const res = generateV2BoardInstrumented(side, diffKey, stream, budget);
  if (res.puzzle) {
    res.puzzle.seed32 = seed32 >>> 0;
    return res;
  }
  if (budgetSeconds != null) return res;
  // Unlimited path: match generateSeededV2's v1-chain fallback.
  const fb = core.generateSeededChain(side, diffKey, stream, null, seed32 >>> 0);
  if (fb) fb.version = 2;
  res.puzzle = fb;
  res.usedV1Fallback = !!fb;
  return res;
}

export function fingerprint(p) {
  if (!p) return null;
  const g = [...p.givens.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(",");
  const l = [...p.links].sort().join(",");
  const s = [];
  for (let n = 1; n <= p.N; n++) s.push(String(p.solByNum[n]));
  return `${g}|${l}|${s.join(",")}`;
}
