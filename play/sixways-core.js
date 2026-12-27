/* Sixways core — pure game logic: hex grid, Hamiltonian-path finder,
   uniqueness solver, difficulty table and the strict puzzle generator.
   No DOM or browser references: this module runs in the web page, in a
   Web Worker, under Node for verification, and is the shared core a
   future Android (Capacitor) build will reuse.
   Extracted verbatim from the original Sixways web build;
   behaviour, constants and generation are unchanged. */
"use strict";
/* ================= Grid ================= */
var DIRS = [[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
function edgeKey(a, b) { return a < b ? a + "-" + b : b + "-" + a; }

function buildGrid(side) {
  // Hexagon of given side length, centre cell removed -> 36 / 60 / 90 cells.
  var cells = [], index = {};
  for (var q = -(side - 1); q <= side - 1; q++) {
    for (var r = -(side - 1); r <= side - 1; r++) {
      var s = -q - r;
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) >= side) continue;
      if (q === 0 && r === 0) continue;
      index[q + "," + r] = cells.length;
      cells.push({ q: q, r: r, id: cells.length, nbrs: [] });
    }
  }
  cells.forEach(function (c) {
    DIRS.forEach(function (d) {
      var k = (c.q + d[0]) + "," + (c.r + d[1]);
      if (index.hasOwnProperty(k)) c.nbrs.push(index[k]);
    });
  });
  return cells;
}

/* ============ Search budget (monotonic deadline) ============ */
// Mirrors the native app's SearchBudget: a deadline on a monotonic
// clock (performance.now, never the wall clock), polled INSIDE the
// path search and the solver. When it fires, searches unwind and
// report "unproven" — a result that lands after the deadline is
// never accepted as a proof.
function makeBudget(seconds) {
  var deadline = performance.now() + seconds * 1000;
  var stopped = false;
  return {
    // Latched: once stopped, always stopped (performance.now is
    // monotonic, so this is belt-and-braces — a budget that could
    // un-fire would let a truncated search be accepted as proven).
    isStopped: function () {
      if (stopped) return true;
      if (performance.now() >= deadline) { stopped = true; return true; }
      return false;
    }
  };
}
function unlimitedBudget() {
  return { isStopped: function () { return false; } };
}

/* ============ Random Hamiltonian path (the hidden solution) ============ */
function hamiltonianPath(cells, budget) {
  budget = budget || unlimitedBudget();
  var N = cells.length;
  var visited = new Uint8Array(N);
  var path = [];
  var nodes = 0, NODE_BUDGET = 60000;

  function dfs(cell) {
    if (path.length === N) return true;
    if (++nodes > NODE_BUDGET) return false;
    // Poll the budget inside the search (every 512 nodes), so a
    // path search stops at its deadline instead of overrunning it.
    if (nodes % 512 === 0 && budget.isStopped()) return false;
    var cands = [];
    for (var i = 0; i < cells[cell].nbrs.length; i++) {
      var nb = cells[cell].nbrs[i];
      if (visited[nb]) continue;
      var deg = 0;
      for (var j = 0; j < cells[nb].nbrs.length; j++) if (!visited[cells[nb].nbrs[j]]) deg++;
      cands.push({ cell: nb, deg: deg, rnd: Math.random() });
    }
    cands.sort(function (a, b) { return (a.deg - b.deg) || (a.rnd - b.rnd); });
    for (var k = 0; k < cands.length; k++) {
      visited[cands[k].cell] = 1; path.push(cands[k].cell);
      if (dfs(cands[k].cell)) return true;
      path.pop(); visited[cands[k].cell] = 0;
      if (nodes > NODE_BUDGET) return false;
      // Latch the stop: once the budget has fired, unwind
      // immediately instead of trying sibling candidates until
      // the next poll. (A passed deadline never reverses.)
      if (budget.isStopped()) return false;
    }
    return false;
  }

  for (var attempt = 0; attempt < 300; attempt++) {
    if (budget.isStopped()) return null;
    visited.fill(0); path = []; nodes = 0;
    var start = Math.floor(Math.random() * N);
    visited[start] = 1; path.push(start);
    if (dfs(start) && path.length === N) {
      // A path that completed between polls, after the deadline,
      // is not used — the stop is checked again on success.
      if (budget.isStopped()) return null;
      return path.slice();
    }
  }
  return null;
}

/* ============ Solver: count solutions (uniqueness check) ============ */
function makeSolver(cells, givens, givenByNum, links) {
  var N = cells.length;
  var linkNbrs = cells.map(function () { return []; });
  links.forEach(function (ek) {
    var parts = ek.split("-"), a = +parts[0], b = +parts[1];
    linkNbrs[a].push(b); linkNbrs[b].push(a);
  });
  var pos = new Int32Array(N + 2).fill(-1);
  var val = new Int32Array(N).fill(0);
  var nodes = 0;

  // Precomputed lookups with identical semantics to the Map accesses
  // they replace: givenNumAt[cell] is the given number at a cell (0 =
  // none), cellOfNum[num] is the cell holding a given number (-1 =
  // none). The givens maps never change during a solver's life.
  // Input invariants the tables rely on (verified against every
  // makeSolver call site, 2026-12-05): cell ids are integers in
  // 0..N-1; given numbers are integers in 1..N (givens are only ever
  // set from a solution map, never 0); callers that edit clues copy
  // the maps and construct a fresh solver per state; cell geometry
  // is built once and never mutated, and every neighbour index in
  // cells[].nbrs is a valid cell id in 0..N-1.
  var givenNumAt = new Int32Array(N);
  givens.forEach(function (num, cell) { givenNumAt[cell] = num; });
  var cellOfNum = new Int32Array(N + 2).fill(-1);
  givenByNum.forEach(function (cell, num) { cellOfNum[num] = cell; });
  var finalCell = cellOfNum[N];
  // Neighbour lists and an adjacency matrix for O(1) neighbour tests
  // (replaces nbrs.indexOf in canPlace; same boolean result).
  var nbrs = new Array(N);
  var adj = new Uint8Array(N * N);
  for (var ci = 0; ci < N; ci++) {
    nbrs[ci] = cells[ci].nbrs;
    for (var cj = 0; cj < cells[ci].nbrs.length; cj++) adj[ci * N + cells[ci].nbrs[cj]] = 1;
  }
  // connectedOK scratch: a generation-stamped seen array and a
  // reusable stack, so the flood fill allocates nothing per call.
  // The fill's boolean result is order-independent.
  var seenStamp = new Int32Array(N);
  var seenGen = 0;
  var floodStack = new Int32Array(N);

  function connectedOK(fromCell) {
    var start = -1, total = 0, i;
    for (i = 0; i < N; i++) if (val[i] === 0) { total++; if (start < 0) start = i; }
    if (total === 0) return true;
    // Stamp generations are int32: before the counter could wrap
    // into the sign bit, clear the stamps and restart it. No real
    // solver lives long enough to reach this (a generation performs
    // at most a few hundred counts of at most ~800k fills each);
    // the guard exists so the optimization cannot diverge from the
    // fresh-array original even in theory.
    if (seenGen >= 0x7ffffffe) { seenStamp.fill(0); seenGen = 0; }
    seenGen++;
    var sp = 0, count = 0;
    seenStamp[start] = seenGen;
    floodStack[sp++] = start;
    while (sp > 0) {
      var c = floodStack[--sp]; count++;
      var cn = nbrs[c];
      for (var j = 0; j < cn.length; j++) {
        var nb = cn[j];
        if (seenStamp[nb] !== seenGen && val[nb] === 0) { seenStamp[nb] = seenGen; floodStack[sp++] = nb; }
      }
    }
    return count === total;
  }

  function canPlace(num, cell) {
    if (val[cell] !== 0) return false;
    if (givenNumAt[cell] !== 0 && givenNumAt[cell] !== num) return false;
    if (cellOfNum[num] !== -1 && cellOfNum[num] !== cell) return false;
    if (num > 1) {
      var prev = pos[num - 1];
      if (prev < 0 || adj[cell * N + prev] === 0) return false;
    }
    var ln = linkNbrs[cell];
    for (var i = 0; i < ln.length; i++) {
      var v = val[ln[i]];
      if (v !== 0 && Math.abs(v - num) !== 1) return false;
    }
    if (ln.length) {
      // Link-availability prune (ported from the native solver;
      // sound — it only cuts branches that cannot complete):
      // every EMPTY link neighbour of this cell must eventually
      // hold num-1 or num+1, and the only values still available
      // to fill them are the ones not placed yet. A value already
      // placed at a cell that is not one of these link neighbours
      // is spent. Without this, the fully-linked fallback board
      // (every path edge a link) makes the counter thrash through
      // off-path chains whose link diamonds can never be
      // satisfied, and the recount of a by-construction-unique
      // puzzle hits the node cap.
      var available = 0;
      if (num > 1 && pos[num - 1] === -1) available++;
      if (num < N && pos[num + 1] === -1) available++;
      var emptyLinks = 0;
      for (var li = 0; li < ln.length; li++) if (val[ln[li]] === 0) emptyLinks++;
      if (emptyLinks > available) return false;
    }
    if (ln.length) {
      var okAny = false;
      for (var a = 0; a < ln.length; a++) {
        var w = val[ln[a]];
        if (w !== 0) { okAny = true; break; }
        if (num < N && pos[num + 1] === -1) { okAny = true; break; }
        if (num > 1 && pos[num - 1] === cell) { okAny = true; break; }
      }
      if (!okAny) return false;
    }
    return true;
  }

  function pruneOK(num) {
    var end = pos[num];
    var degOne = 0;
    for (var i = 0; i < N; i++) {
      if (val[i] !== 0) continue;
      var deg = 0;
      var inb = nbrs[i];
      for (var j = 0; j < inb.length; j++) {
        var nb = inb[j];
        if (val[nb] === 0 || nb === end) deg++;
      }
      if (i === finalCell) { if (deg === 0) return false; }
      else if (deg <= 1) {
        if (finalCell >= 0) return false;
        if (++degOne > 1) return false;
      }
    }
    return true;
  }

  // Per-depth candidate scratch: frame `num` uses slot `num`, so a
  // child call never clobbers the list its parent is iterating.
  // Degrees are computed once per node (the original comparator
  // recomputed them per comparison); the sort keys and the stable
  // tie order (nbrs order) are unchanged.
  var candScratch = new Array(N + 2);
  for (var si = 0; si < N + 2; si++) candScratch[si] = [];
  var degScratch = new Int32Array(N);

  function search(num, limit, cap, found) {
    if (found.count >= limit || nodes > cap || found.aborted) return;
    if (num > N) {
      found.count++;
      if (!found.first) found.first = val.slice();
      else if (!found.second) found.second = val.slice();
      return;
    }
    nodes++;
    // Poll the budget inside the search (every 512 nodes), not
    // just between operations: past the deadline the count is
    // unproven and reported as aborted, never accepted late.
    if (nodes % 512 === 0 && activeBudget && activeBudget.isStopped()) {
      found.aborted = true;
      return;
    }
    var cands = candScratch[num];
    var cn = 0;
    if (cellOfNum[num] !== -1) {
      cands[0] = cellOfNum[num]; cn = 1;
    } else if (num === 1) {
      for (var i = 0; i < N; i++) if (givenNumAt[i] === 0) cands[cn++] = i;
    } else {
      var pn = nbrs[pos[num - 1]];
      for (var f = 0; f < pn.length; f++) {
        var fcell = pn[f];
        if (val[fcell] === 0) {
          cands[cn++] = fcell;
          var d = 0, fn = nbrs[fcell];
          for (var fj = 0; fj < fn.length; fj++) if (val[fn[fj]] === 0) d++;
          degScratch[fcell] = d;
        }
      }
      cands.length = cn;
      cands.sort(function (a, b) { return degScratch[a] - degScratch[b]; });
    }
    cands.length = cn;
    for (var k = 0; k < cn; k++) {
      var cell = cands[k];
      if (!canPlace(num, cell)) continue;
      val[cell] = num; pos[num] = cell;
      if (num === N || (connectedOK(cell) && pruneOK(num))) search(num + 1, limit, cap, found);
      val[cell] = 0; pos[num] = -1;
      if (found.count >= limit || nodes > cap || found.aborted) return;
    }
  }

  var activeBudget = null;
  return {
    count: function (limit, cap, budget) {
      nodes = 0;
      activeBudget = budget || null;
      var found = { count: 0, first: null, second: null, aborted: false };
      search(1, limit, cap, found);
      // `nodes` is observational only (gate 4's load-bearing test
      // compares solver node counts); no generation logic reads it.
      return { count: found.count, capped: nodes > cap, aborted: found.aborted, first: found.first, second: found.second, nodes: nodes };
    }
  };
}


/* ============ Puzzle generation (strict uniqueness) ============ */
var DIFFS = {
  easy:   { givenFrac: 0.19, linkFrac: 0.26, cap: 500000, title: "Easy", desc: "The gentlest way in, with candidate cells glowing. The generator aims for about 19% printed numbers and 26% links, and adds an extra clue only when it must to prove a single solution — each board lists its actual counts underneath." },
  medium: { givenFrac: 0.13, linkFrac: 0.16, cap: 500000, title: "Medium — the standard game", desc: "Sparse givens, few links — you have to deduce the chain. Candidate cells still glow. The generator aims for about 13% printed numbers and 16% links; the repair loop may add a clue to guarantee exactly one solution, and each board lists its actual counts underneath." },
  hard:   { givenFrac: 0.08, linkFrac: 0.09, cap: 650000, title: "Hard", desc: "Very sparse clues and no candidate glow — work it out from the links, endpoints and dead ends. The generator aims for about 8% printed numbers and 9% links, adding a clue only when uniqueness can't be proved without it." },
  expert: { givenFrac: 0.055, linkFrac: 0.05, cap: 800000, title: "Expert", desc: "The sparsest level: the generator aims for about 5–6% printed numbers and 5% links, with no glow and mistakes hidden — tick “Show mistakes” if you want to check yourself. Extra clues are added whenever a unique solution can't be proved without them, so finished Expert puzzles can carry more clues than the target." }
};

function shuffle(arr) {
  for (var i = arr.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
  }
  return arr;
}

