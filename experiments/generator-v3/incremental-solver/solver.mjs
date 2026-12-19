/**
 * Incremental / propagating uniqueness solver for the generator-v3
 * Stage 2 experiment.
 *
 * Copied from play/sixways-core.js makeSolver, then extended:
 * - canPlace, connectedOK, pruneOK, candidate generation and
 *   Warnsdorff order are the core solver's, so a finished exhaustive
 *   count is the same uniqueness question the core answers.
 * - Added: all-pairs grid distance, used only as a sound prune
 *   (a candidate that cannot reach a remaining given in the leftover
 *   steps is impossible).
 * - Added: a solution cache reused when clues are added. Two cached
 *   solutions that still satisfy the new clues prove count >= 2
 *   without a recount. Carve only adds clues, so this is sound.
 * - Added: when exhaustive search hits the node cap with fewer than
 *   two solutions, a deterministic restart finder tries to FIND two
 *   solutions. Finding two is a sound count>=2. Failing to find them
 *   stays "capped / unproven", never a uniqueness proof.
 *
 * The finder and the cache can change which alternative solution the
 * v2 repair loop sees, and a finished exhaustive search can return a
 * different first/second pair than the core solver because of the
 * distance prune and the second Warnsdorff-high ordering. Boards are
 * therefore not v2-bit-identical.
 */

function edgeEnds(ek) {
  const parts = ek.split("-");
  return [+parts[0], +parts[1]];
}

