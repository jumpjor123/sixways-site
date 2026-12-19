# Approach C results — high-cap repair and evaluateGates accept

Experiment only. **Not merge-ready for production.**
`play/sixways-core.js` was not modified.

This note reports the Stage 2 bar from `PROFILE.md` on the same
seeds, cells, and budgets as the v2 baseline. Numbers are from
this VM (4 cores, Node 22). They are not a promise about another
machine.

## What changed

The generator keeps the v2 seed stream: `freeStreamSeed`,
`seededHamiltonianPath`, the path-only gate-6 filter, and
`carveAndProveSeeded`. After `v2PostProcess` it:

1. Re-minimizes leftover links at the difficulty node cap.
   v2 uses `V2_EDIT_CAP = 1200` and `V2_A3_CAP = 8000`. On 60-
   and 90-cell boards a finished unique recount is often tens
   or hundreds of thousands of nodes, so those caps fire,
   decorative diamonds stay, and gate 6 runs stay long.
2. On a near-miss gate 6 board, tries high-cap given removals
   that shorten the longest run.
3. Returns a board only when shipped `evaluateGates` passes.
   Best-effort boards that fail the harness are not returned.
4. Walks the same stream past v2's 48-path stop until the
   harness seed budget fires or a board passes.
5. Caches uniqueness recounts inside one seed.

`outputKind` is **`v3-seeded`**. A seed still names a board.
The board is often not the board `generateSeededV2` returns.

Copied from the core: `linkKeyCmp` only (not exported). Carve,
post-process, solver, and gates are imported.