/* ============ Puzzle gates (production port of the board instrument) ============
   Faithful port of the Reddit-board gate instrument (forced.py,
   gate6.py, run_gates.py link test) to the core's puzzle shape.
   Definitions are the instrument's, verbatim:
   - Gate 2: forced-solve from both ends (frontier model); pass when
     forward AND backward forced placements <= 40% of non-given cells.
     Enforced for hard + expert.
   - Gate 3: given spread — no run of 3+ consecutive given values
     within 5 of either end; >= 2 givens in each third of the range.
     Enforced for medium + hard + expert.
   - Gate 4: every link load-bearing — remove it and recount
     (limit 2): pass if count > 1, or the recount hits the node cap
     (the link keeps the search tractable), or solver nodes drop
     >= 25%. Enforced for medium + hard + expert. Uses the core
     solver's own node counts (the instrument used its independent
     backtracker's; the criterion is the same).
   - Gate 6: longest locally-forced run along the solution path
     (walk both directions; a step is locally forced iff exactly one
     legal cell remains under the gate-2 legality model; givens are
     pins inside a run and do not break it). Fail when the longest
     run >= the tier limit: hard/expert round(6*sqrt(N/36)),
     medium round(9*sqrt(N/36)), easy exempt.
   Gate 1 (uniqueness) is the generator's existing strict proof and
   is not re-checked here. Gate 5 (node floor) is a pool-selection
   rule for hand-picked boards; its production analogue is the deal
   loop's rejection sampling itself.
   This function set is pure: no RNG, no clock, no mutation of the
   puzzle. It NEVER runs inside the seeded chain — a seed's board is
   a pure function of the seed, forever; the gates only decide which
   freshly drawn seeds get dealt. */

function gateBuildModel(p) {
  var linkOf = new Map();
  p.links.forEach(function (ek) {
    var parts = ek.split("-"), a = +parts[0], b = +parts[1];
    if (!linkOf.has(a)) linkOf.set(a, []);
    if (!linkOf.has(b)) linkOf.set(b, []);
    linkOf.get(a).push(b); linkOf.get(b).push(a);
  });
  return { cells: p.cells, N: p.N, givenNum: p.givens, givenCell: p.givenByNum, linkOf: linkOf };
}

// forced.py legal_cells, verbatim semantics. numOf: Map cell->num of
// placements (givens first); cellOf: Map num->cell.
function gateLegalCells(model, n, numOf, cellOf) {
  if (cellOf.has(n)) return [cellOf.get(n)];
  var out = [];
  var prevC = cellOf.has(n - 1) ? cellOf.get(n - 1) : null;
  var nextC = cellOf.has(n + 1) ? cellOf.get(n + 1) : null;
  for (var ci = 0; ci < model.cells.length; ci++) {
    var c = model.cells[ci].id;
    if (numOf.has(c) || model.givenNum.has(c)) continue;
    if (prevC !== null && model.cells[c].nbrs.indexOf(prevC) === -1) continue;
    if (nextC !== null && model.cells[c].nbrs.indexOf(nextC) === -1) continue;
    var ok = true;
    var partners = model.linkOf.get(c);
    if (partners) {
      for (var pi = 0; pi < partners.length; pi++) {
        var partner = partners[pi];
        if (numOf.has(partner)) {
          if (Math.abs(numOf.get(partner) - n) !== 1) { ok = false; break; }
        } else {
          var can = (n - 1 >= 1 && !cellOf.has(n - 1)) || (n + 1 <= model.N && !cellOf.has(n + 1));
          if (!can) { ok = false; break; }
        }
      }
    }
    if (ok) out.push(c);
  }
  return out;
}

// forced.py directional_run: returns the forced placement count.
function gateForcedCount(model, direction) {
  var numOf = new Map(model.givenNum), cellOf = new Map(model.givenCell);
  var forced = 0;
  while (true) {
    var n;
    if (direction > 0) {
      var t = 0;
      while (cellOf.has(t + 1)) t += 1;
      n = t + 1;
    } else {
      var b = model.N + 1;
      while (cellOf.has(b - 1)) b -= 1;
      n = b - 1;
    }
    if (n < 1 || n > model.N) return forced;
    var cands = gateLegalCells(model, n, numOf, cellOf);
    if (cands.length === 1) {
      numOf.set(cands[0], n); cellOf.set(n, cands[0]); forced++;
    } else {
      return forced; // 0 = contradiction (cannot happen on a proven board); >1 = first branch
    }
  }
}

// forced.py spread_check.
function gateSpreadOk(model) {
  var vals = Array.from(model.givenCell.keys()).sort(function (a, b) { return a - b; });
  function longestRun(vs) {
    var best = vs.length ? 1 : 0, run = best;
    for (var i = 1; i < vs.length; i++) {
      run = vs[i] === vs[i - 1] + 1 ? run + 1 : 1;
      if (run > best) best = run;
    }
    return best;
  }
  var N = model.N;
  var low = vals.filter(function (v) { return v <= 6; });
  var high = vals.filter(function (v) { return v >= N - 5; });
  var thirds = [0, 0, 0];
  vals.forEach(function (v) { thirds[Math.min(2, Math.floor((v - 1) * 3 / N))]++; });
  return longestRun(low) < 3 && longestRun(high) < 3 && thirds[0] >= 2 && thirds[1] >= 2 && thirds[2] >= 2;
}

// gate6.py walk in one direction: Map num -> locally-forced bool.
function gate6Walk(model, solByNum, direction) {
  var numOf = new Map(model.givenNum), cellOf = new Map(model.givenCell);
  var out = new Map();
  var start = direction > 0 ? 1 : model.N, end = direction > 0 ? model.N : 1, step = direction;
  for (var n = start; direction > 0 ? n <= end : n >= end; n += step) {
    if (cellOf.has(n)) continue;
    var cands = gateLegalCells(model, n, numOf, cellOf);
    out.set(n, cands.length === 1);
    var c = solByNum[n];
    numOf.set(c, n); cellOf.set(n, c);
  }
  return out;
}

function gate6LongestRun(model, solByNum) {
  var fw = gate6Walk(model, solByNum, 1);
  var bw = gate6Walk(model, solByNum, -1);
  var givenVals = new Set(model.givenCell.keys());
  var longest = 0, runStart = null, runHasForced = false;
  for (var n = 1; n <= model.N + 1; n++) {
    var inside = n <= model.N && (givenVals.has(n) || fw.get(n) === true || bw.get(n) === true);
    if (inside && runStart === null) { runStart = n; runHasForced = false; }
    if (inside && (fw.get(n) === true || bw.get(n) === true)) runHasForced = true;
    if (!inside && runStart !== null) {
      if (runHasForced) longest = Math.max(longest, n - runStart);
      runStart = null;
    }
  }
  return longest;
}

function gate6Limit(N, diffKey) {
  if (diffKey === "easy") return null;
  var base = diffKey === "medium" ? 9 : 6; // hard + expert take the hard bar
  return Math.floor(base * Math.sqrt(N / 36) + 0.5);
}

// Gate 4 with the core solver. cap = the difficulty's node cap.
// deadlineMs (optional): when the wall clock passes it, the test
// stops and reports false — the recounts run outside the
// generation budget that proved the board, and a deal must stay
// bounded; the candidate remains available as the deal fallback.
function gateLinksOk(p, cap, deadlineMs) {
  if (p.links.size === 0) return true;
  var baseSolver = makeSolver(p.cells, p.givens, p.givenByNum, p.links);
  var base = baseSolver.count(2, cap, null);
  if (base.count !== 1) return false; // not proven: cannot happen for a dealt board
  var linksArr = Array.from(p.links);
  for (var i = 0; i < linksArr.length; i++) {
    if (deadlineMs != null && Date.now() > deadlineMs) return false;
    var reduced = new Set(linksArr);
    reduced.delete(linksArr[i]);
    var s = makeSolver(p.cells, p.givens, p.givenByNum, reduced);
    var r = s.count(2, cap, null);
    if (r.count > 1) continue;          // uniqueness needs this link
    if (r.capped) continue;             // search explodes without it
    var drop = base.nodes > 0 ? (base.nodes - r.nodes) / base.nodes : 0;
    if (drop >= 0.25) continue;         // it materially shapes the search
    return false;                       // a decorative diamond
  }
  return true;
}

// Full gate verdict for a proven puzzle. Returns per-gate detail so
// callers and tests can see exactly what failed. The cheap gates
// (2, 3, 6) run first; gate 4's per-link recounts only run when
// they pass — when they fail, gate4 is reported as null (not
// evaluated) and the verdict is fail either way.
function evaluateGates(p, deadlineMs) {
  var model = gateBuildModel(p);
  var N = p.N, ng = p.givens.size;
  var fw = gateForcedCount(model, 1), bw = gateForcedCount(model, -1);
  var fwPct = Math.round(1000 * fw / (N - ng)) / 10, bwPct = Math.round(1000 * bw / (N - ng)) / 10;
  var hardClass = p.diff === "hard" || p.diff === "expert";
  var gate2 = hardClass ? (fwPct <= 40 && bwPct <= 40) : true;
  var gate3 = p.diff === "easy" ? true : gateSpreadOk(model);
  var limit = gate6Limit(N, p.diff);
  var run = gate6LongestRun(model, p.solByNum);
  var gate6 = limit === null ? true : run < limit;
  var gate4 = null;
  if (gate2 && gate3 && gate6) {
    var cap = Math.max(150000, DIFFS[p.diff].cap - (p.side - 4) * 125000);
    gate4 = p.diff === "easy" ? true : gateLinksOk(p, cap, deadlineMs);
  }
  return {
    pass: gate2 && gate3 && gate6 && gate4 === true,
    gate2: gate2, gate3: gate3, gate4: gate4, gate6: gate6,
    forwardPct: fwPct, backwardPct: bwPct, longestRun: run, gate6Limit: limit
  };
}

/* ============ Bundled preverified paths (fallback) ============ */
// Validated Hamiltonian paths, one per board side, taken from the
// native app's BundledPaths.swift, which produced them with the
// same path finder over the identical grid (cell ids are assigned
// deterministically). They make fallback construction bounded and
// guaranteed: link the bundled path's edges and print its
// endpoints — O(N), cannot fail, no fresh search at serve time.
// bundledPath() re-validates the count, the id range, uniqueness
// and every adjacency before use; if validation ever failed,
// buildFallbackPuzzle falls back to the search-based construction.
var BUNDLED_PATHS = {
  4: [
    3, 2, 1, 0, 4, 5, 6, 7, 8, 14, 20, 26, 19, 13, 12,
    11, 10, 9, 15, 16, 21, 27, 32, 33, 28, 22, 17, 23, 29, 34,
    35, 31, 30, 24, 18, 25
  ],
  5: [
    55, 56, 57, 58, 59, 54, 48, 41, 33, 25, 17, 10, 4, 3, 9,
    16, 24, 32, 40, 31, 23, 30, 22, 15, 8, 2, 1, 0, 5, 6,
    7, 14, 21, 13, 12, 11, 18, 26, 34, 42, 49, 50, 43, 35, 27,
    19, 20, 28, 29, 36, 37, 44, 51, 45, 38, 39, 47, 53, 52, 46
  ],
  6: [
    19, 12, 20, 29, 39, 49, 59, 68, 76, 83, 89, 88, 82, 75, 67,
    58, 48, 38, 28, 27, 37, 47, 57, 46, 36, 45, 56, 66, 74, 81,
    87, 86, 85, 84, 77, 78, 79, 80, 73, 65, 55, 64, 72, 71, 63,
    54, 53, 62, 70, 69, 61, 60, 50, 40, 30, 41, 51, 52, 42, 31,
    21, 13, 6, 0, 1, 7, 14, 22, 32, 43, 44, 33, 23, 15, 24,
    34, 35, 25, 26, 18, 17, 16, 8, 2, 9, 3, 10, 11, 5, 4
  ]
};
function bundledPath(side, cells) {
  var raw = BUNDLED_PATHS[side];
  if (!raw || raw.length !== cells.length) return null;
  // Range-check every id BEFORE any indexing, plus uniqueness.
  var seen = new Uint8Array(cells.length);
  for (var i = 0; i < raw.length; i++) {
    if (raw[i] < 0 || raw[i] >= cells.length || seen[raw[i]]) return null;
    seen[raw[i]] = 1;
  }
  for (var j = 1; j < raw.length; j++) {
    if (cells[raw[j - 1]].nbrs.indexOf(raw[j]) === -1) return null;
  }
  return raw.slice();
}

// Preverified fallback: every edge of the hidden path is a link and
// both endpoints (1 and N) are printed. The link graph is then itself
// a Hamiltonian path, so any solution must follow it in order — the
// puzzle is unique by construction, no solver budget involved.
function fallbackFromPath(cells, path, side, diffKey) {
  var N = cells.length;
  var solution = new Map(), solByNum = new Array(N + 1);
  path.forEach(function (cell, i) { solution.set(cell, i + 1); solByNum[i + 1] = cell; });
  var givens = new Map(), givenByNum = new Map();
  [path[0], path[N - 1]].forEach(function (cell) {
    var n = solution.get(cell);
    givens.set(cell, n); givenByNum.set(n, cell);
  });
  var links = new Set();
  for (var e = 0; e < N - 1; e++) links.add(edgeKey(path[e], path[e + 1]));
  return { cells: cells, N: N, solution: solution, solByNum: solByNum, givens: givens, givenByNum: givenByNum, links: links, side: side, diff: diffKey, fallback: true };
}

function buildFallbackPuzzle(side, diffKey, budget) {
  var cells = buildGrid(side);
  var bundled = bundledPath(side, cells);
  // The bundled path is one fixed path per size, so serving it as
  // found would serve the same solution every time this floor is
  // reached. Backbite randomisation keeps it Hamiltonian (and the
  // all-links floor unique by construction) without that repeat.
  // The seeded chain does NOT come through here: its floor keeps
  // the bundled path exactly, because codes depend on it.
  if (bundled) return fallbackFromPath(cells, randomisePathBackbite(cells, bundled, unseededRNG()), side, diffKey);
  // Backstop only (bundled data failed validation): the search is
  // bounded by the caller's budget — the generator's own when
  // called from generate(), a fresh 10-second budget when the
  // watchdog calls directly — on top of the finder's per-attempt
  // node budget.
  var b = budget || makeBudget(10);
  for (var attempt = 0; attempt < 20; attempt++) {
    if (b.isStopped()) return null;
    var cells2 = buildGrid(side);
    var path = hamiltonianPath(cells2, b);
    if (!path) continue;
    return fallbackFromPath(cells2, randomisePathBackbite(cells2, path, unseededRNG()), side, diffKey);
  }
  return null;
}

