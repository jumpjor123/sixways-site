# Stage 2 approach A — incremental solver / constraint propagation

Experiment only. **Not merge-ready for production.**
`play/sixways-core.js` was not modified.

This note reports the frozen Stage 2 harness on this VM. Numbers
are measurements, not a promise about another machine.

## What was built

The candidate walk is v2: same SplitMix64 stream, same Hamiltonian
paths, same path-only gate-6 filter, same carve repair shape, same
post-process edits and node caps (`V2_EDIT_CAP = 1200`,
`V2_A3_CAP = 8000`, 48 paths).

The uniqueness counter is new (`solver.mjs`):

- Core `canPlace` / `connectedOK` / `pruneOK` / Warnsdorff order,
  copied from `makeSolver`.
- A sound distance prune: a candidate that cannot reach a remaining
  given in the leftover steps is rejected.
- A solution cache. After a recount, surviving solutions are kept.
  If two cached solutions still satisfy a tighter clue set, the
  solver returns `count >= 2` without searching again. Carve only
  adds clues, so that shortcut is sound. Removing a clue never
  uses a cached uniqueness proof.
- After a carve-sized exhaustive search caps with fewer than two
  solutions, a deterministic restart finder tries to *find* two
  solutions. Two found solutions are a sound `count >= 2`. A miss
  stays capped / unproven. The finder never proves uniqueness.
  Post-process caps stay exhaustive.

`pipeline.mjs` is a copy of Stage 1's `v2-instrumented.mjs` with
`core.makeSolver` replaced by this counter. See `README.md` for
the copied symbols.

`outputKind`: **`v3-seeded`**. A seed still names a board, but the
board is not always today's v2 board.

## Why identity breaks

v2 repair pins a cell where an alternative solution disagrees with
the hidden path. The alternative is whichever solution the counter
returns as `first` / `second`. Three things change that pair:

1. The distance prune can change search order and node counts, so
   a finished exhaustive search can surface a different second
   solution, or finish under a cap that the core solver hit.
2. After a cap, the restart finder can return two solutions the
   core solver never found inside the cap. Repair then pins a
   disagreement instead of adding three blind givens.
3. Post-process recounts at cap 1200 / 8000 can finish or cap
   differently, so link minimization can keep or drop a different
   set of diamonds.

On the Stage 2 sample, 6 finished boards were bit-identical to v2
and 17 differed. Identity held on 5 of 6 thirty-six-expert seeds
and on 1 of 4 sixty-medium seeds. Every 60-hard, 90-medium,
90-hard, and 90-expert finished board differed from v2. One
90-medium seed timed out on v2 and has no v2 fingerprint.
The per-seed comparison is
`incremental-solver/results/identity-vs-v2.txt`.

A share code today regenerates a v2 board from `seed32`. Shipping
this generator would need a new free-play version stamp (today
`BOARD_CODE_VERSION` is 3, and a free code stamped 3 is rejected
as future) or explicitly stored pool records:

```
{ generator: "incremental-solver", version: 4, side, diff, seed32,
  givens: [[num, cell], ...], links: ["a-b", ...],
  solution: [cell for value 1..N] }
```

The conservative ship path is offline-only pool fill: store the
finished board, do not regenerate from the seed on device. This
experiment is JS-only; JS/Swift bit-exactness was not tested.