## Reproduce

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/v2-baseline.mjs --json-out experiments/generator-v3/results/stage2-baseline.json
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/approach-c/generator.mjs --json-out experiments/generator-v3/approach-c/results/stage2-challenger.json
```

Self-test on this branch: 21 passed, 0 failed. The self-test
still checks v2 identity of the Stage 1 instrumented copy, and
still rejects a redundant-link board and a two-solution board.

`npm test` is not defined in this repository (no `package.json`).
The experiment checks above are the tests that apply here.

Harness wall: baseline **508.9 s**, approach C **413.3 s**.
Single-core. No worker parallelism.

The harness `summarizeStats` whitelist drops approach C fields
such as `cacheHits` and `repairMs`. Acceptance does not use
those fields. Cache numbers below come from a labeled stats
replay of the four 90-hard seeds, not from the harness JSON.

## Headline table (`--mode stage2`)

Time to accept is the harness definition: wall time from the
previous accept (or cell start) to the next independently
verified board, including rejected seeds in between.

| Cell | Baseline acc | Approach C acc | Baseline tAccept med | Approach C tAccept med (range) | Approach C rejects |
| --- | ---: | ---: | --- | --- | --- |
| 36-expert | 4/6 | 6/6 | 1.33 s | 538 ms (45 ms–2.11 s) | none |
| 60-medium | 4/4 | 4/4 | 2.59 s | 1.33 s (146 ms–5.93 s) | none |
| 60-hard | 3/4 | 4/4 | 11.39 s | 10.78 s (2.76–20.27 s) | none |
| 90-medium | 2/3 | 3/3 | 23.12 s | 20.29 s (7.36–24.70 s) | none |
| 90-hard | 0/4 | 4/4 | — | 30.30 s (7.02–137.71 s) | none |
| 90-expert | 1/3 | 3/3 | 70.59 s (n=1) | 24.86 s (10.49–61.95 s) | none |

Baseline 90-hard returned four finished boards that the harness
rejected at gate 6. Approach C accepted all four seeds. That is
the primary score.

Baseline 90-medium timed out one seed at the 60 s budget.
Approach C accepted that seed in 19.8 s.

n is small: 4 seeds on 60-hard and 90-hard, 3 seeds on 90-medium
and 90-expert. These are the frozen Stage 2 walks, not a pool
fill.

## Time to accepted board, generation time

| Cell | Approach C gen ms median (range) | Baseline gen ms on accepted boards |
| --- | --- | --- |
| 36-expert | 537 ms (37 ms–2.11 s) | 359 ms median on 4 accepts |
| 60-medium | 1.31 s (130 ms–4.34 s) | 2.59 s class |
| 60-hard | 10.77 s (2.76–20.26 s) | 11.39 s class on 3 accepts |
| 90-medium | 19.75 s (6.36–24.59 s) | ~23 s on 2 accepts |
| 90-hard | 29.63 s (6.47–136.95 s) | no accepts |
| 90-expert | 24.46 s (9.53–61.90 s) | 70.5 s on 1 accept |

90-hard seed `3124685441` is the slow tail: 137.0 s, path index
94. The other three 90-hard seeds finished in 6.5 s, 23.8 s, and
35.5 s.

## Acceptance rate and rejection by gate

Approach C, stage2 sample: **24 attempts, 24 independently
accepted boards, 0 timeouts, 0 gate rejects.**

Baseline, same seeds: 24 attempts, 16 accepts, 7 gate-6 rejects,
1 timeout (90-medium).

Inside a seed, approach C still records cheap-gate deaths
(`postFailsCheap`) and path-only rejects. Those candidates are
no longer returned as best-effort boards. A seed that never
finds an `evaluateGates` pass would now count as `exhausted` or
`timeout` rather than `gate6`. That did not happen in this
sample.

## Independent verification of every accepted board

The harness ignores generator claims. Every accepted board
passed shape checks, an uncapped uniqueness recount
(`count === 1`, not capped), and shipped `evaluateGates`
(`pass === true`). `independentVerification` is `true` on every
cell.

| Cell | Seed | Uniq count | Capped | Uniq nodes | gate2 | gate3 | gate4 | gate6 | longestRun / limit | verify ms |
| --- | --- | ---: | --- | ---: | --- | --- | --- | --- | --- | ---: |
| 36-expert | 3124685441 | 1 | no | 630 | pass | pass | pass | pass | 4 / 6 | 1 |
| 36-expert | 2193366540 | 1 | no | 566 | pass | pass | pass | pass | 5 / 6 | 2 |
| 36-expert | 1826530746 | 1 | no | 1150 | pass | pass | pass | pass | 5 / 6 | 1 |
| 36-expert | 1819423777 | 1 | no | 8792 | pass | pass | pass | pass | 5 / 6 | 7 |
| 36-expert | 3198234065 | 1 | no | 810 | pass | pass | pass | pass | 4 / 6 | 2 |
| 36-expert | 3785951238 | 1 | no | 143 | pass | pass | pass | pass | 4 / 6 | 0 |
| 60-medium | 3124685441 | 1 | no | 5463 | pass | pass | pass | pass | 10 / 12 | 16 |
| 60-medium | 2193366540 | 1 | no | 302267 | pass | pass | pass | pass | 10 / 12 | 1586 |
| 60-medium | 1826530746 | 1 | no | 6246 | pass | pass | pass | pass | 9 / 12 | 21 |
| 60-medium | 1819423777 | 1 | no | 1175 | pass | pass | pass | pass | 11 / 12 | 5 |
| 60-hard | 3124685441 | 1 | no | 935 | pass | pass | pass | pass | 7 / 8 | 4 |
| 60-hard | 2193366540 | 1 | no | 2191 | pass | pass | pass | pass | 7 / 8 | 7 |
| 60-hard | 1826530746 | 1 | no | 4132 | pass | pass | pass | pass | 7 / 8 | 6 |
| 60-hard | 1819423777 | 1 | no | 3691 | pass | pass | pass | pass | 7 / 8 | 11 |
| 90-medium | 3124685441 | 1 | no | 201453 | pass | pass | pass | pass | 10 / 14 | 1002 |
| 90-medium | 2193366540 | 1 | no | 26680 | pass | pass | pass | pass | 10 / 14 | 111 |
| 90-medium | 1826530746 | 1 | no | 41492 | pass | pass | pass | pass | 12 / 14 | 533 |
| 90-hard | 3124685441 | 1 | no | 174819 | pass | pass | pass | pass | 8 / 9 | 760 |
| 90-hard | 2193366540 | 1 | no | 17437 | pass | pass | pass | pass | 8 / 9 | 55 |
| 90-hard | 1826530746 | 1 | no | 131004 | pass | pass | pass | pass | 8 / 9 | 551 |
| 90-hard | 1819423777 | 1 | no | 270013 | pass | pass | pass | pass | 7 / 9 | 1286 |
| 90-expert | 3124685441 | 1 | no | 7524 | pass | pass | pass | pass | 8 / 9 | 46 |
| 90-expert | 2193366540 | 1 | no | 236755 | pass | pass | pass | pass | 8 / 9 | 397 |
| 90-expert | 1826530746 | 1 | no | 271287 | pass | pass | pass | pass | 8 / 9 | 963 |

Full harness JSON:
`experiments/generator-v3/approach-c/results/stage2-challenger.json`.

## Seed-to-board identity

Bit-identical output was **not** achieved.

On seeds the baseline also accepted, fingerprints matched v2 on
7 boards and differed on 6. Approach C also accepted 11 seeds
the baseline rejected, including every 90-hard seed in this
walk.

Identity breaks for three separate reasons:

- high-cap link repair removes diamonds v2 left in place
- an earlier path can pass `evaluateGates` after that repair
- walking past path 48 can accept a later board

A share code that today regenerates a v2 board from `seed32`
would not regenerate these boards. Shipping this generator
would need either:

- a v3 share-code version stamp (`BOARD_CODE_VERSION` is 3
  today, and free-play version 3 is rejected as future), or
- an explicitly stored pool record:
  `{ cell, side, diff, seed32, generator: "approach-c-ordering-caching", givens, links, solution }`

JS/Swift bit-exactness was not tested. This module is an
offline experiment. A core ship would need a Swift port of the
high-cap repair and the new accept rule, plus the version
stamp.

## 90-hard stats replay (not the harness run)

Same four seeds, same 180 s seed budget, generator stats the
harness whitelist dropped:

Replay command:

```
node --input-type=module -e '
import { generate } from "./experiments/generator-v3/approach-c/generator.mjs";
import { createRequire } from "node:module";
const core = createRequire(import.meta.url)("./play/sixways-core.js");
for (const seed of [3124685441, 2193366540, 1826530746, 1819423777]) {
  const res = generate({ side: 6, cells: 90, diff: "hard", cell: "6-hard", seed32: seed, budgetMs: 180000, core });
  console.log(JSON.stringify({ seed, ...res.stats, reason: res.reason }));
}
'
```

| Seed | cacheHits | solverCalls | repairNodes | links removed at high cap | givens removed in near-miss repair | repair ms | path index |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 3124685441 | 5 | 499 | 28,511,658 | 99 | 6 | 54,013 | 94 |
| 2193366540 | 2 | 94 | 3,912,750 | 30 | 2 | 8,027 | 39 |
| 1826530746 | 0 | 21 | 821,268 | 13 | 0 | 1,605 | 8 |
| 1819423777 | 2 | 125 | 5,483,034 | 35 | 2 | 11,063 | 45 |

Cache hits were 0–5 per seed. Memoization did not move the
result. High-cap repair did: every one of these seeds removed
leftover links, and three of the four also used the near-miss
given repair. On seed `3124685441`, repair was 54 s of 136 s.

## Verdict

**Measured result on the Stage 2 bar: a win on accept count.**
90-hard went from 0/4 to 4/4. 90-expert went from 1/3 to 3/3.
60-hard went from 3/4 to 4/4, and the 60-hard time-to-accept
median moved from 11.39 s to 10.78 s. Regression cells did not
collapse: 36-expert 6/6, 60-medium 4/4, 90-medium 3/3. Every
accepted board passed the harness independent check.

The useful lever was not a cheaper solver node. It was v2's
1200-node edit cap. On these large boards that cap leaves
decorative links, gate 6 fails, and the seed walks 48 paths
and returns a best-effort board the harness rejects. Raising
the recount cap after post-process, then accepting only
`evaluateGates` passes, converted those seeds.

Where it breaks down:

- One 90-hard seed still took 137 s. Pool fill of many 90-hard
  boards would still be an offline job.
- High-cap repair is extra work on near-miss candidates.
- n is 3–4 seeds per slow cell. A 4/4 walk is not a pool-rate
  estimate.
- Seed-to-board identity with v2 is gone.
- The 48-path stop was not the main 90-hard failure on the
  first two probed seeds (96 paths still failed without
  high-cap repair). Walking further helped some seeds after
  repair existed; it was not sufficient alone.

Productionizing: treat this as an **offline pool filler**
unless a v3 stamp and a Swift port land together. Pool records
would store the finished board. Do not wire this into
`generateSeededV2` or the live deal path from this PR.

What I would try next with another day:

1. Copy `v2PostProcess` and raise its edit caps, so corridor
   repair and given minimization also see finished recounts
   instead of repairing only after the fact.
2. Make uniqueness repair gate-6 aware: when carve adds a
   given, prefer a disagreement cell that does not lengthen
   the forced run. Probe boards often leave carve with 19–36
   givens and a raw run well above the limit.
3. Rank surviving paths by path-only run before carving.
4. Re-measure cache hit rate with harness stats that keep
   extra fields, without changing the acceptance bar.
5. A longer 90-hard / 90-expert seed walk, still labeled as
   a larger n, before anyone talks about pool-fill minutes.

This PR is an experiment. It is not merge-ready for
production.