function generate(side, diffKey) {
  var spec = DIFFS[diffKey];
  var nodeCap = Math.max(150000, spec.cap - (side - 4) * 125000);
  // Monotonic 20-second budget per puzzle. It is polled INSIDE
  // the path search and the solver as well as between operations,
  // so a search that would finish after the deadline reports
  // unproven instead of being accepted late.
  var budget = makeBudget(20);
  var gateFallback = null;

  for (var attempt = 0; attempt < 6; attempt++) {
    if (budget.isStopped()) break;
    var cells = buildGrid(side);
    var N = cells.length;
    var foundPath = hamiltonianPath(cells, budget);
    if (!foundPath) continue;
    // Erase the path-finder's fingerprint before carving (see the
    // backbite section): the Warnsdorff search almost never
    // backtracks, so an unrandomised solution teaches the player
    // the search heuristic instead of the puzzle.
    var path = randomisePathBackbite(cells, foundPath, unseededRNG());
    var solution = new Map(), solByNum = new Array(N + 1);
    path.forEach(function (cell, i) { solution.set(cell, i + 1); solByNum[i + 1] = cell; });

    var givens = new Map(), givenByNum = new Map();
    function addGiven(cell) {
      var n = solution.get(cell);
      givens.set(cell, n); givenByNum.set(n, cell);
    }
    addGiven(path[0]); addGiven(path[N - 1]); // 1 and N always shown
    var midCells = shuffle(path.slice(1, N - 1));
    var wantGivens = Math.max(2, Math.round(N * spec.givenFrac));
    for (var i = 0; i < midCells.length && givens.size < wantGivens; i++) addGiven(midCells[i]);

    var pathEdges = [];
    for (var e = 0; e < N - 1; e++) pathEdges.push(edgeKey(path[e], path[e + 1]));
    var links = new Set();
    var shuffledEdges = shuffle(pathEdges.slice());
    var wantLinks = Math.round((N - 1) * spec.linkFrac);
    for (var l = 0; l < shuffledEdges.length && links.size < wantLinks; l++) links.add(shuffledEdges[l]);

    // Strict repair loop, structured verify → mutate → verify: a
    // puzzle is published ONLY when the solver runs on the final
    // clue set and returns count === 1 with the solver neither
    // capped nor aborted. The solver runs at the top of every
    // iteration, so a clue added by any repair — including the
    // 120th — is always followed by a fresh check before the
    // candidate can be published.
    var proven = false;
    var repairs = 0;
    repairLoop: while (true) {
      if (budget.isStopped()) break;
      var solver = makeSolver(cells, givens, givenByNum, links);
      var res = solver.count(2, nodeCap, budget);
      if (res.count === 1 && !res.capped && !res.aborted) {
        // Fresh budget check AFTER the count: the search polls
        // its budget every 512 nodes, so it can legitimately
        // finish a few nodes past the deadline with aborted false.
        // A proof that lands after the deadline is not accepted.
        if (budget.isStopped()) break;
        proven = true;
        break;
      }
      if (res.aborted) break; // budget fired mid-count: unproven, stop
      if (res.capped) {
        // Unproven, not disproven — handled BEFORE the zero-count
        // case: a capped count of 0 has NOT proven there is no
        // solution. Add clues (up to 3 givens plus 1 link), then
        // loop back and recheck. Never accept a capped result.
        // The "nothing left to add" test uses whether THIS step
        // added a link, so adding the final link is still
        // followed by a recheck.
        if (repairs >= 120) break;
        repairs++;
        var extra = shuffle(path.slice(1, N - 1));
        var addedC = 0;
        for (var ei = 0; ei < extra.length && addedC < 3; ei++) {
          if (!givens.has(extra[ei])) { addGiven(extra[ei]); addedC++; }
        }
        var addedLinkC = addRepairLink(pathEdges, links, unseededBelow);
        if (addedC === 0 && !addedLinkC) break;
        continue;
      }
      if (res.count === 0) break; // uncapped zero: proven no solution under these clues — abandon this path
      if (repairs >= 120) break;
      repairs++;
      // count >= 2, uncapped: pin a cell where an alternative
      // solution disagrees with the true one, then recheck.
      var alt = null;
      [res.first, res.second].forEach(function (cand) {
        if (!cand || alt) return;
        for (var ci = 0; ci < N; ci++) if (cand[ci] !== solution.get(cells[ci].id)) { alt = cand; break; }
      });
      var fixed = false;
      if (alt) {
        var order = shuffle(cells.map(function (c) { return c.id; }));
        for (var oi = 0; oi < order.length; oi++) {
          var cell2 = order[oi];
          if (!givens.has(cell2) && alt[cell2] !== solution.get(cell2)) { addGiven(cell2); fixed = true; break; }
        }
      }
      if (!fixed) {
        var addedL = addRepairLink(pathEdges, links, unseededBelow);
        if (!addedL) break repairLoop;
      }
    }
    if (proven) {
      var candidate = { cells: cells, N: N, solution: solution, solByNum: solByNum, givens: givens, givenByNum: givenByNum, links: links, side: side, diff: diffKey, fallback: false };
      // Gate acceptance (gates 2/3/4/6): a proven board that fails
      // the gates is held as the fallback candidate while further
      // attempts look for a gated board; availability over purity —
      // a proven unique board is always served in preference to
      // the by-construction floor.
      if (evaluateGates(candidate, Date.now() + 10000).pass) return candidate;
      if (!gateFallback) gateFallback = candidate;
    }
    // Not proven: discard this candidate entirely and try a new path.
  }
  if (gateFallback) return gateFallback;
  // Budget exhausted without a proof: fall back to a preverified
  // puzzle rather than publishing an unchecked one.
  return buildFallbackPuzzle(side, diffKey, budget);
}

/* ============ Phase 2: seeded RNG (SplitMix64) ============ */
// Bit-exact port of the native app's SeededRNG + DeterministicRandom
// helpers. Swift's UInt64 arithmetic is mirrored with BigInt, so a
// seed produces the identical stream in JS as in the app — which is
// what lets the web Daily Race deal the SAME board as iOS for a day.
var SEED_SALT = 0x5369787761797321n; // DailyRacePolicy salt ("Sixways!")
function makeSeededRNG(seed) {
  var state = BigInt.asUintN(64, seed);
  return {
    next: function () {
      state = BigInt.asUintN(64, state + 0x9E3779B97F4A7C15n);
      var z = state;
      z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n);
      z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94D049BB133111EBn);
      return z ^ (z >> 31n);
    },
    getState: function () { return state; },
    setState: function (s) { state = BigInt.asUintN(64, s); }
  };
}
// Lemire's unbiased draw in 0..<bound, as in DeterministicRandom.swift.
function detNextBelow(rng, bound) {
  var b = BigInt(bound);
  var x = rng.next();
  var product = x * b;
  var low = BigInt.asUintN(64, product);
  var high = product >> 64n;
  if (low < b) {
    var threshold = BigInt.asUintN(64, -b) % b;
    while (low < threshold) {
      x = rng.next();
      product = x * b;
      low = BigInt.asUintN(64, product);
      high = product >> 64n;
    }
  }
  return Number(high);
}
function detUnitDouble(rng) {
  return Number(rng.next() >> 11n) * Math.pow(2, -53);
}
function detShuffled(arr, rng) {
  var result = arr.slice();
  if (result.length <= 1) return result;
  for (var i = result.length - 1; i >= 1; i--) {
    var j = detNextBelow(rng, i + 1);
    if (i !== j) { var t = result[i]; result[i] = result[j]; result[j] = t; }
  }
  return result;
}

/* ============ Phase 2: seeded Hamiltonian path ============ */
// Port of HamiltonianPathFinder's RNG-threaded form: the start cell
// is drawn from the outer stream, the search runs on a copy, and the
// copy's state is written back after each attempt — one continuous
// stream across attempts, exactly as in Swift.
function seededHamiltonianPath(cells, rng, budget) {
  budget = budget || unlimitedBudget();
  var N = cells.length;
  for (var attempt = 0; attempt < 300; attempt++) {
    if (budget.isStopped()) return null;
    var start = detNextBelow(rng, N);
    var searchRng = makeSeededRNG(rng.getState());
    var search = { visited: new Uint8Array(N), path: [start], nodes: 0 };
    search.visited[start] = 1;
    var found = seededDfs(cells, search, searchRng, start, budget);
    rng.setState(searchRng.getState());
    if (found && search.path.length === N) return search.path.slice();
    if (budget.isStopped()) return null;
  }
  return null;
}
function seededDfs(cells, search, rng, cell, budget) {
  budget = budget || unlimitedBudget();
  var N = cells.length;
  if (search.path.length === N) return true;
  search.nodes++;
  if (search.nodes > 60000) return false;
  if (search.nodes % 512 === 0 && budget.isStopped()) return false;
  var cands = [];
  var nbrs = cells[cell].nbrs;
  for (var i = 0; i < nbrs.length; i++) {
    var nb = nbrs[i];
    if (search.visited[nb]) continue;
    var deg = 0;
    var nn = cells[nb].nbrs;
    for (var j = 0; j < nn.length; j++) if (!search.visited[nn[j]]) deg++;
    cands.push({ cell: nb, deg: deg, rnd: detUnitDouble(rng) });
  }
  cands.sort(function (a, b) { return (a.deg - b.deg) || (a.rnd - b.rnd); });
  for (var k = 0; k < cands.length; k++) {
    var c = cands[k].cell;
    search.visited[c] = 1; search.path.push(c);
    if (seededDfs(cells, search, rng, c, budget)) return true;
    search.path.pop(); search.visited[c] = 0;
    if (search.nodes > 60000) return false;
    if (budget.isStopped()) return false;
  }
  return false;
}


/* ============ New generation: erasing the path-finder's fingerprint ============
   The DFS above sorts candidates by onward degree (Warnsdorff's
   rule) and almost never has to backtrack, so the search heuristic
   is printed into the solution: measured on the shipped pool, the
   next cell is a minimum-degree neighbour at essentially every
   choice point, where a uniform Hamiltonian path gives roughly
   seven in ten. A player who internalises "it dives into the
   pocket first" is solving the generator, not the board, and no
   difficulty metric that only looks at the board can see that.

   The fix for NEW boards is to randomise the path after finding it.
   A backbite move takes one end of the path, joins it to a
   neighbour already on the path, and reverses the segment between
   them; the result is still a Hamiltonian path, so carving and
   proving downstream are unchanged. Two details make the chain
   target uniform paths rather than merely "different" ones:

   - The neighbour is drawn from ALL of the endpoint's neighbours.
     Drawing the path neighbour itself is a no-op proposal, and
     excluding it (the obvious shortcut) biases endpoints toward
     high-degree cells.
   - Proposal odds are not symmetric, because the two endpoints of
     a move can have different degrees. The Metropolis-Hastings
     accept step (accept with probability deg(old)/deg(new),
     capped at 1) corrects that. Without it, border starts land
     well under the uniform share.

   Step count: edge overlap with the starting path reaches its
   stationary value by about 8 proposals per cell at every size,
   and the Warnsdorff / straight-run / border shares settle sooner
   than that. 32 per cell keeps a fourfold margin for a few
   milliseconds, which is nothing next to carving and proving.

   Nothing here runs on the legacy seeded chain. generateSeeded,
   generateSeededV2 and generateDaily keep the paths their codes
   and days have always named; only the opt-in new-generation
   functions below (and the unseeded generate(), whose boards no
   code names) randomise. */
var BACKBITE_STEPS_PER_CELL = 32;
function randomisePathBackbite(cells, path, rng, steps) {
  var N = path.length;
  var out = path.slice();
  if (N < 4) return out;
  var proposals = steps != null ? steps : BACKBITE_STEPS_PER_CELL * N;
  var pos = new Int32Array(N);
  out.forEach(function (c, i) { pos[c] = i; });
  function reverse(a, b) {
    while (a < b) {
      var x = out[a], y = out[b];
      out[a] = y; out[b] = x; pos[y] = a; pos[x] = b;
      a++; b--;
    }
  }
  for (var s = 0; s < proposals; s++) {
    var tail = detNextBelow(rng, 2) === 0;
    var end = tail ? out[N - 1] : out[0];
    var nbrs = cells[end].nbrs;
    var join = nbrs[detNextBelow(rng, nbrs.length)];
    var i = pos[join];
    if (tail ? i === N - 2 : i === 1) continue; // the path neighbour: no-op proposal
    var newEnd = tail ? out[i + 1] : out[i - 1];
    var accept = Math.min(1, nbrs.length / cells[newEnd].nbrs.length);
    if (detUnitDouble(rng) >= accept) continue;
    if (tail) reverse(i + 1, N - 1); else reverse(0, i - 1);
  }
  return out;
}
// A path for new generation: the seeded search finds one quickly,
// then backbite moves wash the search heuristic out of it. The
// draws come from the caller's stream, so a new-generation seed
// still reproduces its own board — it just isn't a legacy board,
// and must never be stamped with a legacy share-code version.
function randomisedSeededHamiltonianPath(cells, rng, budget) {
  var path = seededHamiltonianPath(cells, rng, budget);
  if (!path) return null;
  return randomisePathBackbite(cells, path, rng);
}
function unseededRNG() {
  return makeSeededRNG((BigInt(Math.floor(Math.random() * 4294967296)) << 32n) |
    BigInt(Math.floor(Math.random() * 4294967296)));
}
function unseededBelow(bound) { return Math.floor(Math.random() * bound); }

// One repair link. With a draw function the link is a uniform pick
// from the path edges that aren't linked yet; scanning from number
// 1 and taking the first missing edge instead clusters diamonds at
// low numbers, which players can learn ("a diamond probably means
// low numbers"). A null draw is that legacy scan, kept only
// because existing codes regenerate through it.
function addRepairLink(pathEdges, links, randomBelow) {
  if (!randomBelow) {
    for (var i = 0; i < pathEdges.length; i++) {
      if (!links.has(pathEdges[i])) { links.add(pathEdges[i]); return true; }
    }
    return false;
  }
  var missing = pathEdges.filter(function (ek) { return !links.has(ek); });
  if (!missing.length) return false;
  links.add(missing[randomBelow(missing.length)]);
  return true;
}