## Reproduce

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/incremental-solver/solver-check.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/v2-baseline.mjs --json-out experiments/generator-v3/results/stage2-baseline.json
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/incremental-solver/generator.mjs --json-out experiments/generator-v3/incremental-solver/results/stage2.json
```

`--mode stage2` uses master seed `0x51c0ffee`, the first 12 frozen
seeds, and the cell boxes in `PROFILE.md`. Self-test still rejects
a redundant-link board and a two-solution board (21/21). Solver
check: 18/18, including unique v2 boards whose independent core
recount is `count === 1`.

Harness self-test and solver-check were re-run on this branch.
`play/test/share-link.test.mjs` (246) and `play/test/daily-pool.test.mjs`
(32) passed. `play/test/free-pool.test.mjs` failed to load because
it requires a hardcoded `/home/hatch/workspace/sixways-site/play/sixways-core.js`
path; that failure is in the existing test file, not in this
experiment.

The harness was not changed. No harness bug was found.

## Stage 2 harness vs v2 baseline

v2 baseline wall **508.9 s** (`results/stage2-baseline.json`).
This generator wall **507.9 s** (`incremental-solver/results/stage2.json`).

| Cell | v2 att/acc | inc att/acc | v2 time-to-accept median | inc time-to-accept median | v2 rejects | inc rejects |
| --- | --- | --- | --- | --- | --- | --- |
| 36-expert | 6 / 4 | 6 / 4 | 1.33 s | 1.40 s | gate 6: 2 | gate 6: 2 |
| 60-medium | 4 / 4 | 4 / 4 | 2.59 s | 1.10 s | — | — |
| 60-hard | 4 / 3 | 4 / 2 | 11.39 s | 7.70 s | gate 6: 1 | gate 6: 2 |
| 90-medium | 3 / 2 | 3 / 3 | 23.12 s | 11.20 s | timeout: 1 | — |
| 90-hard | 4 / 0 | 4 / 3 | — | 13.87 s | gate 6: 4 | gate 6: 1 |
| 90-expert | 3 / 1 | 3 / 0 | 70.59 s (n=1) | — | gate 6: 2 | gate 6: 3 |

Time to accept includes rejected seeds in between. n is small.

### 60-hard, 90-hard, 90-expert (required)

**60-hard.** Accepted 2/4 versus baseline 3/4. Median
time-to-accept 7.70 s versus 11.39 s, but the bar requires not
accepting fewer 60-hard boards. Seed `1819423777` passed for v2
and failed gate 6 here (longest run 8, limit 8). Cell wall
61.6 s versus 64.0 s. Carve remained ~96% of stage time
(59.0 s of 61.6 s).

**90-hard.** Accepted **3/4** versus baseline **0/4**. That is
the primary Stage 2 score. Accepted seeds: `3124685441` in
6.09 s, `2193366540` in 13.83 s, `1819423777` in 40.00 s.
Seed `1826530746` failed gate 6 (run 9, limit 9) after 68.8 s.
Time-to-accept samples: 6.10 s, 13.87 s, 108.93 s; median
13.87 s. Cell wall 128.9 s versus 155.8 s. Carve 120.9 s
(94% of stage time). Timeouts: 0.

**90-expert, time-boxed.** Accepted **0/3** versus baseline
**1/3**. All three finished boards failed gate 6 with longest
run 9 and limit 9. Generation times: 79.3 s, 87.7 s, 107.6 s.
Cell wall 274.6 s versus 180.9 s. Carve 266.2 s (97% of stage
time). The v2 accept on seed `3124685441` (70.5 s) did not
survive the changed repair/post-process path.

### Regression cells

36-expert stayed 4/6 with the same two gate-6 rejects. Five of
those six boards were bit-identical to v2.

60-medium stayed 4/4. Median time-to-accept fell from 2.59 s to
1.10 s. Three of four boards differed from v2.

90-medium accepted 3/3 versus baseline 2/3. The baseline timeout
on seed `1826530746` (60 s budget) became an accept in 13.7 s.
Median time-to-accept 11.20 s versus 23.12 s.

No accepted-board collapse on 36-expert or 60-medium. 90-medium
accepted more boards, not fewer.

## Independent verification of every accepted board

The harness ignores generator claims. Acceptance requires shape
checks, uncapped uniqueness (`count === 1`, cap 20 000 000), and
shipped `evaluateGates(...).pass === true`. Every accepted board
in this sample passed. `independentVerification` is true on every
cell.

| Cell | seed32 | verify ms | uniqueness nodes | gate 2/3/4/6 | longest run / limit |
| --- | ---: | ---: | ---: | --- | --- |
| 36-expert | 3124685441 | 4.4 | 630 | pass | 4 / 6 |
| 36-expert | 2193366540 | 5.0 | 566 | pass | 5 / 6 |
| 36-expert | 1819423777 | 1.2 | 733 | pass | 5 / 6 |
| 36-expert | 3785951238 | 0.4 | 143 | pass | 4 / 6 |
| 60-medium | 3124685441 | 20.1 | 5463 | pass | 10 / 12 |
| 60-medium | 2193366540 | 14.8 | 2035 | pass | 10 / 12 |
| 60-medium | 1826530746 | 25.6 | 6246 | pass | 9 / 12 |
| 60-medium | 1819423777 | 10.0 | 2007 | pass | 9 / 12 |
| 60-hard | 3124685441 | 3.9 | 1921 | pass | 7 / 8 |
| 60-hard | 2193366540 | 3.3 | 2045 | pass | 6 / 8 |
| 90-medium | 3124685441 | 29.5 | 6154 | pass | 12 / 14 |
| 90-medium | 2193366540 | 15.3 | 2449 | pass | 7 / 14 |
| 90-medium | 1826530746 | 45.5 | 8695 | pass | 13 / 14 |
| 90-hard | 3124685441 | 11.8 | 1973 | pass | 8 / 9 |
| 90-hard | 2193366540 | 45.4 | 8386 | pass | 7 / 9 |
| 90-hard | 1819423777 | 18.8 | 2669 | pass | 8 / 9 |

Full per-attempt verify records are in
`incremental-solver/results/stage2.json`. The accepted-board
gate dump is `incremental-solver/results/verify-accepted.txt`.

Gate 4's core exemption (cap hit or ≥25% node drop) is still the
production rule used by `evaluateGates`. This sample's accepted
boards passed gate 4; the harness did not need to lean on a
generator-side exemption.

## Where the time still goes

Carve-and-prove is still the cliff: 94% of 90-hard stage time,
97% of 90-expert stage time. Post-process stayed a few percent.

On 90-hard the solver change did two things at once:

- Some seeds finished far sooner (`3124685441`: 6.1 s versus
  51.7 s).
- The boards changed, and three of four then passed independent
  gates. v2's four boards all failed gate 6.

On 90-expert the same change made carve slower (266 s versus
174 s) and lost the one v2 accept. Finder misses after a cap
add work; a different alternative also sends repair down a
different clue path.

60-hard cell time barely moved (61.6 s versus 64.0 s) and
accepts fell by one. A faster median on the two accepts is not
a win under the stated bar.

## Verdict

**Primary score:** this generator independently accepted 3
ninety-hard boards inside the 300 s box. The v2 baseline
accepted 0. That is a measured win on the first criterion.

**Second score:** 90-expert accepts fell from 1 to 0. The
approach does not beat v2 there.

**Third score:** 60-hard median time-to-accept fell, but accepts
fell from 3 to 2, so that criterion is not met.

The solver alone, with the v2 walk kept, is enough to change
which 90-hard seeds survive gate 6. It is not enough to keep
90-expert quality, and it is not bit-identical.

Measured speedup is seed-dependent. Quote 90-hard seed
`3124685441` (6.1 s versus 51.7 s) as one observation, not a
median speedup. 90-hard median time-to-accept is 13.87 s from
n=3 accepts; v2 had no 90-hard accept in this box, so a ratio
against a v2 90-hard median cannot be formed.

If the 3/4 accept rate held, a 90-hard pool fill would still
pay the occasional gate-6 miss. That sentence is extrapolation
from four seeds.

### Productionizing

Not merge-ready. No production wiring.

- Offline-only pool fill is the honest ship path: store givens,
  links, and solution. Do not claim a seed still regenerates
  the v2 board.
- A seeded v3/v4 generator would need a new share-code version
  stamp and a JS/Swift port of the finder, cache, and distance
  prune, with bit-exact restart RNG.
- Independent `evaluateGates` must stay the acceptance check.
  This generator still uses v2's internal `v2CheapVerdict` plus
  `gate4Proven` during the walk; the harness is what enforces
  production gates.

### What another day would try

1. Keep the finder, but when it misses, finish the candidate
   with the core solver so 90-expert can fall back toward v2
   boards.
2. Stop a seed at the first board that independently passes
   `evaluateGates` (Stage 1 hypothesis 1). 90-expert rejects
   here all sat on the gate-6 boundary (run 9, limit 9).
3. A stronger gate-6 predictor before carve. 90-hard still
   spent 94% of stage time in carve, including the remaining
   gate-6 miss.
4. Measure finder hit rate and extra cap cost per cell; the
   current 90-expert slowdown may be finder misses plus a
   longer path walk.