function hashClues(givens, links) {
  let h = 2166136261 >>> 0;
  const g = [...givens.entries()].sort((a, b) => a[0] - b[0]);
  for (const [cell, num] of g) {
    h ^= (cell + 1) * 16777619;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= num + 1;
    h = Math.imul(h, 16777619) >>> 0;
  }
  const ls = [...links].sort();
  for (const ek of ls) {
    for (let i = 0; i < ek.length; i++) {
      h ^= ek.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h >>> 0;
}

function splitmix32(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x9e3779b9) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
}

export function makeIncSolver(cells) {
  const N = cells.length;
  const nbrs = new Array(N);
  const adj = new Uint8Array(N * N);
  for (let ci = 0; ci < N; ci++) {
    nbrs[ci] = cells[ci].nbrs;
    for (let cj = 0; cj < cells[ci].nbrs.length; cj++) adj[ci * N + cells[ci].nbrs[cj]] = 1;
  }
  const dist = new Uint8Array(N * N);
  dist.fill(255);
  for (let s = 0; s < N; s++) {
    dist[s * N + s] = 0;
    const q = [s];
    for (let qi = 0; qi < q.length; qi++) {
      const c = q[qi];
      const dc = dist[s * N + c];
      for (let j = 0; j < nbrs[c].length; j++) {
        const nb = nbrs[c][j];
        if (dist[s * N + nb] === 255) {
          dist[s * N + nb] = dc + 1;
          q.push(nb);
        }
      }
    }
  }

  const pos = new Int32Array(N + 2);
  const val = new Int32Array(N);
  const givenNumAt = new Int32Array(N);
  const cellOfNum = new Int32Array(N + 2);
  const linkNbrs = Array.from({ length: N }, () => []);
  const seenStamp = new Int32Array(N);
  const floodStack = new Int32Array(N);
  const candScratch = new Array(N + 2);
  const degScratch = new Int32Array(N);
  for (let si = 0; si < N + 2; si++) candScratch[si] = [];
  let seenGen = 0;
  let finalCell = -1;
  let nodes = 0;
  let activeBudget = null;
  let orderMode = 0; // 0 Warnsdorff low, 1 Warnsdorff high, 2 randomized low
  let randNext = null;
  const givenNums = [];

  const stats = {
    solverCalls: 0,
    cacheHits: 0,
    exhaustiveFinishes: 0,
    exhaustiveCaps: 0,
    finderCalls: 0,
    finderHits: 0,
    portfolioSecond: 0,
    nodes: 0,
  };

  let cache = [];
  let cacheLimit = 0;

  function rebuildClues(givens, givenByNum, links) {
    givenNumAt.fill(0);
    givens.forEach((num, cell) => { givenNumAt[cell] = num; });
    cellOfNum.fill(-1);
    givenByNum.forEach((cell, num) => { cellOfNum[num] = cell; });
    finalCell = cellOfNum[N];
    givenNums.length = 0;
    for (let n = 1; n <= N; n++) if (cellOfNum[n] !== -1) givenNums.push(n);
    for (let i = 0; i < N; i++) linkNbrs[i] = [];
    links.forEach((ek) => {
      const [a, b] = edgeEnds(ek);
      linkNbrs[a].push(b);
      linkNbrs[b].push(a);
    });
  }

  function solutionStillValid(sol) {
    for (let n = 1; n <= N; n++) {
      const cell = cellOfNum[n];
      if (cell !== -1 && sol[cell] !== n) return false;
    }
    for (let c = 0; c < N; c++) {
      if (givenNumAt[c] !== 0 && sol[c] !== givenNumAt[c]) return false;
      const ln = linkNbrs[c];
      for (let i = 0; i < ln.length; i++) {
        const p = ln[i];
        if (c < p && Math.abs(sol[c] - sol[p]) !== 1) return false;
      }
    }
    return true;
  }

  function connectedOK() {
    let start = -1, total = 0, i;
    for (i = 0; i < N; i++) if (val[i] === 0) { total++; if (start < 0) start = i; }
    if (total === 0) return true;
    if (seenGen >= 0x7ffffffe) { seenStamp.fill(0); seenGen = 0; }
    seenGen++;
    let sp = 0, count = 0;
    seenStamp[start] = seenGen;
    floodStack[sp++] = start;
    while (sp > 0) {
      const c = floodStack[--sp];
      count++;
      const cn = nbrs[c];
      for (let j = 0; j < cn.length; j++) {
        const nb = cn[j];
        if (seenStamp[nb] !== seenGen && val[nb] === 0) {
          seenStamp[nb] = seenGen;
          floodStack[sp++] = nb;
        }
      }
    }
    return count === total;
  }

  function distOK(num, cell) {
    for (let i = 0; i < givenNums.length; i++) {
      const gn = givenNums[i];
      if (gn <= num) continue;
      const gc = cellOfNum[gn];
      if (dist[cell * N + gc] > gn - num) return false;
    }
    return true;
  }

  function canPlace(num, cell) {
    if (val[cell] !== 0) return false;
    if (givenNumAt[cell] !== 0 && givenNumAt[cell] !== num) return false;
    if (cellOfNum[num] !== -1 && cellOfNum[num] !== cell) return false;
    if (num > 1) {
      const prev = pos[num - 1];
      if (prev < 0 || adj[cell * N + prev] === 0) return false;
    }
    const ln = linkNbrs[cell];
    for (let i = 0; i < ln.length; i++) {
      const v = val[ln[i]];
      if (v !== 0 && Math.abs(v - num) !== 1) return false;
    }
    if (ln.length) {
      let available = 0;
      if (num > 1 && pos[num - 1] === -1) available++;
      if (num < N && pos[num + 1] === -1) available++;
      let emptyLinks = 0;
      for (let li = 0; li < ln.length; li++) if (val[ln[li]] === 0) emptyLinks++;
      if (emptyLinks > available) return false;
    }
    if (ln.length) {
      let okAny = false;
      for (let a = 0; a < ln.length; a++) {
        const w = val[ln[a]];
        if (w !== 0) { okAny = true; break; }
        if (num < N && pos[num + 1] === -1) { okAny = true; break; }
        if (num > 1 && pos[num - 1] === cell) { okAny = true; break; }
      }
      if (!okAny) return false;
    }
    if (!distOK(num, cell)) return false;
    return true;
  }

  function pruneOK(num) {
    const end = pos[num];
    let degOne = 0;
    for (let i = 0; i < N; i++) {
      if (val[i] !== 0) continue;
      let deg = 0;
      const inb = nbrs[i];
      for (let j = 0; j < inb.length; j++) {
        const nb = inb[j];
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

  function search(num, limit, cap, found) {
    if (found.count >= limit || nodes > cap || found.aborted) return;
    if (num > N) {
      found.count++;
      const snap = val.slice();
      if (!found.first) found.first = snap;
      else if (!found.second) found.second = snap;
      return;
    }
    nodes++;
    if (nodes % 512 === 0 && activeBudget && activeBudget.isStopped()) {
      found.aborted = true;
      return;
    }
    const cands = candScratch[num];
    let cn = 0;
    if (cellOfNum[num] !== -1) {
      cands[0] = cellOfNum[num];
      cn = 1;
    } else if (num === 1) {
      for (let i = 0; i < N; i++) if (givenNumAt[i] === 0) cands[cn++] = i;
    } else {
      const pn = nbrs[pos[num - 1]];
      for (let f = 0; f < pn.length; f++) {
        const fcell = pn[f];
        if (val[fcell] === 0) {
          cands[cn++] = fcell;
          let d = 0;
          const fn = nbrs[fcell];
          for (let fj = 0; fj < fn.length; fj++) if (val[fn[fj]] === 0) d++;
          degScratch[fcell] = d;
        }
      }
      cands.length = cn;
      if (orderMode === 1) cands.sort((a, b) => degScratch[b] - degScratch[a]);
      else if (orderMode === 2) {
        const keyed = [];
        for (let i = 0; i < cn; i++) keyed.push({ c: cands[i], d: degScratch[cands[i]], r: randNext() });
        keyed.sort((a, b) => (a.d - b.d) || (a.r - b.r));
        for (let i = 0; i < cn; i++) cands[i] = keyed[i].c;
      } else {
        cands.sort((a, b) => degScratch[a] - degScratch[b]);
      }
    }
    cands.length = cn;
    for (let k = 0; k < cn; k++) {
      const cell = cands[k];
      if (!canPlace(num, cell)) continue;
      val[cell] = num;
      pos[num] = cell;
      if (num === N || (connectedOK() && pruneOK(num))) search(num + 1, limit, cap, found);
      val[cell] = 0;
      pos[num] = -1;
      if (found.count >= limit || nodes > cap || found.aborted) return;
    }
  }

  function exhaustive(limit, cap, budget, mode) {
    nodes = 0;
    activeBudget = budget || null;
    orderMode = mode;
    randNext = null;
    pos.fill(-1);
    val.fill(0);
    const found = { count: 0, first: null, second: null, aborted: false };
    search(1, limit, cap, found);
    return {
      count: found.count,
      capped: nodes > cap,
      aborted: found.aborted,
      first: found.first,
      second: found.second,
      nodes,
    };
  }

  function finder(limit, cap, budget, seed) {
    const next = splitmix32(seed);
    const restarts = N >= 90 ? 16 : 10;
    const per = Math.max(8000, Math.floor(cap / (restarts * 2)));
    const foundSols = [];
    const seen = new Set();
    let used = 0;
    for (let r = 0; r < restarts && foundSols.length < limit; r++) {
      if (budget && budget.isStopped()) break;
      nodes = 0;
      activeBudget = budget || null;
      orderMode = 2;
      randNext = () => next() / 4294967296;
      pos.fill(-1);
      val.fill(0);
      const found = { count: 0, first: null, second: null, aborted: false };
      search(1, 1, per, found);
      used += nodes;
      if (found.aborted) {
        return { count: foundSols.length, capped: true, aborted: true, first: foundSols[0] || null, second: foundSols[1] || null, nodes: used };
      }
      if (found.first) {
        const key = found.first.join(",");
        if (!seen.has(key) && solutionStillValid(found.first)) {
          seen.add(key);
          foundSols.push(found.first);
        }
      }
      if (used > cap) break;
    }
    return {
      count: foundSols.length,
      capped: foundSols.length < limit,
      aborted: false,
      first: foundSols[0] || null,
      second: foundSols[1] || null,
      nodes: used,
    };
  }

  function remember(result, limit) {
    cache = [];
    if (result.first) cache.push(result.first);
    if (result.second && result.count >= 2) cache.push(result.second);
    cacheLimit = result.count >= 2 ? 2 : result.count;
    if (limit < cacheLimit) cacheLimit = result.count;
  }

  return {
    stats,
    setClues(givens, givenByNum, links) {
      rebuildClues(givens, givenByNum, links);
      cache = cache.filter(solutionStillValid);
    },
    count(limit, cap, budget) {
      stats.solverCalls++;
      if (cache.length >= limit && cacheLimit >= limit) {
        stats.cacheHits++;
        return {
          count: limit,
          capped: false,
          aborted: false,
          first: cache[0],
          second: limit >= 2 ? cache[1] : null,
          nodes: 0,
        };
      }

      const primary = exhaustive(limit, cap, budget, 0);
      stats.nodes += primary.nodes;
      if (primary.aborted) return primary;
      if (!primary.capped) {
        stats.exhaustiveFinishes++;
        remember(primary, limit);
        return primary;
      }

      stats.exhaustiveCaps++;
      if (primary.count >= limit) {
        remember(primary, limit);
        return primary;
      }

      // Exhaustive search capped with fewer than two solutions. A
      // uniqueness proof is still missing. The finder may exhibit two
      // solutions (sound count>=2) but may never prove uniqueness.
      // Only carve-sized caps use it; post-process caps stay exhaustive.
      if (limit >= 2 && cap >= 100000) {
        stats.finderCalls++;
        const gmap = new Map();
        for (let c = 0; c < N; c++) if (givenNumAt[c]) gmap.set(c, givenNumAt[c]);
        const lset = new Set();
        for (let a = 0; a < N; a++) {
          for (let i = 0; i < linkNbrs[a].length; i++) {
            const b = linkNbrs[a][i];
            if (a < b) lset.add(a + "-" + b);
          }
        }
        const found = finder(limit, Math.min(cap, N >= 90 ? 100000 : 60000), budget, hashClues(gmap, lset) || 1);
        stats.nodes += found.nodes;
        if (found.aborted) return found;
        if (found.count >= limit) {
          stats.finderHits++;
          remember(found, limit);
          return {
            count: found.count,
            capped: false,
            aborted: false,
            first: found.first,
            second: found.second,
            nodes: primary.nodes + found.nodes,
          };
        }
      }
      return primary;
    },
  };
}

/** Fresh-clue wrapper matching core.makeSolver's count() shape. */
export function countWithIncSolver(engine, givens, givenByNum, links, limit, cap, budget) {
  engine.setClues(givens, givenByNum, links);
  return engine.count(limit, cap, budget);
}