/* ============ Phase 2: seeded carve-and-prove ============ */
// PuzzleGenerator.carveAndProve with the seeded stream: identical
// structure to generate()'s carve above, with every shuffle drawn
// from the day's RNG instead of Math.random, and an unlimited
// budget — the daily board may depend only on deterministic node
// caps, never on wall-clock time.
function carveAndProveSeeded(cells, path, side, diffKey, rng, isFallback, budget, options) {
  // options.randomRepairLinks is the NEW-generation lane only.
  // Without it this function is the frozen legacy chain, down to
  // which random draws it makes: existing share codes and dailies
  // regenerate cell-for-cell, and a golden test pins that.
  var repairLinkDraw = (options && options.randomRepairLinks)
    ? function (bound) { return detNextBelow(rng, bound); } : null;
  var spec = DIFFS[diffKey];
  var N = cells.length;
  var cap = Math.max(150000, spec.cap - (side - 4) * 125000);
  budget = budget || unlimitedBudget();
  var solution = new Map(), solByNum = new Array(N + 1);
  path.forEach(function (cell, i) { solution.set(cell, i + 1); solByNum[i + 1] = cell; });
  var givens = new Map(), givenByNum = new Map();
  function addGiven(cell) {
    var n = solution.get(cell);
    givens.set(cell, n); givenByNum.set(n, cell);
  }
  addGiven(path[0]); addGiven(path[N - 1]);
  var midCells = detShuffled(path.slice(1, N - 1), rng);
  var wantGivens = Math.max(2, Math.round(N * spec.givenFrac));
  for (var i = 0; i < midCells.length && givens.size < wantGivens; i++) addGiven(midCells[i]);

  var pathEdges = [];
  for (var e = 0; e < N - 1; e++) pathEdges.push(edgeKey(path[e], path[e + 1]));
  var links = new Set();
  var shuffledEdges = detShuffled(pathEdges.slice(), rng);
  var wantLinks = Math.round((N - 1) * spec.linkFrac);
  for (var l = 0; l < shuffledEdges.length && links.size < wantLinks; l++) links.add(shuffledEdges[l]);

  var proven = false;
  var repairs = 0;
  repairLoop: while (true) {
    if (budget.isStopped()) return null;
    var solver = makeSolver(cells, givens, givenByNum, links);
    var res = solver.count(2, cap, budget);
    if (res.count === 1 && !res.capped && !res.aborted) {
      if (budget.isStopped()) return null;
      proven = true;
      break;
    }
    if (res.aborted) return null;
    if (res.capped) {
      if (repairs >= 120) break;
      repairs++;
      var extra = detShuffled(path.slice(1, N - 1), rng);
      var addedC = 0;
      for (var ei = 0; ei < extra.length && addedC < 3; ei++) {
        if (!givens.has(extra[ei])) { addGiven(extra[ei]); addedC++; }
      }
      var addedLinkC = addRepairLink(pathEdges, links, repairLinkDraw);
      if (addedC === 0 && !addedLinkC) break;
      continue;
    }
    if (res.count === 0) break;
    if (repairs >= 120) break;
    repairs++;
    var alt = null;
    [res.first, res.second].forEach(function (cand) {
      if (!cand || alt) return;
      for (var ci = 0; ci < N; ci++) if (cand[ci] !== solution.get(cells[ci].id)) { alt = cand; break; }
    });
    var fixed = false;
    if (alt) {
      var order = detShuffled(cells.map(function (c) { return c.id; }), rng);
      for (var oi = 0; oi < order.length; oi++) {
        var cell2 = order[oi];
        if (!givens.has(cell2) && alt[cell2] !== solution.get(cell2)) { addGiven(cell2); fixed = true; break; }
      }
    }
    if (!fixed) {
      var addedL = addRepairLink(pathEdges, links, repairLinkDraw);
      if (!addedL) break repairLoop;
    }
  }
  if (!proven) return null;
  return { cells: cells, N: N, solution: solution, solByNum: solByNum, givens: givens, givenByNum: givenByNum, links: links, side: side, diff: diffKey, fallback: !!isFallback };
}

/* ============ Phase 2: the Daily Race ============ */
var DAILY_SIDE = 4;
var DAILY_DIFF = "medium";
// Days since the epoch (1 Dec 2026) in the player's LOCAL calendar:
// local Y/M/D components differenced as calendar days, so DST never
// shifts the count. Mirrors DailyRacePolicy.dayNumber.
function dayNumberFor(date) {
  var epoch = Date.UTC(2026, 11, 1);
  var d = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((d - epoch) / 86400000);
}
// DailyRacePolicy.seed(forDayNumber:): the day scrambled through
// the SplitMix64 finalizer with the fixed salt.
function dailySeed(day) {
  var rng = makeSeededRNG(BigInt.asUintN(64, BigInt(day)) ^ SEED_SALT);
  return rng.next();
}
// The one seeded chain behind both the Daily Race and share-link
// free play. streamSeed is the 64-bit SplitMix64 stream seed; the
// chain itself is identical for every caller, with an optional
// budget used ONLY by the deal path (§3.2: a budget may reject a
// seed, never alter its board — every run that finishes inside its
// budget produces exactly the unlimited chain's board, because the
// budget polls consume no randomness). seed32, when given, is
// stamped onto the resulting puzzle as its share-link identity;
// daily boards carry no seed32 (their identity is the day number).
function generateSeededChain(side, diffKey, streamSeed, budget, seed32) {
  budget = budget || unlimitedBudget();
  var rng = makeSeededRNG(streamSeed);
  var cells = buildGrid(side);
  for (var attempt = 0; attempt < 6; attempt++) {
    if (budget.isStopped()) return null;
    var path = seededHamiltonianPath(cells, rng, budget);
    if (!path) { if (budget.isStopped()) return null; continue; }
    var p = carveAndProveSeeded(cells, path, side, diffKey, rng, false, budget);
    if (p) { if (seed32 != null) { p.seed32 = seed32; p.version = 1; } return p; }
    if (budget.isStopped()) return null;
  }
  var bundled = bundledPath(side, cells);
  if (bundled) {
    var carved = carveAndProveSeeded(cells, bundled, side, diffKey, rng, true, budget);
    if (carved) {
      // A bundled-path CARVE is a fully solver-proven puzzle, not
      // the by-construction floor: on the daily path it keeps its
      // historical fallback flag (the daily's recording gate reads
      // unranked, not fallback); a free board must not be marked
      // fallback, or the free-play win gate would unrank a proven
      // board. Only the floor below is fallback + unranked.
      if (seed32 != null) { carved.fallback = false; carved.seed32 = seed32; carved.version = 1; }
      return carved;
    }
    if (budget.isStopped()) return null; // a fired budget rejects the seed — no floor for it
    var floor = fallbackFromPath(cells, bundled, side, diffKey);
    floor.unranked = true; // the floor is unranked in every mode
    if (seed32 != null) { floor.seed32 = seed32; floor.version = 1; }
    return floor;
  }
  return null;
}
// PuzzleGenerator.generateDaily: seeded pipeline, unlimited budget,
// seeded bundled-path carve, then the by-construction floor.
function generateDaily(day) {
  if (day >= DAILY_POOL_CUTOVER_DAY && day <= DAILY_POOL_LAST_DAY) {
    var rec = dailyPoolRecord(day);
    if (rec) return boardFromDailyPoolRecord(rec);
    // A pool day IS its bundled record — there is no second
    // board for it. Deriving the v2 board here (the old
    // "pre-pool behaviour") silently dealt a different puzzle
    // from everyone else's, recorded a streak on it, and then
    // minted a v3 share code that opens the pool board, not the
    // one played. Null instead: every caller already turns a
    // null daily into the visible Daily error state, and the
    // retry refetches the pool (21 Dec 2026 sweep).
    if (typeof console !== "undefined" && console.warn) {
      console.warn("Sixways daily pool: no verified record for day " + day + " — refusing to derive a substitute");
    }
    return null;
  }
  if (day > DAILY_POOL_LAST_DAY) return generateDailyV2(day);
  if (day >= DAILY_V2_CUTOVER_DAY) return generateDailyV2(day);
  var p = generateSeededChain(DAILY_SIDE, DAILY_DIFF, dailySeed(day), null, null);
  if (p) p.version = 1;
  return p;
}

/* ============ Daily pool (v3, 2026-12-05): bundled boards ============
   From DAILY_POOL_CUTOVER_DAY the Daily Race board is bundled data,
   not an on-device derivation (SPEC: sixways-daily-pool-2026-12-05/
   SPEC.md §7). Every pool record was gate-proven offline, so serving
   a pool day is a lookup — no generator run, no solver search.
   Routing: day < 5 v1 derivation, 5..61 v2 derivation, 62..792 pool
   lookup, > 792 v2 derivation (the designed post-horizon path). An
   in-range lookup miss — a failed fetch, a bad hash, corrupt data —
   returns null: the pool record is the only board a pool day has,
   and a derived substitute under its v3 code would be a different
   puzzle from everyone else's. The pool file's integrity (SHA-256 over the
   canonical days payload) is verified by whoever loads it (the page
   loader, the harness) before setDailyPool is called; setDailyPool
   itself validates the file's structure and refuses a malformed
   pool, leaving any previous state untouched. With no pool loaded,
   derived days behave exactly as they did before the pool; pool
   days wait for their pool or fail visibly. */
var DAILY_POOL_CUTOVER_DAY = 62;
var DAILY_POOL_LAST_DAY = 792;
var dailyPoolByDay = null;
function setDailyPool(pool) {
  if (!pool || pool.poolFormat !== 1 || pool.cutoverDay !== DAILY_POOL_CUTOVER_DAY ||
      pool.firstDay !== DAILY_POOL_CUTOVER_DAY || pool.lastDay !== DAILY_POOL_LAST_DAY ||
      !Array.isArray(pool.days) || pool.days.length !== DAILY_POOL_LAST_DAY - DAILY_POOL_CUTOVER_DAY + 1) return false;
  var byDay = new Map();
  for (var i = 0; i < pool.days.length; i++) {
    var rec = pool.days[i];
    if (!rec || rec.day !== DAILY_POOL_CUTOVER_DAY + i || rec.version !== 3 ||
        !Array.isArray(rec.givens) || !Array.isArray(rec.links) ||
        !Array.isArray(rec.solution) || rec.solution.length !== 36) return false;
    var seen = new Set();
    for (var j = 0; j < 36; j++) {
      var c = rec.solution[j];
      if (!Number.isInteger(c) || c < 0 || c > 35 || seen.has(c)) return false;
      seen.add(c);
    }
    // Givens are [num, cell] pairs: in range, no duplicate num or
    // cell, and each given must agree with the record's solution.
    var seenNums = new Set(), seenCells = new Set();
    for (var g = 0; g < rec.givens.length; g++) {
      var pair = rec.givens[g];
      if (!Array.isArray(pair) || pair.length !== 2 ||
          !Number.isInteger(pair[0]) || !Number.isInteger(pair[1]) ||
          pair[0] < 1 || pair[0] > 36 || pair[1] < 0 || pair[1] > 35 ||
          seenNums.has(pair[0]) || seenCells.has(pair[1]) ||
          rec.solution[pair[0] - 1] !== pair[1]) return false;
      seenNums.add(pair[0]); seenCells.add(pair[1]);
    }
    // Links are canonical edge keys "a-b" with 0 <= a < b <= 35.
    for (var l = 0; l < rec.links.length; l++) {
      var m = /^(\d+)-(\d+)$/.exec(rec.links[l]);
      if (!m) return false;
      var a = +m[1], b = +m[2];
      if (a < 0 || b > 35 || a >= b || rec.links[l] !== a + "-" + b) return false;
    }
    byDay.set(rec.day, rec);
  }
  dailyPoolByDay = byDay;
  return true;
}
function dailyPoolRecord(day) {
  return dailyPoolByDay ? (dailyPoolByDay.get(day) || null) : null;
}
// A pool record IS the board: givens + links are the printed puzzle,
// solution is the proven unique solution (index = value - 1), and the
// side-4 grid is buildGrid(4) as everywhere else. No generation, no
// solving — the record was verified before the file froze.
function boardFromDailyPoolRecord(rec) {
  var cells = buildGrid(DAILY_SIDE);
  var N = cells.length;
  var solution = new Map(), solByNum = new Array(N + 1);
  for (var i = 0; i < N; i++) {
    var cell = rec.solution[i];
    solution.set(cell, i + 1); solByNum[i + 1] = cell;
  }
  var givens = new Map(), givenByNum = new Map();
  rec.givens.forEach(function (pair) { givens.set(pair[1], pair[0]); givenByNum.set(pair[0], pair[1]); });
  return { cells: cells, N: N, solution: solution, solByNum: solByNum, givens: givens, givenByNum: givenByNum,
    links: new Set(rec.links), side: DAILY_SIDE, diff: DAILY_DIFF, fallback: false, version: 3 };
}
// A daily's canonical share-code version is a function of its day:
// v1 before the v2 cutover, v2 from day 5, v3 for POOL days only
// (62..792). Past the horizon the board is the v2 derivation again
// (SPEC §7: "exactly the pre-pool behaviour"), so its canonical
// code is v2 — a v2-era client can still open it and derive the
// identical board.
function dailyVersionForDay(day) {
  return (day >= DAILY_POOL_CUTOVER_DAY && day <= DAILY_POOL_LAST_DAY) ? 3
    : day >= DAILY_V2_CUTOVER_DAY ? 2 : 1;
}

/* ============ Free Play pool: bundled boards, labels as data ============
   Free Play deals from a bundled, offline-verified pool. Serving is
   a lookup — no on-device generation on the pool path. The pool
   file's integrity (SHA-256 over the canonical boards payload) is
   verified by whoever loads it before setFreePool is called;
   setFreePool validates the structure deeply and refuses a
   malformed pool, leaving prior state untouched.

   Schema (poolFormat 2, 2026-12-20) — identity is immutable,
   labelling is not. This split is the whole point: difficulty gets
   recalibrated, and a recalibration must be a data change, never a
   reindex that silently repoints shared links.

     Identity, assigned once and never changed afterwards:
       id          global integer, unique forever (header nextId
                   says where appends continue; ids are never reused)
       cell/index  the identity cell and its append-only index; a
                   version-4 share code names exactly this pair
       side/diff   the cell's side and difficulty (diff is the
                   IDENTITY difficulty, not what the board counts as)
       version, seed32, originDiff, givens, links, solution
     Labelling, rewritten by each calibration:
       dealDiff    the difficulty the board currently counts as;
                   dealing, guides, scoring and best times follow it
       retired     true takes the record out of dealing entirely,
                   without erasing it — its links keep opening it
       calibration which definition set last judged the record

   Every record stays in the file forever. The dealer considers
   only non-retired records whose dealDiff matches the request, so
   misfits stop being dealt the moment new data ships while every
   code ever shared still opens the exact board it meant. The
   loader deliberately does NOT check how deep any size/label is:
   a thin or empty label is a data problem for offline ship-gate
   tests to catch, because rejecting the pool at runtime would be
   a far worse outcome than dealing from a thin set. */
