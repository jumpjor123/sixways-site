/**
 * Independent board verification. Uses the shipped core only.
 * The harness never trusts a generator's own gate claims.
 *
 * Uniqueness "uncapped" means a node cap high enough that a real
 * unique board finishes (UNCAPPED_NODE_CAP). A recount that still
 * hits the cap is unproven and fails gate 1.
 *
 * Acceptance uses the core's evaluateGates (production definition,
 * including gate 4's capped-search and 25% node-drop exemptions)
 * plus uncapped uniqueness. A stricter load-bearing check is
 * reported separately and does not change acceptance.
 */

export const UNCAPPED_NODE_CAP = 20_000_000;
export const GATE_DEADLINE_MS = 60_000;

export function fingerprint(p) {
  const g = [...p.givens.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(",");
  const l = [...p.links].sort().join(",");
  const s = [];
  for (let n = 1; n <= p.N; n++) s.push(String(p.solByNum[n]));
  return `${g}|${l}|${s.join(",")}`;
}

function edgeKey(a, b) {
  return a < b ? a + "-" + b : b + "-" + a;
}

export function shapeErrors(p, core, expect) {
  const errs = [];
  if (!p || typeof p !== "object") return ["puzzle missing"];
  if (!p.cells || !p.givens || !p.givenByNum || !p.links || !p.solByNum) {
    return ["puzzle missing core fields"];
  }
  const N = p.cells.length;
  if (p.N !== N) errs.push("N mismatch");
  if (expect) {
    if (expect.side != null && p.side !== expect.side) errs.push("side mismatch");
    if (expect.diff != null && p.diff !== expect.diff) errs.push("diff mismatch");
    if (expect.cells != null && N !== expect.cells) errs.push("cell count mismatch");
  }
  const seen = new Uint8Array(N);
  for (let n = 1; n <= N; n++) {
    const c = p.solByNum[n];
    if (!Number.isInteger(c) || c < 0 || c >= N || seen[c]) {
      errs.push("solution is not a permutation");
      break;
    }
    seen[c] = 1;
    if (p.solution && p.solution.get && p.solution.get(c) !== n) {
      errs.push("solution Map disagrees with solByNum");
      break;
    }
  }
  for (let n = 1; n < N; n++) {
    const a = p.solByNum[n], b = p.solByNum[n + 1];
    if (p.cells[a].nbrs.indexOf(b) === -1) {
      errs.push("solution is not a Hamiltonian path");
      break;
    }
  }
  for (const [cell, num] of p.givens.entries()) {
    if (p.solByNum[num] !== cell) errs.push("given contradicts solution");
    if (p.givenByNum.get(num) !== cell) errs.push("givenByNum disagrees");
  }
  for (const ek of p.links) {
    const m = /^(\d+)-(\d+)$/.exec(ek);
    if (!m) { errs.push("bad link key"); continue; }
    const a = +m[1], b = +m[2];
    if (a >= b || ek !== a + "-" + b) errs.push("link key not canonical");
    if (a < 0 || b >= N || p.cells[a].nbrs.indexOf(b) === -1) errs.push("link is not a grid edge");
    const va = p.solution.get(a), vb = p.solution.get(b);
    if (Math.abs(va - vb) !== 1) errs.push("link joins non-consecutive values");
  }
  return errs;
}

export function uniquenessRecount(p, core, cap = UNCAPPED_NODE_CAP) {
  const solver = core.makeSolver(p.cells, p.givens, p.givenByNum, p.links);
  const t0 = performance.now();
  const r = solver.count(2, cap, null);
  return {
    count: r.count,
    capped: r.capped,
    aborted: r.aborted,
    nodes: r.nodes,
    ms: performance.now() - t0,
    unique: r.count === 1 && !r.capped && !r.aborted,
  };
}

/**
 * Strict gate 4: remove each link; the recount must finish with
 * count > 1. Cap hits and the 25% node-drop exemption do NOT pass.
 */
export function strictLoadBearing(p, core, cap = UNCAPPED_NODE_CAP) {
  if (p.links.size === 0) return { pass: true, decorative: [], capped: [], details: [] };
  const decorative = [];
  const capped = [];
  const details = [];
  for (const key of p.links) {
    const reduced = new Set(p.links);
    reduced.delete(key);
    const s = core.makeSolver(p.cells, p.givens, p.givenByNum, reduced);
    const r = s.count(2, cap, null);
    details.push({ key, count: r.count, capped: r.capped, nodes: r.nodes });
    if (r.capped || r.aborted) capped.push(key);
    else if (r.count <= 1) decorative.push(key);
  }
  return { pass: decorative.length === 0 && capped.length === 0, decorative, capped, details };
}

export function verifyBoard(p, core, expect) {
  const t0 = performance.now();
  const shape = shapeErrors(p, core, expect);
  if (shape.length) {
    return {
      pass: false,
      bucket: "malformed",
      shape,
      uniqueness: null,
      gates: null,
      strictGate4: null,
      ms: performance.now() - t0,
    };
  }
  const uniqueness = uniquenessRecount(p, core);
  const gates = core.evaluateGates(p, Date.now() + GATE_DEADLINE_MS);
  let bucket = null;
  if (!uniqueness.unique) bucket = "gate1";
  else if (!gates.gate2) bucket = "gate2";
  else if (!gates.gate3) bucket = "gate3";
  else if (!gates.gate6) bucket = "gate6";
  else if (gates.gate4 !== true) bucket = "gate4";
  const pass = uniqueness.unique && gates.pass === true;
  return {
    pass,
    bucket: pass ? null : bucket,
    shape: [],
    uniqueness,
    gates: {
      pass: gates.pass,
      gate2: gates.gate2,
      gate3: gates.gate3,
      gate4: gates.gate4,
      gate6: gates.gate6,
      forwardPct: gates.forwardPct,
      backwardPct: gates.backwardPct,
      longestRun: gates.longestRun,
      gate6Limit: gates.gate6Limit,
    },
    strictGate4: null,
    ms: performance.now() - t0,
  };
}

/** Build a core-shaped puzzle from a free-play pool record. */
export function puzzleFromPoolRecord(rec, core) {
  return core.boardFromFreePoolRecord(rec);
}

export function clonePuzzle(p) {
  return {
    cells: p.cells,
    N: p.N,
    solution: new Map(p.solution),
    solByNum: p.solByNum.slice(),
    givens: new Map(p.givens),
    givenByNum: new Map(p.givenByNum),
    links: new Set(p.links),
    side: p.side,
    diff: p.diff,
    fallback: !!p.fallback,
    seed32: p.seed32,
    version: p.version,
  };
}

export function addRedundantPathLink(p) {
  const out = clonePuzzle(p);
  for (let n = 1; n < p.N; n++) {
    const ek = edgeKey(p.solByNum[n], p.solByNum[n + 1]);
    if (!out.links.has(ek)) {
      out.links.add(ek);
      out.addedLink = ek;
      return out;
    }
  }
  return null;
}

export function stripToEndpoints(p) {
  const out = clonePuzzle(p);
  out.links = new Set();
  out.givens = new Map();
  out.givenByNum = new Map();
  const first = p.solByNum[1];
  const last = p.solByNum[p.N];
  out.givens.set(first, 1);
  out.givenByNum.set(1, first);
  out.givens.set(last, p.N);
  out.givenByNum.set(p.N, last);
  return out;
}