var freePoolByCell = null;
var freePoolById = null;
var freePoolBySeed = null;
var freePoolRecords = null;
function setFreePool(pool) {
  if (!pool || pool.poolFormat !== 2 || !pool.cells || typeof pool.cells !== "object" ||
      !Number.isInteger(pool.nextId) || pool.nextId < 0 ||
      !Array.isArray(pool.boards) || pool.boards.length === 0) return false;
  var byCell = new Map(), byId = new Map(), bySeed = new Map(), maxId = -1;
  for (var i = 0; i < pool.boards.length; i++) {
    var rec = pool.boards[i];
    if (!rec || typeof rec.cell !== "string") return false;
    var cm = /^([456])-(easy|medium|hard|expert)$/.exec(rec.cell);
    if (!cm || rec.side !== +cm[1] || rec.diff !== cm[2] ||
        !((rec.version === 2 && Number.isInteger(rec.seed32) && rec.seed32 >= 0 && rec.seed32 <= 4294967295) ||
          (rec.version === 4 && rec.seed32 == null)) ||
        !Number.isInteger(rec.index) || rec.index < 0 ||
        !rec.metrics || typeof rec.metrics.nodes !== "number" || !Number.isFinite(rec.metrics.nodes) ||
        typeof rec.metrics.forwardForcedPct !== "number" || !Number.isFinite(rec.metrics.forwardForcedPct) ||
        typeof rec.metrics.backwardForcedPct !== "number" || !Number.isFinite(rec.metrics.backwardForcedPct) ||
        typeof rec.metrics.longestRun !== "number" || !Number.isFinite(rec.metrics.longestRun)) return false;
    // Labelling fields (schema 2). dealDiff may differ from the
    // identity cell — that is normal after a recalibration, not an
    // error — but it must be a real difficulty, retired must be a
    // real boolean rather than a truthy accident, and calibration
    // must name the definition set (whitespace alone is not a name).
    if (!Number.isInteger(rec.id) || rec.id < 0 || byId.has(rec.id) ||
        ["easy", "medium", "hard", "expert"].indexOf(rec.dealDiff) === -1 ||
        typeof rec.retired !== "boolean" ||
        typeof rec.calibration !== "string" || rec.calibration.trim() === "") return false;
    // A seeded record's code is minted from originDiff, and a seeded
    // link is looked up by (side, originDiff, seed32), so that triple
    // must be present, valid and unique.
    if (rec.version === 2 &&
        (["easy", "medium", "hard", "expert"].indexOf(rec.originDiff) === -1 ||
         bySeed.has(rec.side + "-" + rec.originDiff + "-" + (rec.seed32 >>> 0)))) return false;
    var side = rec.side;
    var grid = buildGrid(side), N = grid.length;
    if (!Array.isArray(rec.solution) || rec.solution.length !== N ||
        !Array.isArray(rec.givens) || !Array.isArray(rec.links)) return false;
    var seen = new Set();
    for (var j = 0; j < N; j++) {
      var c = rec.solution[j];
      if (!Number.isInteger(c) || c < 0 || c >= N || seen.has(c)) return false;
      seen.add(c);
    }
    // The solution must be a Hamiltonian PATH: every consecutive
    // pair of solution cells is a real grid edge.
    for (var pj = 0; pj < N - 1; pj++) {
      if (grid[rec.solution[pj]].nbrs.indexOf(rec.solution[pj + 1]) === -1) return false;
    }
    var seenNums = new Set(), seenCells = new Set();
    for (var g = 0; g < rec.givens.length; g++) {
      var pair = rec.givens[g];
      if (!Array.isArray(pair) || pair.length !== 2 ||
          !Number.isInteger(pair[0]) || !Number.isInteger(pair[1]) ||
          pair[0] < 1 || pair[0] > N || pair[1] < 0 || pair[1] >= N ||
          seenNums.has(pair[0]) || seenCells.has(pair[1]) ||
          rec.solution[pair[0] - 1] !== pair[1]) return false;
      seenNums.add(pair[0]); seenCells.add(pair[1]);
    }
    // Links are canonical edge keys "a-b" naming REAL grid edges
    // whose solution values are consecutive (a printed link joins
    // two cells the solution visits back to back).
    var seenLinks = new Set();
    for (var l = 0; l < rec.links.length; l++) {
      var m = /^(\d+)-(\d+)$/.exec(rec.links[l]);
      if (!m) return false;
      var a = +m[1], b = +m[2];
      if (a < 0 || a >= N || b < 0 || b >= N || a >= b || rec.links[l] !== a + "-" + b || seenLinks.has(rec.links[l])) return false;
      if (grid[a].nbrs.indexOf(b) === -1) return false;
      var va = 0, vb = 0;
      for (var s = 0; s < N; s++) { if (rec.solution[s] === a) va = s + 1; if (rec.solution[s] === b) vb = s + 1; }
      if (Math.abs(va - vb) !== 1) return false;
      seenLinks.add(rec.links[l]);
    }
    if (!byCell.has(rec.cell)) byCell.set(rec.cell, []);
    byCell.get(rec.cell).push(rec);
    byId.set(rec.id, rec);
    if (rec.id > maxId) maxId = rec.id;
    if (rec.version === 2) bySeed.set(rec.side + "-" + rec.originDiff + "-" + (rec.seed32 >>> 0), rec);
  }
  // nextId must leave room for appends without ever reusing an id.
  if (pool.nextId <= maxId) return false;
  // Header counts must match the records exactly, and each cell's
  // indices must be the complete range 0..count-1.
  var total = 0;
  var headerKeys = Object.keys(pool.cells);
  if (headerKeys.length !== byCell.size) return false;
  for (var k = 0; k < headerKeys.length; k++) {
    var key = headerKeys[k], arr = byCell.get(key);
    if (!arr || pool.cells[key] !== arr.length) return false;
    arr.sort(function (x, y) { return x.index - y.index; });
    for (var q = 0; q < arr.length; q++) if (arr[q].index !== q) return false;
    total += arr.length;
  }
  if (total !== pool.boards.length) return false;
  freePoolByCell = byCell;
  freePoolById = byId;
  freePoolBySeed = bySeed;
  freePoolRecords = pool.boards.slice();
  return true;
}
function freePoolLoaded() { return freePoolRecords !== null; }
function freePoolCount(cellKey) {
  var arr = freePoolByCell ? freePoolByCell.get(cellKey) : null;
  return arr ? arr.length : 0;
}
function freePoolRecord(cellKey, index) {
  var arr = freePoolByCell ? freePoolByCell.get(cellKey) : null;
  if (!arr || !Number.isInteger(index) || index < 0 || index >= arr.length) return null;
  return arr[index];
}
function freePoolRecordById(id) {
  return (freePoolById && Number.isInteger(id)) ? (freePoolById.get(id) || null) : null;
}
// Seeded-link lookup: a version-2 code carries the board's ORIGIN
// difficulty, which is exactly how records are keyed here, so the
// lookup finds the board however it has been labelled since.
function freePoolRecordBySeed(side, originDiff, seed32) {
  if (!freePoolBySeed || !Number.isInteger(seed32)) return null;
  return freePoolBySeed.get(side + "-" + originDiff + "-" + (seed32 >>> 0)) || null;
}
// What the dealer may deal for a request: this size, this CURRENT
// label, not retired. Identity cells play no part — a board born in
// the expert cell that now counts as easy deals as easy.
function freePoolDealableRecords(side, diff) {
  if (!freePoolRecords) return [];
  return freePoolRecords.filter(function (rec) {
    return rec.side === side && rec.dealDiff === diff && !rec.retired;
  });
}
/* Nearest dealable difficulty at the same size (ruling
   2026-12-22): when the asked label holds no passing board, deal
   the nearest label instead of erroring or generating. Ordering
   easy < medium < hard < expert; nearest by distance, ties prefer
   the EASIER label — a player who asked for Medium and gets Easy
   is inconvenienced less than one handed Hard unasked. Returns
   null when no label at this size is dealable (whole pool empty
   at this size), which is the only remaining error case. The
   asked label itself is returned when it is dealable. */
var FREE_DIFF_ORDER = ["easy", "medium", "hard", "expert"];
function freePoolNearestDiff(side, diff) {
  var at = FREE_DIFF_ORDER.indexOf(diff);
  if (at === -1 || !freePoolRecords) return null;
  for (var d = 0; d < FREE_DIFF_ORDER.length; d++) {
    // Easier first at each distance (tie rule above).
    var easier = at - d, harder = at + d;
    if (easier >= 0 && freePoolDealableRecords(side, FREE_DIFF_ORDER[easier]).length)
      return FREE_DIFF_ORDER[easier];
    if (d > 0 && harder < FREE_DIFF_ORDER.length &&
        freePoolDealableRecords(side, FREE_DIFF_ORDER[harder]).length)
      return FREE_DIFF_ORDER[harder];
  }
  return null;
}
/* No-repeat eligibility over RECORDS, with recycling.
   recentIds is the persistent recent list in recency order (oldest
   first) and sessionIds what this session already dealt; both hold
   immutable record ids, so a recalibration can't make them exclude
   the wrong boards the way bare per-cell indices did.

   Tier 1 excludes both. When it empties, RECYCLE the verified pool
   rather than falling through to live generation: a pool board is
   proven offline and a generator board is not — v2's deal check
   never runs gate 4, and its best-effort rung can fail more gates
   than that (2026-12-20 audit). A repeat the player last saw dozens
   of deals ago beats an unverified board. Tier 2 keeps the session
   exclusion and drops the recent one; tier 3 (the session has dealt
   everything dealable) allows the set again. Either tier holds back
   the most recently dealt board whenever an alternative exists.

   Recycling happens strictly INSIDE the dealable set. A retired
   board never comes back because a window exhausted, and a thin
   label simply repeats sooner. An empty dealable set returns [];
   the caller then deals the nearest difficulty at the same size
   (freePoolNearestDiff, ruling 2026-12-22) with a notice
   to the player — never a silently generated board nobody
   verified, and an error only when the whole pool is empty. */
function freePoolEligibleRecords(side, diff, recentIds, sessionIds) {
  var dealable = freePoolDealableRecords(side, diff);
  if (!dealable.length) return [];
  var recent = Array.isArray(recentIds) ? recentIds : [];
  var session = sessionIds instanceof Set ? sessionIds : new Set(sessionIds || []);
  var out = dealable.filter(function (rec) {
    return !session.has(rec.id) && recent.indexOf(rec.id) === -1;
  });
  if (out.length) return out;
  out = dealable.filter(function (rec) { return !session.has(rec.id); });
  if (!out.length) out = dealable.slice();
  var last = recent.length ? recent[recent.length - 1] : null;
  if (out.length > 1 && last !== null) {
    var kept = out.filter(function (rec) { return rec.id !== last; });
    if (kept.length) out = kept;
  }
  return out;
}
// Resolve a decoded free-play code to its pool record, or null when
// the pool doesn't hold that board (a generator-dealt seeded board,
// a version-1 board, or no pool loaded). Version 4 names an identity
// cell+index and must find a stored record there; version 2 names a
// seed. Retired and relabelled records resolve exactly like any
// other — that's the promise a shared link makes.
function freePoolRecordForCode(dec) {
  if (!dec || !dec.ok || dec.mode !== "free") return null;
  if (dec.version === 4) {
    var rec = freePoolRecord(dec.side + "-" + dec.diffKey, dec.poolIndex);
    return (rec && rec.version === 4) ? rec : null;
  }
  if (dec.version === 2) return freePoolRecordBySeed(dec.side, dec.diffKey, dec.seed32);
  return null;
}
// A pool record IS the board (same materialization contract as the
// daily pool): the record's measured band rides on the puzzle as
// `metrics`, and the serve-path tag records where the board came
// from (SPEC decision 7).
function boardFromFreePoolRecord(rec) {
  var cells = buildGrid(rec.side);
  var N = cells.length;
  var solution = new Map(), solByNum = new Array(N + 1);
  for (var i = 0; i < N; i++) {
    var cell = rec.solution[i];
    solution.set(cell, i + 1); solByNum[i + 1] = cell;
  }
  var givens = new Map(), givenByNum = new Map();
  rec.givens.forEach(function (pair) { givens.set(pair[1], pair[0]); givenByNum.set(pair[0], pair[1]); });
  return { cells: cells, N: N, solution: solution, solByNum: solByNum, givens: givens, givenByNum: givenByNum,
    links: new Set(rec.links), side: rec.side,
    // Presented under the CURRENT label: guides, mistake defaults,
    // scoring and best times all read puzzle.diff, so a recipient
    // opening a shared board gets the same experience as someone
    // dealt that board today, whatever the code had to carry.
    diff: rec.dealDiff, fallback: false,
    // Stored records (version 4, 2026-12-20): no shipped generator
    // regenerates them, so they carry NO seed — identity is the
    // pool cell+index, named by a version-4 share code. Pool
    // indices are append-only from here: reindexing would repoint
    // every v4 code and recent-list entry.
    version: rec.version === 4 ? 4 : 2,
    seed32: rec.version === 4 ? null : rec.seed32 >>> 0, seedDiff: rec.originDiff || rec.diff, servePath: "pool",
    poolCell: rec.cell, poolIndex: rec.index, poolId: rec.id, poolRetired: !!rec.retired,
    metrics: rec.metrics || null };
}



/* ============ Generator v2 (2026-12-04): quality by construction ============
   v2 keeps the v1 seeded chain as its candidate source and adds a
   deterministic post-process, so the gates become properties of
   the board instead of a rejection lottery:
   - Stage A/A2: link minimization - a link whose removal keeps
     the solution count at exactly 1 is removed, so every remaining
     link is load-bearing by construction (gate 4). Links whose
     removal proof caps out are marked dirty and retested in
     Stage A3 at a higher node cap; a completed count == 1 there
     proves the link redundant and removes it.
   - Stage B: corridor repair (gate 6). A long run is forced
     because givens squeeze the steps - the run's own pins and
     off-run givens on cells next to the corridor. Removing one
     (uniqueness re-proven; a divergence pin outside the run
     restores uniqueness when a removal breaks it) can un-force
     the steps it was squeezing. An edit is kept only when the
     longest bad run actually shrinks. Runs that are structural
     (a spatially coherent path sweep, forced from the far end
     regardless of clues) cannot be repaired this way - the
     candidate search below rejects those paths before carving:
     the path-only gate-6 run (endpoints given, no other clues)
     is a lower bound on any carve of that path, because clues
     only ever shrink legal-candidate sets.
   - Stage C: spread repair (gate 3) by given swap.
   - Stage D: constrained given minimization (a removal must keep
     uniqueness AND gate 6 AND gate 3).
   All edit counts run under deterministic node caps (never a
   wall-clock budget), so a v2 board is a pure function of its
   stream seed on every device. Gate definitions are the same
   evaluateGates definitions; gate 4 holds by construction and
   the cheap gates are verified on the finished board.
   Versioning: v1 (generateSeeded / pre-cutover generateDaily)
   is frozen forever; v2 boards carry version 2 in their share
   code. The Daily cutover is day 5 (2026-12-06): days < 5 keep
   the v1 derivation on every platform. */
var DAILY_V2_CUTOVER_DAY = 5;
var V2_EDIT_CAP = 1200;
var V2_A3_CAP = 8000;
var V2_MAX_PATHS = 48;

function v2Count(p, givens, givenByNum, links, cap) {
  var s = makeSolver(p.cells, givens, givenByNum, links);
  return s.count(2, cap, null);
}
function v2Proven(p, givens, givenByNum, links, cap) {
  var r = v2Count(p, givens, givenByNum, links, cap);
  return (r.count === 1 && !r.capped && !r.aborted) ? r : null;
}

// Gate-6 runs with pins and forced values (gate6.py find_runs on
// the core puzzle shape).
function gate6Runs(p, givens, givenByNum, links) {
  givens = givens || p.givens; givenByNum = givenByNum || p.givenByNum; links = links || p.links;
  var probe = { cells: p.cells, N: p.N, givens: givens, givenByNum: givenByNum, links: links, solByNum: p.solByNum, side: p.side, diff: p.diff };
  var model = gateBuildModel(probe);
  var fw = gate6Walk(model, p.solByNum, 1);
  var bw = gate6Walk(model, p.solByNum, -1);
  var givenVals = new Set(givenByNum.keys());
  var runs = [];
  var start = null, forced = [];
  for (var n = 1; n <= p.N + 1; n++) {
    var isForced = n <= p.N && (fw.get(n) === true || bw.get(n) === true);
    var inside = n <= p.N && (givenVals.has(n) || isForced);
    if (inside && start === null) { start = n; forced = []; }
    if (inside && isForced) forced.push(n);
    if (!inside && start !== null) {
      if (forced.length) {
        var pins = [];
        givenVals.forEach(function (v) { if (v >= start && v < n) pins.push(v); });
        pins.sort(function (a, b) { return a - b; });
        runs.push({ from: start, to: n - 1, length: n - start, forcedValues: forced.slice(), pins: pins });
      }
      start = null;
    }
  }
  return runs;
}

// The cheap-gate verdict (gates 2/3/6 - all walk/arithmetic, no
// solver recounts) for a finished v2 board. Gate 4 is not part of
// this verdict: it holds by construction (see the header note).
function v2CheapVerdict(p) {
  var model = gateBuildModel(p);
  var ng = p.N - p.givens.size;
  var fwPct = Math.round(1000 * gateForcedCount(model, 1) / ng) / 10;
  var bwPct = Math.round(1000 * gateForcedCount(model, -1) / ng) / 10;
  var hardClass = p.diff === "hard" || p.diff === "expert";
  var gate2 = hardClass ? (fwPct <= 40 && bwPct <= 40) : true;
  var gate3 = p.diff === "easy" ? true : gateSpreadOk(model);
  var limit = gate6Limit(p.N, p.diff);
  var run = gate6LongestRun(model, p.solByNum);
  var gate6 = limit === null ? true : run < limit;
  return { pass: gate2 && gate3 && gate6, gate2: gate2, gate3: gate3, gate4: "byConstruction", gate6: gate6, forwardPct: fwPct, backwardPct: bwPct, longestRun: run, gate6Limit: limit };
}

// Canonical link order: numeric by endpoints. (A plain string
// sort would order "10-2" before "2-3"; the Swift port's edge
// keys are a*1000+b ints and sort numerically, so both ports
// iterate links in this order.)
function linkKeyCmp(a, b) {
  var pa = a.split("-"), pb = b.split("-");
  return (pa[0] - pb[0]) || (pa[1] - pb[1]);
}

function v2PostProcess(p, rng) {
  // An rng means new generation, and every edit that has no reason
  // to prefer one candidate over another then tries them in a
  // shuffled order. The legacy orders all lean one way: given
  // minimisation walks low to high (so spare low givens go first
  // and high ones tend to survive), corridor repair takes the
  // lowest divergence given that works, spread repair adds the
  // lowest value in the deficient third, and link minimisation
  // walks cell ids, which is a spatial direction on this grid.
  // Without an rng nothing changes at all, draws included, because
  // v2 codes regenerate through this function. One order stays in
  // both lanes on purpose: corridor pins are still tried nearest
  // the run's middle first, since that is the repair working as
  // designed, not a number the player can learn.
  function editOrder(arr, cmp) { return rng ? detShuffled(arr, rng) : arr.sort(cmp); }
  var numCmp = function (a, b) { return a - b; };
  var cap = V2_EDIT_CAP;
  var givens = new Map(p.givens), givenByNum = new Map(p.givenByNum), links = new Set(p.links);
  var limit = gate6Limit(p.N, p.diff);
  var stats = { counts: 0, removedGivens: 0, removedLinks: 0, corridorRounds: 0, spreadRounds: 0, addedGivens: 0 };
  function P(g, gb, l) { stats.counts++; return v2Proven(p, g, gb, l, cap); }
  function C(g, gb, l, cp) { stats.counts++; return v2Count(p, g, gb, l, cp || cap); }

  var dirtyLinks = new Set();
  function testLinkRemoval(lset, key) {
    var l2 = new Set(lset); l2.delete(key);
    var r = C(givens, givenByNum, l2);
    if (r.count === 1 && !r.capped && !r.aborted) return { ok: true, set: l2 };
    if (r.capped) dirtyLinks.add(key); else dirtyLinks.delete(key);
    return { ok: false };
  }
  function minimizeLinks() {
    for (var pass = 0; pass < 4; pass++) {
      var changed = false;
      var keys = editOrder(Array.from(links), linkKeyCmp);
      for (var i = 0; i < keys.length; i++) {
        var t = testLinkRemoval(links, keys[i]);
        if (t.ok) { links = t.set; dirtyLinks.delete(keys[i]); changed = true; stats.removedLinks++; }
      }
      if (!changed) break;
    }
  }

  // Stage A: link minimization.
  minimizeLinks();

  // Stage B: corridor repair (see the header note).
  if (limit !== null) {
    var longestBad = function () {
      var runs = gate6Runs(p, givens, givenByNum, links);
      var worst = 0;
      for (var i = 0; i < runs.length; i++) if (runs[i].length >= limit && runs[i].length > worst) worst = runs[i].length;
      return { worst: worst, runs: runs };
    };
    for (var round = 0; round < 16; round++) {
      var lb = longestBad();
      if (!lb.worst) break;
      stats.corridorRounds++;
      var R = null;
      for (var ri = 0; ri < lb.runs.length; ri++) if (lb.runs[ri].length === lb.worst) { R = lb.runs[ri]; break; }
      var mid = (R.from + R.to) / 2;
      var runCells = new Set(), adjCells = new Set();
      for (var v = R.from; v <= R.to; v++) runCells.add(p.solByNum[v]);
      runCells.forEach(function (c) {
        p.cells[c].nbrs.forEach(function (nb) { if (!runCells.has(nb)) adjCells.add(nb); });
      });
      var pinSet = new Set();
      R.pins.forEach(function (v) { if (v !== 1 && v !== p.N) pinSet.add(v); });
      var candVals = Array.from(pinSet).sort(function (a, b) { return (Math.abs(a - mid) - Math.abs(b - mid)) || (a - b); });
      var blockers = [];
      givens.forEach(function (num, cell) {
        if (num === 1 || num === p.N || pinSet.has(num)) return;
        if (adjCells.has(cell)) blockers.push(num);
      });
      blockers.sort(function (a, b) { return (Math.abs(a - mid) - Math.abs(b - mid)) || (a - b); });
      candVals = candVals.concat(blockers);
      var progress = false;
      for (var ci = 0; ci < candVals.length && !progress; ci++) {
        var val = candVals[ci];
        var cell2 = givenByNum.get(val);
        var g2 = new Map(givens), gb2 = new Map(givenByNum);
        g2.delete(cell2); gb2.delete(val);
        var rr = C(g2, gb2, links);
        if (rr.count === 1 && !rr.capped && !rr.aborted) {
          var keepG = givens, keepGb = givenByNum;
          givens = g2; givenByNum = gb2;
          if (longestBad().worst < lb.worst) progress = true;
          else { givens = keepG; givenByNum = keepGb; }
          continue;
        }
        if (rr.capped || rr.aborted || rr.count === 0) continue;
        var cand = null;
        var foundCands = [rr.first, rr.second];
        for (var fi = 0; fi < 2 && !cand; fi++) {
          var fc = foundCands[fi];
          if (!fc) continue;
          var differs = false;
          for (var cj = 0; cj < p.N; cj++) if (fc[cj] !== p.solution.get(p.cells[cj].id)) { differs = true; break; }
          if (differs) cand = fc;
        }
        if (!cand) continue;
        var uVals = [];
        for (var uv = 1; uv <= p.N; uv++) uVals.push(uv);
        uVals = editOrder(uVals, numCmp);
        for (var ui = 0; ui < uVals.length && !progress; ui++) {
          var u = uVals[ui];
          if (u >= R.from && u <= R.to) continue;
          if (gb2.has(u)) continue;
          var solCell = p.solByNum[u];
          if (cand[solCell] === u) continue;
          var g3 = new Map(g2), gb3 = new Map(gb2);
          g3.set(solCell, u); gb3.set(u, solCell);
          var r3 = C(g3, gb3, links);
          if (r3.count !== 1 || r3.capped || r3.aborted) continue;
          var keepG2 = givens, keepGb2 = givenByNum;
          givens = g3; givenByNum = gb3;
          if (longestBad().worst < lb.worst) { stats.addedGivens++; progress = true; }
          else { givens = keepG2; givenByNum = keepGb2; }
        }
      }
      if (progress) continue;
      var linkKeys = editOrder(Array.from(links), linkKeyCmp);
      for (var li = 0; li < linkKeys.length && !progress; li++) {
        var parts = linkKeys[li].split("-"), la = +parts[0], lb2 = +parts[1];
        if (!runCells.has(la) && !runCells.has(lb2) && !adjCells.has(la) && !adjCells.has(lb2)) continue;
        var l2 = new Set(links); l2.delete(linkKeys[li]);
        var rl = C(givens, givenByNum, l2);
        if (rl.count !== 1 || rl.capped || rl.aborted) continue;
        var keepL = links;
        links = l2;
        if (longestBad().worst < lb.worst) progress = true;
        else links = keepL;
      }
      if (!progress) break;
    }
  }

  // Stage C: spread repair by given swap.
  if (p.diff !== "easy") {
    for (var sround = 0; sround < 6; sround++) {
      var probe = { cells: p.cells, N: p.N, givens: givens, givenByNum: givenByNum, links: links, solByNum: p.solByNum, side: p.side, diff: p.diff };
      if (gateSpreadOk(gateBuildModel(probe))) break;
      stats.spreadRounds++;
      var vals = Array.from(givenByNum.keys()).sort(function (a, b) { return a - b; });
      var thirds = [0, 0, 0];
      vals.forEach(function (v) { thirds[Math.min(2, Math.floor((v - 1) * 3 / p.N))]++; });
      var deficient = -1;
      for (var ti = 0; ti < 3; ti++) if (thirds[ti] < 2) { deficient = ti; break; }
      var adds = [];
      if (deficient >= 0) {
        for (var av = 1; av <= p.N; av++) {
          if (Math.min(2, Math.floor((av - 1) * 3 / p.N)) === deficient && !givenByNum.has(av)) adds.push(av);
        }
      }
      var rems = [];
      for (var rvi = 0; rvi < vals.length; rvi++) {
        var rv0 = vals[rvi];
        if (rv0 === 1 || rv0 === p.N) continue;
        var tt = Math.min(2, Math.floor((rv0 - 1) * 3 / p.N));
        if (thirds[tt] > 2 || rv0 <= 6 || rv0 >= p.N - 5) rems.push(rv0);
      }
      if (rng) { adds = detShuffled(adds, rng); rems = detShuffled(rems, rng); }
      var sProgress = false;
      swapLoop:
      for (var rj = 0; rj < rems.length; rj++) {
        var addList = adds.length ? adds : [null];
        for (var aj = 0; aj < addList.length; aj++) {
          var rv = rems[rj], av2 = addList[aj];
          var g4 = new Map(givens), gb4 = new Map(givenByNum);
          g4.delete(givenByNum.get(rv)); gb4.delete(rv);
          if (av2 !== null) { g4.set(p.solByNum[av2], av2); gb4.set(av2, p.solByNum[av2]); }
          if (!P(g4, gb4, links)) continue;
          var probe2 = { cells: p.cells, N: p.N, givens: g4, givenByNum: gb4, links: links, solByNum: p.solByNum, side: p.side, diff: p.diff };
          var thirds2 = [0, 0, 0];
          gb4.forEach(function (cell, v) { thirds2[Math.min(2, Math.floor((v - 1) * 3 / p.N))]++; });
          var thirdsOk = thirds2[0] >= 2 && thirds2[1] >= 2 && thirds2[2] >= 2;
          if (gateSpreadOk(gateBuildModel(probe2)) || thirdsOk) {
            if (av2 !== null) stats.addedGivens++;
            givens = g4; givenByNum = gb4; sProgress = true;
            break swapLoop;
          }
        }
      }
      if (!sProgress) break;
    }
  }

  // Stage A2: re-minimize links if stages B/C added any given.
  if (stats.addedGivens > 0) {
    links.forEach(function (key) { dirtyLinks.add(key); });
    minimizeLinks();
  }

  // Stage A3: retest dirty links at the higher cap.
  var dirty = editOrder(Array.from(dirtyLinks), linkKeyCmp);
  for (var di = 0; di < dirty.length; di++) {
    var dkey = dirty[di];
    if (!links.has(dkey)) continue;
    var dl = new Set(links); dl.delete(dkey);
    var dr = C(givens, givenByNum, dl, V2_A3_CAP);
    if (dr.count === 1 && !dr.capped && !dr.aborted) { links = dl; stats.removedLinks++; }
  }

  // Stage D: constrained given minimization (one pass).
  var okAfter = function (g, gb, l) {
    if (limit !== null) {
      var runs = gate6Runs(p, g, gb, l);
      for (var i = 0; i < runs.length; i++) if (runs[i].length >= limit) return false;
    }
    if (p.diff !== "easy") {
      var probe = { cells: p.cells, N: p.N, givens: g, givenByNum: gb, links: l, solByNum: p.solByNum, side: p.side, diff: p.diff };
      if (!gateSpreadOk(gateBuildModel(probe))) return false;
    }
    return true;
  };
  var dVals = editOrder(Array.from(givenByNum.keys()), numCmp);
  for (var dvi = 0; dvi < dVals.length; dvi++) {
    var dv = dVals[dvi];
    if (dv === 1 || dv === p.N) continue;
    var dCell = givenByNum.get(dv);
    var dg = new Map(givens), dgb = new Map(givenByNum);
    dg.delete(dCell); dgb.delete(dv);
    var dRes = C(dg, dgb, links);
    if (dRes.count === 1 && !dRes.capped && !dRes.aborted && okAfter(dg, dgb, links)) {
      givens = dg; givenByNum = dgb; stats.removedGivens++;
    }
  }

  var out = { cells: p.cells, N: p.N, solution: p.solution, solByNum: p.solByNum, givens: givens, givenByNum: givenByNum, links: links, side: p.side, diff: p.diff, fallback: !!p.fallback, seed32: p.seed32, version: 2 };
  // Gate 4 "by construction" holds only for links whose removal
  // proof COMPLETED (count 1 -> removed; count >= 2 -> proven
  // load-bearing). A link whose every removal proof capped out
  // is unproven: the board may still be dealt as best effort,
  // but it must not be reported as gate-4-passing.
  var gate4Proven = true;
  dirtyLinks.forEach(function (key) { if (links.has(key)) gate4Proven = false; });
  return { puzzle: out, verdict: v2CheapVerdict(out), stats: stats, gate4Proven: gate4Proven };
}

// Path-only gate-6 run: endpoints given, no other clues. A lower
// bound on the run of any carve of this path (clues only shrink
// legal-candidate sets, which can only force more steps).
function v2PathOnlyRun(cells, path, diff) {
  var N = cells.length;
  var limit = gate6Limit(N, diff);
  if (limit === null) return 0;
  var givens = new Map(), givenByNum = new Map();
  var solByNum = new Array(N + 1);
  path.forEach(function (cell, i) { solByNum[i + 1] = cell; });
  givens.set(path[0], 1); givenByNum.set(1, path[0]);
  givens.set(path[N - 1], N); givenByNum.set(N, path[N - 1]);
  var probe = { cells: cells, N: N, givens: givens, givenByNum: givenByNum, links: new Set(), solByNum: solByNum, side: 0, diff: diff };
  return gate6LongestRun(gateBuildModel(probe), solByNum);
}

// The v2 candidate search over one stream. With a budget, returns
// null when the budget fires (the seed is rejected, never altered);
// a completed run returns exactly the unlimited run's board: the
// first all-gates board in stream order, else the best-effort
// board (fewest failed cheap gates, then shortest run, then
// earliest). Post-processing never reads the budget - its edit
// caps are deterministic node caps - so it cannot make the result
// budget-dependent.
function generateV2Board(side, diffKey, streamSeed, budget, options) {
  var randomised = !!(options && options.randomised);
  budget = budget || unlimitedBudget();
  var rng = makeSeededRNG(streamSeed);
  var cells = buildGrid(side);
  var N = cells.length;
  var limit = gate6Limit(N, diffKey);
  var best = null;
  for (var a = 0; a < V2_MAX_PATHS; a++) {
    if (budget.isStopped()) return null;
    var path = randomised ? randomisedSeededHamiltonianPath(cells, rng, budget)
      : seededHamiltonianPath(cells, rng, budget);
    if (!path) { if (budget.isStopped()) return null; continue; }
    if (limit !== null && v2PathOnlyRun(cells, path, diffKey) >= limit - 1) continue;
    var raw = carveAndProveSeeded(cells, path, side, diffKey, rng, false, budget,
      randomised ? { randomRepairLinks: true } : null);
    if (!raw) { if (budget.isStopped()) return null; continue; }
    var res = randomised ? v2PostProcess(raw, rng) : v2PostProcess(raw);
    if (budget.isStopped()) return null;
    if (res.verdict.pass && res.gate4Proven) return res.puzzle;
    var failed = (res.verdict.gate2 ? 0 : 1) + (res.verdict.gate3 ? 0 : 1) + (res.verdict.gate6 ? 0 : 1) + (res.gate4Proven ? 0 : 1);
    if (!best || failed < best.failed || (failed === best.failed && res.verdict.longestRun < best.run)) {
      best = { puzzle: res.puzzle, failed: failed, run: res.verdict.longestRun };
    }
  }
  return best ? best.puzzle : null;
}


// New-generation boards through the v2 pipeline: randomised paths,
// random repair links, shuffled post-process edits. These boards
// exist only as stored records. They carry no share-code version
// and no seed32 identity, because a v2 code names the LEGACY board
// for its seed — stamping one of these v2 would hand the player a
// code that opens a different puzzle. The generator seed rides
// along as provenance for whoever builds the pool record, and the
// record's own version-4 code is the player's identity for it.
function generateRandomisedBoard(side, diffKey, generatorSeed32, budget) {
  var p = generateV2Board(side, diffKey, freeStreamSeed(generatorSeed32 >>> 0), budget,
    { randomised: true });
  if (!p) return null;
  delete p.version;
  delete p.seed32;
  p.generator = "randomised-v2";
  p.generatorSeed32 = generatorSeed32 >>> 0;
  p.storedRecordOnly = true;
  return p;
}

// generateSeededV2: the unlimited v2 pipeline for a free-play
// seed - a v2 code's board is a pure function of the code.
function generateSeededV2(side, diffKey, seed32) {
  var p = generateV2Board(side, diffKey, freeStreamSeed(seed32), null);
  if (p) { p.seed32 = seed32 >>> 0; return p; }
  // No carve succeeded in the path budget (essentially
  // unreachable): serve the v1 chain's board for this seed,
  // stamped v2 only in identity - it is still solver-proven.
  var fb = generateSeededChain(side, diffKey, freeStreamSeed(seed32), null, seed32 >>> 0);
  if (fb) fb.version = 2;
  return fb;
}
function generateSeededV2Attempt(side, diffKey, seed32, budgetSeconds) {
  var p = generateV2Board(side, diffKey, freeStreamSeed(seed32), makeBudget(budgetSeconds || 20));
  if (p) p.seed32 = seed32 >>> 0;
  return p;
}
// Dealing a NEW v2 board: budgeted attempts over drawn seeds -
// every dealt board passes the gates unless the whole draw
// exhausts, in which case the best-effort board from a completed
// attempt is dealt (still proven unique, still v2-processed).
// The deal is serve-path tagged (SPEC decision 7): "generator" for
// a gate-passing board, "best-effort" for the held board.
//
// FALLBACK REMOVAL (2026-12-05): the old final rung dealt the last
// seed through the UNLIMITED chain, whose terminal outcome can be
// the floor board (endpoints-only givens + every path edge linked,
// fallback+unranked) — the degenerate board in the 2026-12-05
// screenshots. That board is no longer a servable deal outcome: the
// deal runs a second round of budgeted attempts over FRESH seeds,
// then deals the held best-effort board, and if no attempt ever
// completed it returns null — the caller surfaces the designed
// failure state and the player retries, rather than being served
// a fake board. generateSeededV2 itself is untouched: a share
// code's board stays a pure function of its seed.
function dealSeededV2(side, diffKey, drawSeed) {
  var fallback = null;
  for (var round = 0; round < 2; round++) {
    for (var i = 0; i < 6; i++) {
      var seed = drawSeed() >>> 0;
      var p = generateSeededV2Attempt(side, diffKey, seed, 20);
      if (!p) continue;
      if (p.fallback && p.unranked) continue; // the floor: never a deal
      if (v2CheapVerdict(p).pass) { p.servePath = "generator"; return p; }
      if (!fallback) fallback = p;
    }
  }
  if (fallback) { fallback.servePath = "best-effort"; return fallback; }
  return null;
}

// The Daily Race from the cutover day: v2 pipeline over the
// deterministic candidate stream of the day number (the same
// SplitMix64 stream seed as v1; the search inside is v2's).
function generateDailyV2(day) {
  var p = generateV2Board(DAILY_SIDE, DAILY_DIFF, dailySeed(day), null);
  if (p) return p;
  var fb = generateSeededChain(DAILY_SIDE, DAILY_DIFF, dailySeed(day), null, null);
  if (fb) fb.version = 2;
  return fb;
}

/* ============ Share-link board codes (format v1) ============ */
// 40-bit payload: version 3 | mode 1 | side 2 | difficulty 2 |
// seed/day 32, as 8 Crockford Base32 digits + a GF(32) weighted-sum
// check character (SPEC §2.3, checksum corrected in place
// 2026-11-30). Encoding is strict (one canonical lowercase form
// for URLs); decoding is liberal (case, hyphens, whitespace, O/I/L
// aliases). FREE_SALT domain-separates free-play stream seeds from
// the daily's seed space.
var BOARD_CODE_VERSION = 4; // max KNOWN version (v1 frozen, v2 deals, v3 pool dailies, v4 stored pool boards)
var BOARD_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
var FREE_SALT = 0x5369787761797342n; // "SixwaysB"
var BOARD_DIFF_KEYS = ["easy", "medium", "hard", "expert"];
function freeStreamSeed(seed32) {
  var rng = makeSeededRNG(BigInt(seed32 >>> 0) ^ FREE_SALT);
  return rng.next();
}
// generateSeeded(side, diffKey, seed32): the unlimited chain for a
// free-play seed — a code's board is a pure function of the code.
function generateSeeded(side, diffKey, seed32) {
  return generateSeededChain(side, diffKey, freeStreamSeed(seed32), null, seed32 >>> 0);
}
// One budgeted attempt at a seed: returns the seed's board if the
// whole chain proved inside the budget, else null (seed rejected).
function generateSeededAttempt(side, diffKey, seed32, budgetSeconds) {
  return generateSeededChain(side, diffKey, freeStreamSeed(seed32), makeBudget(budgetSeconds || 20), seed32 >>> 0);
}
// Dealing a NEW board (§3.2): draw seeds from drawSeed() (a CSPRNG
// source supplied by the caller) and run each under the budget
// discipline; a seed whose budget fires is discarded entirely. If
// all 3 budgeted seeds are rejected, the last seed is dealt anyway
// through the unlimited chain — correctness over speed, once,
// rather than a board whose code lies.
function dealSeeded(side, diffKey, drawSeed) {
  var gateFallback = null;
  // Gate acceptance (gates 2/3/4/6, 2026-12-04): drawn seeds are
  // tried under the same 20 s budget discipline; a seed whose
  // board is proven unique but fails the gates is rejected as a
  // DEAL (its board remains exactly what its code names —
  // generateSeeded is untouched) and the first such board is held
  // as the fallback. A bundled-path carve (p.fallback, proven
  // unique) deals immediately, as before.
  // FALLBACK REMOVAL (2026-12-05, same ruling as dealSeededV2):
  // the chain's FLOOR board (fallback+unranked) is never a deal,
  // and the old unlimited-chain final rung is gone — after two
  // rounds of budgeted attempts the held proven board deals
  // (serve-path "best-effort"), and if no attempt ever completed
  // the deal returns null for the caller's failure state.
  for (var i = 0; i < 12; i++) {
    var seed = drawSeed() >>> 0;
    var p = generateSeededAttempt(side, diffKey, seed, 20);
    if (!p) continue;
    if (p.fallback && p.unranked) continue; // the floor: never a deal
    if (p.fallback) { p.servePath = "best-effort"; return p; }
    if (evaluateGates(p, Date.now() + 30000).pass) { p.servePath = "generator"; return p; }
    if (!gateFallback) gateFallback = p;
  }
  if (gateFallback) { gateFallback.servePath = "best-effort"; return gateFallback; }
  return null;
}
// Check character over GF(32): the field GF(2)[x]/(x^5+x^2+1), in
// which a digit value 0..31 IS a field element — addition is XOR,
// multiplication is gf32Mul below. check = digits[0]*x^1 XOR
// digits[1]*x^2 XOR ... XOR digits[7]*x^8. The weights x^1..x^8 are
// distinct and nonzero, so the check detects EVERY single-character
// substitution and EVERY transposition of two different characters
// anywhere in the code: a substitution at position i shifts the
// check by delta*w_i, a transposition by delta*(w_i XOR w_j) (or,
// against the check character itself, leaves equality only if
// w_i = 1) — all nonzero because a field has no zero divisors
// (SPEC §2.3 proof sketch). The original mod-31 positional sum was
// blind to 0<->Z payload swaps (delta 31 === 0 mod 31); replaced in
// place 2026-11-30 under the maintainer's ruling, before any link
// circulated — format, payload and version bits unchanged.
function gf32Mul(a, b) {
  var p = 0;
  while (b) {
    if (b & 1) p ^= a;
    a <<= 1;
    if (a & 32) a ^= 37; // reduce mod x^5 + x^2 + 1
    b >>= 1;
  }
  return p;
}
function boardCodeChecksum(digits) {
  var check = 0, w = 2; // weights x^1, x^2, ..., x^8
  for (var i = 0; i < 8; i++) {
    check ^= gf32Mul(digits[i], w);
    w = gf32Mul(w, 2);
  }
  return check;
}
function encodeBoardCode(fields) {
  var modeBit = fields.mode === "daily" ? 1 : 0;
  var sideCode = fields.side - 4;
  var diffCode = BOARD_DIFF_KEYS.indexOf(fields.diffKey);
  if (sideCode < 0 || sideCode > 2 || diffCode < 0) return null;
  var version = fields.version != null ? fields.version : 1;
  // v4 free: the field is the pool index within side+diffKey's cell
  // (stored board, no seed). Older clients read v4 as
  // future-version rather than opening a wrong board.
  if (!modeBit && version === 4 && (!Number.isInteger(fields.poolIndex) || fields.poolIndex < 0 || fields.poolIndex > 4294967295)) return null;
  if (modeBit && version === 4) return null;
  var field = modeBit ? (fields.day + 4096) : version === 4 ? fields.poolIndex : (fields.seed32 >>> 0);
  if (modeBit && (!Number.isInteger(fields.day) || field < 0 || field > 8191)) return null;
  var P = (((version * 2 + modeBit) * 4 + sideCode) * 4 + diffCode) * 4294967296 + field;
  var digits = [];
  for (var i = 7; i >= 0; i--) { digits[i] = P % 32; P = Math.floor(P / 32); }
  var out = "";
  for (var j = 0; j < 8; j++) out += BOARD_CODE_ALPHABET[digits[j]];
  out += BOARD_CODE_ALPHABET[boardCodeChecksum(digits)];
  return out.toLowerCase();
}
function formatBoardCode(code) {
  var c = String(code).toUpperCase();
  return c.slice(0, 3) + "-" + c.slice(3, 6) + "-" + c.slice(6, 9);
}
function decodeBoardCode(input) {
  if (typeof input !== "string") return { ok: false, reason: "invalid" };
  var norm = input.replace(/[\s-]/g, "").toUpperCase()
    .replace(/O/g, "0").replace(/[IL]/g, "1");
  if (norm.length !== 9) return { ok: false, reason: "invalid" };
  var values = [];
  for (var i = 0; i < 9; i++) {
    var v = BOARD_CODE_ALPHABET.indexOf(norm[i]);
    if (v < 0) return { ok: false, reason: "invalid" };
    values.push(v);
  }
  if (boardCodeChecksum(values.slice(0, 8)) !== values[8]) return { ok: false, reason: "invalid" };
  var P = 0;
  for (var j = 0; j < 8; j++) P = P * 32 + values[j];
  var field = P % 4294967296;
  var rest = Math.floor(P / 4294967296);
  var diffCode = rest % 4; rest = Math.floor(rest / 4);
  var sideCode = rest % 4; rest = Math.floor(rest / 4);
  var modeBit = rest % 2;
  var version = Math.floor(rest / 2);
  if (version === 0) return { ok: false, reason: "invalid" };
  if (version > BOARD_CODE_VERSION) return { ok: false, reason: "future-version" };
  // Version 3 is defined ONLY for pool dailies (SPEC §3): no free
  // generation carries it, no shipped encoder can mint it, so a
  // free code stamped 3 names a generation that does not exist —
  // report it as future-version rather than silently dealing the
  // v1 board under a v3 label.
  if (modeBit === 0 && version === 3) return { ok: false, reason: "future-version" };
  if (modeBit === 1 && version === 4) return { ok: false, reason: "future-version" };
  if (sideCode === 3) return { ok: false, reason: "invalid" };
  if (modeBit === 1) {
    if (field >= 8192) return { ok: false, reason: "invalid" };
    // A daily's side/difficulty bits are carried but fixed
    // (4/medium, §2.1): the returned code is the CANONICAL
    // re-encode with those parameters, so a hand-crafted alias
    // carrying other bits still names — and rewrites to — the
    // one canonical code for the day.
    var day = field - 4096;
    // A daily's canonical version is a function of its day (the
    // cutovers), whatever version bits a hand-crafted alias carries.
    var dayVersion = dailyVersionForDay(day);
    return { ok: true, version: dayVersion, mode: "daily", side: 4,
      diffKey: "medium", day: day,
      code: encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: day, version: dayVersion }) };
  }
  if (version === 4) return { ok: true, version: 4, mode: "free", side: sideCode + 4,
    diffKey: BOARD_DIFF_KEYS[diffCode], poolIndex: field, seed32: null,
    code: encodeBoardCode({ mode: "free", side: sideCode + 4, diffKey: BOARD_DIFF_KEYS[diffCode], poolIndex: field, version: 4 }) };
  return { ok: true, version: version, mode: "free", side: sideCode + 4,
    diffKey: BOARD_DIFF_KEYS[diffCode], seed32: field,
    code: encodeBoardCode({ mode: "free", side: sideCode + 4, diffKey: BOARD_DIFF_KEYS[diffCode], seed32: field, version: version }) };
}

/* The share code for a free-play puzzle, minted from IDENTITY only.
   This is the one place codes come from, because the page used to
   mint version-4 codes from the played difficulty plus the pool
   index — correct only while a board's label happened to match its
   identity cell, and a code for the WRONG cell the moment a
   recalibration separated them (the recipient would open a
   different board, or none). A stored board's code now reads the
   difficulty out of poolCell, and a board with no poolCell gets no
   code at all rather than a guessed one. Seeded boards keep using
   seedDiff (the origin difficulty the seed regenerates under). */
function freeBoardCode(puzzle) {
  if (!puzzle) return null;
  if (puzzle.version === 4) {
    var m = /^([456])-(easy|medium|hard|expert)$/.exec(puzzle.poolCell || "");
    if (!m || puzzle.poolIndex == null) return null;
    return encodeBoardCode({ mode: "free", side: +m[1], diffKey: m[2], poolIndex: puzzle.poolIndex, version: 4 });
  }
  if (puzzle.seed32 == null) return null;
  return encodeBoardCode({ mode: "free", side: puzzle.side, diffKey: puzzle.seedDiff || puzzle.diff,
    seed32: puzzle.seed32, version: puzzle.version != null ? puzzle.version : 1 });
}

/* ============ Phase 2: daily history (DailyRacePolicy) ============ */
// Pure port of DailyRacePolicy's recording rules: write-once per
// day, streaks frozen onto each result at recording time, backfilled
// days mint nothing. History shape:
// { results: {day: {day, elapsed, score, hintsUsed, streak}},
//   currentStreak, lastCompletedDay, totalCompleted, bestTime }
function emptyDailyHistory() {
  return { results: {}, currentStreak: 0, lastCompletedDay: null, totalCompleted: 0, bestTime: null };
}
function streakEndingAt(day, results) {
  var streak = 0, d = day;
  while (results[d] != null) { streak++; d--; }
  return streak;
}
function recordingDaily(history, result) {
  if (history.results[result.day] != null) return history;
  var h = { results: Object.assign({}, history.results),
            currentStreak: history.currentStreak,
            lastCompletedDay: history.lastCompletedDay,
            totalCompleted: history.totalCompleted,
            bestTime: history.bestTime };
  var stamped = { day: result.day, elapsed: result.elapsed, score: result.score,
                  hintsUsed: result.hintsUsed, streak: 0 };
  h.results[result.day] = stamped;
  stamped.streak = streakEndingAt(result.day, h.results);
  h.lastCompletedDay = h.lastCompletedDay == null
    ? result.day : Math.max(h.lastCompletedDay, result.day);
  // The live streak is read back off the results map, never
  // incremented blind. Incrementing assumed the map behind the
  // frontier couldn't change, but a share link backfills it:
  // finish day 10, backfill 9, finish 11, and the old fold
  // stamped 11's share line with 3 while currentStreak said 2
  // (21 Dec 2026 sweep). Frozen per-result stamps stay frozen —
  // day 10 still says what it earned on the day — and a backfill
  // still mints no total or best time below. Only the live
  // counter tells the truth about the run that exists now.
  h.currentStreak = streakEndingAt(h.lastCompletedDay, h.results);
  var backfilled = history.lastCompletedDay != null && result.day < history.lastCompletedDay;
  if (!backfilled) {
    h.totalCompleted += 1;
    h.bestTime = h.bestTime == null ? result.elapsed : Math.min(h.bestTime, result.elapsed);
  }
  return h;
}
function effectiveStreak(history, today) {
  if (history.lastCompletedDay == null || history.lastCompletedDay < today - 1) return 0;
  return history.currentStreak;
}

/* ============ Phase 2: scoring (ScoreStore) ============ */
// Ruled 2026-11-19 and mirrored exactly: par by size x difficulty,
// hint -150, charged mistake -25, +2 per second under the par time
// capped at +25% of par, no penalty past par, floor 0.
var PAR_TABLE = {
  36: { easy: 600, medium: 1000, hard: 1400, expert: 1800 },
  60: { easy: 1000, medium: 1700, hard: 2400, expert: 3000 },
  90: { easy: 1500, medium: 2500, hard: 3500, expert: 4500 }
};
var HINT_COST = 150, MISTAKE_COST = 25;
function parFor(count, diffKey) {
  var row = PAR_TABLE[count];
  return row && row[diffKey] != null ? row[diffKey] : 1000;
}
function parTimeFor(count, diffKey) { return parFor(count, diffKey) * 0.24; }
function computeScore(count, diffKey, hints, mistakes, elapsed) {
  var par = parFor(count, diffKey);
  var parTime = parTimeFor(count, diffKey);
  var score = par - HINT_COST * hints - MISTAKE_COST * mistakes;
  if (elapsed < parTime) {
    var bonus = Math.trunc(parTime - elapsed) * 2;
    score += Math.min(Math.floor(par / 4), bonus);
  }
  return Math.max(0, score);
}
// The app's conflict rule (GameSession.conflicts): consecutive
// placed numbers that are not neighbours, and link endpoints whose
// values are not consecutive. values: array of number per cell id,
// 0 when empty (givens included). Returns a Set of cell ids.
function conflictCells(cells, values, links) {
  var bad = new Set();
  var N = cells.length;
  var cellOfNum = new Array(N + 1).fill(-1);
  for (var i = 0; i < N; i++) if (values[i] !== 0) cellOfNum[values[i]] = i;
  for (var n = 1; n < N; n++) {
    var a = cellOfNum[n], b = cellOfNum[n + 1];
    if (a >= 0 && b >= 0 && cells[a].nbrs.indexOf(b) === -1) { bad.add(a); bad.add(b); }
  }
  links.forEach(function (ek) {
    var parts = ek.split("-"), x = +parts[0], y = +parts[1];
    var va = values[x], vb = values[y];
    if (va !== 0 && vb !== 0 && Math.abs(va - vb) !== 1) { bad.add(x); bad.add(y); }
  });
  return bad;
}

/* Free Play aids: glow and conflict display are player
   settings with per-difficulty defaults that match the shipped
   board. Daily keeps the Medium defaults so every player sees the
   same aids. Scoring never reads these flags — a charged mistake
   is a conflicting non-hint placement, whether or not conflicts
   are drawn (ruling 2026-12-28: the 25-point mistake
   charge applies even when conflicts are hidden). */
var AID_DIFFS = ["easy", "medium", "hard", "expert"];
var AID_DEFAULTS = {
  easy: { glow: true, conflicts: true },
  medium: { glow: true, conflicts: true },
  hard: { glow: false, conflicts: true },
  expert: { glow: false, conflicts: false }
};
var DAILY_AIDS = { glow: true, conflicts: true };
var GUIDE_AIDS = { glow: true, conflicts: true };

function defaultAidsForDiff(diff) {
  var d = AID_DEFAULTS[diff] || AID_DEFAULTS.medium;
  return { glow: !!d.glow, conflicts: !!d.conflicts };
}
function dailyAids() {
  return { glow: !!DAILY_AIDS.glow, conflicts: !!DAILY_AIDS.conflicts };
}
function cloneAids(a) {
  return { glow: !!(a && a.glow), conflicts: !!(a && a.conflicts) };
}
function parseAidStore(raw) {
  var out = {};
  AID_DIFFS.forEach(function (d) { out[d] = defaultAidsForDiff(d); });
  if (raw == null || raw === "") return out;
  var parsed;
  try { parsed = typeof raw === "string" ? JSON.parse(raw) : raw; }
  catch (e) { return out; }
  if (!parsed || typeof parsed !== "object") return out;
  AID_DIFFS.forEach(function (d) {
    var row = parsed[d];
    if (!row || typeof row !== "object") return;
    if (typeof row.glow === "boolean") out[d].glow = row.glow;
    if (typeof row.conflicts === "boolean") out[d].conflicts = row.conflicts;
  });
  return out;
}
function serializeAidStore(store) {
  return JSON.stringify(parseAidStore(store));
}
function resolveAids(opts) {
  opts = opts || {};
  if (opts.mode === "daily") return dailyAids();
  if (opts.guideActive) return cloneAids(GUIDE_AIDS);
  var diff = opts.diff || "medium";
  var store = parseAidStore(opts.store);
  return cloneAids(store[diff] || defaultAidsForDiff(diff));
}
function shouldChargeMistake(isHint, cellInConflict) {
  return !isHint && !!cellInConflict;
}
function shouldChargeDrawStroke(anyPlacedCellInConflict) {
  return !!anyPlacedCellInConflict;
}

/* ============ Module export (browser global + CommonJS) ============ */
var SixwaysCore = {
  DIRS: DIRS,
  edgeKey: edgeKey,
  buildGrid: buildGrid,
  makeBudget: makeBudget,
  unlimitedBudget: unlimitedBudget,
  hamiltonianPath: hamiltonianPath,
  makeSolver: makeSolver,
  DIFFS: DIFFS,
  shuffle: shuffle,
  BUNDLED_PATHS: BUNDLED_PATHS,
  bundledPath: bundledPath,
  fallbackFromPath: fallbackFromPath,
  buildFallbackPuzzle: buildFallbackPuzzle,
  generate: generate,
  makeSeededRNG: makeSeededRNG,
  detNextBelow: detNextBelow,
  detUnitDouble: detUnitDouble,
  detShuffled: detShuffled,
  seededHamiltonianPath: seededHamiltonianPath,
  BACKBITE_STEPS_PER_CELL: BACKBITE_STEPS_PER_CELL,
  randomisePathBackbite: randomisePathBackbite,
  randomisedSeededHamiltonianPath: randomisedSeededHamiltonianPath,
  addRepairLink: addRepairLink,
  generateRandomisedBoard: generateRandomisedBoard,
  carveAndProveSeeded: carveAndProveSeeded,
  dailySeed: dailySeed,
  dayNumberFor: dayNumberFor,
  generateDaily: generateDaily,
  generateSeededChain: generateSeededChain,
  freeStreamSeed: freeStreamSeed,
  generateSeeded: generateSeeded,
  generateSeededAttempt: generateSeededAttempt,
  dealSeeded: dealSeeded,
  gateBuildModel: gateBuildModel,
  gateLegalCells: gateLegalCells,
  gateForcedCount: gateForcedCount,
  gateSpreadOk: gateSpreadOk,
  gate6Walk: gate6Walk,
  gate6LongestRun: gate6LongestRun,
  gate6Limit: gate6Limit,
  gateLinksOk: gateLinksOk,
  evaluateGates: evaluateGates,
  gate6Runs: gate6Runs,
  v2CheapVerdict: v2CheapVerdict,
  v2PostProcess: v2PostProcess,
  v2PathOnlyRun: v2PathOnlyRun,
  generateV2Board: generateV2Board,
  generateSeededV2: generateSeededV2,
  generateSeededV2Attempt: generateSeededV2Attempt,
  dealSeededV2: dealSeededV2,
  generateDailyV2: generateDailyV2,
  DAILY_V2_CUTOVER_DAY: DAILY_V2_CUTOVER_DAY,
  DAILY_POOL_CUTOVER_DAY: DAILY_POOL_CUTOVER_DAY,
  DAILY_POOL_LAST_DAY: DAILY_POOL_LAST_DAY,
  setDailyPool: setDailyPool,
  dailyPoolRecord: dailyPoolRecord,
  boardFromDailyPoolRecord: boardFromDailyPoolRecord,
  dailyVersionForDay: dailyVersionForDay,
  setFreePool: setFreePool,
  freePoolLoaded: freePoolLoaded,
  freePoolCount: freePoolCount,
  freePoolRecord: freePoolRecord,
  freePoolRecordById: freePoolRecordById,
  freePoolRecordBySeed: freePoolRecordBySeed,
  freePoolDealableRecords: freePoolDealableRecords,
  freePoolEligibleRecords: freePoolEligibleRecords,
  freePoolNearestDiff: freePoolNearestDiff,
  freePoolRecordForCode: freePoolRecordForCode,
  freeBoardCode: freeBoardCode,
  boardFromFreePoolRecord: boardFromFreePoolRecord,
  BOARD_CODE_VERSION: BOARD_CODE_VERSION,
  BOARD_CODE_ALPHABET: BOARD_CODE_ALPHABET,
  FREE_SALT: FREE_SALT,
  gf32Mul: gf32Mul,
  boardCodeChecksum: boardCodeChecksum,
  encodeBoardCode: encodeBoardCode,
  formatBoardCode: formatBoardCode,
  decodeBoardCode: decodeBoardCode,
  emptyDailyHistory: emptyDailyHistory,
  streakEndingAt: streakEndingAt,
  recordingDaily: recordingDaily,
  effectiveStreak: effectiveStreak,
  PAR_TABLE: PAR_TABLE,
  parFor: parFor,
  parTimeFor: parTimeFor,
  computeScore: computeScore,
  conflictCells: conflictCells,
  AID_DIFFS: AID_DIFFS,
  AID_DEFAULTS: AID_DEFAULTS,
  DAILY_AIDS: DAILY_AIDS,
  GUIDE_AIDS: GUIDE_AIDS,
  defaultAidsForDiff: defaultAidsForDiff,
  dailyAids: dailyAids,
  parseAidStore: parseAidStore,
  serializeAidStore: serializeAidStore,
  resolveAids: resolveAids,
  shouldChargeMistake: shouldChargeMistake,
  shouldChargeDrawStroke: shouldChargeDrawStroke
};
if (typeof module !== "undefined" && module.exports) module.exports = SixwaysCore;
