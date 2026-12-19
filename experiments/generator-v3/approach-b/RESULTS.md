# Approach B results — by-construction clue placement

Experiment only. **Not merge-ready for production.**
`play/sixways-core.js` was not modified. No production wiring, no
pool-file changes, no deploy.

`outputKind`: **`v3-seeded`**. A seed still names a board, but that
board is not today's v2 board. Bit-identical v2 output was not
attempted and was not achieved.

No core symbols were copied. `generate.mjs` imports the shipped
core (grid, seeded RNG, Hamiltonian path, solver, gate walks,
`evaluateGates`, `v2PathOnlyRun`, `freeStreamSeed`).

## Reproduce

Same harness, same `--mode stage2` seeds and budgets as
`PROFILE.md`. The v2 baseline JSON is the Stage 1 file
`experiments/generator-v3/results/stage2-baseline.json` (wall
508.9 s). This run did not change the harness or the bar.

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/approach-b/generate.mjs --json-out experiments/generator-v3/approach-b/results/stage2-challenger.json
```

Self-test on this branch: **21 passed, 0 failed**.

Challenger wall time: **217.6 s** on this VM (4 cores, Node 22).
That is one measurement, not a promise about another machine.

Machine-readable reports:

- `results/stage2-challenger.json` — full harness report
- `results/independent-verification.json` — every accepted board's
  uncapped uniqueness recount and `evaluateGates` verdict
- `results/zero-link-expert.json` — bonus zero-diamond Expert
  examples

## Headline table (`--mode stage2`)

Time to accept is the harness definition: wall time from the
previous accept (or cell start) to the next independently verified
board, including rejected seeds in between.

| Cell | Baseline acc | Approach B acc | Baseline tAccept med | Approach B tAccept med (range) | Gate 6 | Gate 4 | Timeouts |
| --- | ---: | ---: | --- | --- | ---: | ---: | ---: |
| 36-expert | 4/6 | **6/6** | 1.33 s | **52 ms** (19–138 ms) | 0 | 0 | 0 |
| 60-medium | 4/4 | **4/4** | 2.59 s | **1.64 s** (342 ms–4.89 s) | 0 | 0 | 0 |
| 60-hard | 3/4 | **4/4** | 11.39 s | **491 ms** (142 ms–13.56 s) | 0 | 0 | 0 |
| 90-medium | 2/3 | **3/3** | 23.12 s | **12.84 s** (5.96–17.38 s) | 0 | 0 | 0 |
| 90-hard | 0/4 | **4/4** | — | **14.03 s** (4.27–22.28 s) | 0 | 0 | 0 |
| 90-expert | 1/3 | **3/3** | 70.59 s (n=1) | **35.12 s** (11.70–56.43 s) | 0 | 0 | 0 |

Approach B finished **24/24** attempted seeds. Baseline finished
16/24 accepts, with 7 gate-6 rejects and 1 timeout.

Acceptance rate on this sample: 100% per cell. n is small (3–6
seeds). These rates are measurements on the frozen seed list, not
a pool-fill forecast.

Primary score from `PROFILE.md`:

1. 90-hard accepts inside the 300 s box: **4 vs 0**. Win on the
   first key.
2. 90-expert accepts: **3 vs 1**.
3. 60-hard median time-to-accept: **491 ms vs 11.39 s**, and
   accepted boards **4 vs 3**.

Regression cells 36-expert, 60-medium, and 90-medium all accepted
at least as many boards as baseline, and every accepted board
verified.

## Generation time of accepted boards

| Cell | Median generation | Range |
| --- | ---: | --- |
| 36-expert | 49 ms | 18–110 ms |
| 60-medium | 1.41 s | 284 ms–4.02 s |
| 60-hard | 423 ms | 129 ms–11.50 s |
| 90-medium | 12.32 s | 5.47–15.67 s |
| 90-hard | 12.60 s | 4.17–20.18 s |
| 90-expert | 31.62 s | 9.99–50.15 s |

On 90-hard and 90-expert, most of the remaining time is link and
given minimization recounts, not a 48-path carve walk. Path search
and the path-only / skeleton filters stayed in the tens to low
hundreds of milliseconds per cell.

## What the construction actually did

v2 on these 90-hard seeds returned best-effort boards whose
independent longest run was 12 against a limit of 9. Approach B
never returned a finished board that failed a gate in this sample.

The cheap filters did the rejection that v2 paid carve for:

- Keep a path only when the path-only gate-6 run is at most
  `limit - 2`.
- Place a gapped given skeleton that already satisfies gate 3.
- Drop the path if that skeleton's gate-6 run is already at the
  fail line. Clues only shrink legal-candidate sets, so adding
  clues cannot rescue that skeleton.
- Repair uniqueness with givens that keep the run under the
  limit. Links are a last resort.
- After uniqueness, delete every link whose removal still leaves
  a finished unique count, then delete surplus givens that
  uniqueness, spread, and gate 6 can spare.
- `evaluateGates` is the backstop. The harness still ignores the
  generator's own claims.

Gate 4's core exemption (capped removal recount, or ≥ 25% node
drop) was not needed to accept these boards: remaining links
survived a finished load-bearing recount in the generator, and
the harness then re-ran production `evaluateGates`.

## Independent verification of every accepted board

The harness accepts a board only when shape checks pass, an
uncapped uniqueness recount (`20_000_000` node cap) returns
`count === 1`, and shipped `evaluateGates` returns `pass === true`.
All 24 accepted boards passed. Full dump:
`results/independent-verification.json`.

| Cell | Seed | Givens | Links | Unique nodes | Run / limit | Gates |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| 36-expert | 3124685441 | 11 | 1 | 239 | 5 / 6 | pass |
| 36-expert | 2193366540 | 8 | 7 | 421 | 5 / 6 | pass |
| 36-expert | 1826530746 | 7 | 2 | 8120 | 4 / 6 | pass |
| 36-expert | 1819423777 | 8 | 3 | 158 | 5 / 6 | pass |
| 36-expert | 3198234065 | 9 | 8 | 1755 | 4 / 6 | pass |
| 36-expert | 3785951238 | 9 | 1 | 157 | 5 / 6 | pass |
| 60-medium | 3124685441 | 11 | 1 | 14695 | 7 / 12 | pass |
| 60-medium | 2193366540 | 16 | 5 | 16727 | 7 / 12 | pass |
| 60-medium | 1826530746 | 9 | 7 | 63743 | 10 / 12 | pass |
| 60-medium | 1819423777 | 10 | 4 | 144578 | 11 / 12 | pass |
| 60-hard | 3124685441 | 14 | 3 | 30452 | 6 / 8 | pass |
| 60-hard | 2193366540 | 14 | 4 | 1706 | 7 / 8 | pass |
| 60-hard | 1826530746 | 12 | 1 | 498506 | 7 / 8 | pass |
| 60-hard | 1819423777 | 13 | 2 | 2969 | 7 / 8 | pass |
| 90-medium | 3124685441 | 20 | 0 | 240431 | 10 / 14 | pass |
| 90-medium | 2193366540 | 22 | 3 | 243912 | 12 / 14 | pass |
| 90-medium | 1826530746 | 18 | 0 | 213255 | 8 / 14 | pass |
| 90-hard | 3124685441 | 16 | 7 | 154015 | 7 / 9 | pass |
| 90-hard | 2193366540 | 17 | 7 | 391113 | 8 / 9 | pass |
| 90-hard | 1826530746 | 18 | 6 | 154951 | 8 / 9 | pass |
| 90-hard | 1819423777 | 21 | 3 | 19377 | 8 / 9 | pass |
| 90-expert | 3124685441 | 14 | 9 | 243942 | 7 / 9 | pass |
| 90-expert | 2193366540 | 21 | 2 | 542096 | 8 / 9 | pass |
| 90-expert | 1826530746 | 18 | 4 | 414445 | 7 / 9 | pass |

No accepted recount hit the uncapped node cap. Gate 1, 2, 3, 4,
and 6 rejects in this harness run: **0**. Timeouts: **0**.
Exhausted: **0**.

## Bonus: zero-diamond Expert boards

A zero-link board makes gate 4 vacuous: there is no diamond to
be decorative. These three boards were generated by the same
`generate()` function, then independently verified. Gate 4
passed, uniqueness finished, and the strict load-bearing check
passed because the link set was empty.

| Cell | Seed | Givens | Links | Unique nodes | Run / limit | Forced fwd/back |
| --- | ---: | ---: | ---: | ---: | --- | --- |
| 36-expert | 1417939432 | 11 | 0 | 183 | 5 / 6 | 0% / 8% |
| 60-expert | 1417939432 | 12 | 0 | 347451 | 5 / 8 | 0% / 0% |
| 90-expert | 1368892369 | 20 | 0 | 527282 | 7 / 9 | 0% / 2.9% |

The 90-expert example took 14.2 s to generate. This is one proven
board per size, not a claim that every Expert seed yields a
zero-link board. The stage2 90-expert accepts themselves still
carried 2–9 links.

Reproduce a check:

```
node --input-type=module -e '
import { createRequire } from "node:module";
import { generate } from "./experiments/generator-v3/approach-b/generate.mjs";
import { verifyBoard } from "./experiments/generator-v3/verify.mjs";
const core = createRequire(import.meta.url)("./play/sixways-core.js");
const res = generate({ side: 6, cells: 90, diff: "expert", cell: "6-expert", seed32: 1368892369, budgetMs: 90000, core });
console.log(res.puzzle.links.size, verifyBoard(res.puzzle, core, { side: 6, diff: "expert", cells: 90 }));
'
```

## Honest verdict

**Measured speedup.** On the frozen stage2 sample, approach B
accepted every seed, including 4/4 90-hard boards that the v2
baseline missed entirely. Median 90-hard time-to-accept was
14.03 s. 60-hard median time-to-accept fell from 11.39 s to
491 ms, with one extra accept. 90-expert median fell from a
single 70.59 s accept to 35.12 s across three accepts. Wall
time for the whole stage2 walk fell from 508.9 s to 217.6 s.

**Where it breaks down.**

- n is 3–6 seeds per cell. 4/4 on 90-hard is the bar's first
  key, not a production yield.
- Finished 90-hard boards in this sample carried 3–7 links.
  The shipped v2 pool's 90-hard median is 1 link. Gates passed;
  the boards are link-heavier than today's pool.
- Some accepted boards have expensive uniqueness recounts
  (60-hard seed `1826530746`: 498506 nodes, 2.05 s verify).
  The harness cap is 20 million, so these still proved unique.
- 90-medium and 90-expert generation still takes several to
  tens of seconds. The cliff moved from "carve dozens of
  doomed paths" to "minimize clues on a unique board".
- A budget that fires returns `timeout` and rejects the seed.
  That matches the interface. It also means a short seed
  budget can hide a board that an unlimited run would finish.
- This sample did not hit a seed that exhausted 240 paths
  without a unique board.

**What productionizing would take.**

This is an **offline-first** generator. Pool fill already stores
finished boards. The honest ship path is an explicitly stored
pool record, not a share code that regenerates from the seed
under today's v2 rules.

A stored record would need at least:

```
{
  cell, generator: "v3-approach-b", seed32,
  solution, givens, links,
  metrics: { nodes, forwardForcedPct, backwardForcedPct, longestRun, gate6Limit }
}
```

If a share code must still regenerate the board, today's free
codes cannot carry that. `BOARD_CODE_VERSION` is 3; a free-play
code stamped 3 is rejected as `future-version`. A v3-seeded
generator would need a new free-play version (4), a decoder
that routes version 4 to this construction, and a matching
Swift implementation. JS/Swift bit-exactness is **untested**.
Until that port matches, treat this as an offline pool filler.

`play/sixways-core.js` stayed frozen, so this experiment does
not itself force an Android core re-sync. Wiring a new
generator into the app would.

**What I would try next with another day.**

1. After uniqueness, try to replace leftover links with
   givens, aiming at the pool's sparse-link look without
   lowering gates.
2. Prefer skeletons that leave two steps of gate-6 slack, so
   uniqueness repair adds fewer last-resort links.
3. Re-run 90-hard and 90-expert on a larger frozen seed list
   (the stage2 n is small).
4. Port the construction to Swift only after the JS generator
   is frozen, and add a bit-identity check on a seed sample.

**Extrapolation, labeled as such.** If the 4/4 90-hard accept
rate and ~14 s median held on a larger sample, a 90-hard pool
board would cost on the order of one seed rather than several
failed v2 seeds. That sentence is not a measurement.

## Tests on this branch

This checkout has no `package.json` (`npm test` cannot run
here; `origin/main` added that later). The tests that do exist:

- `experiments/generator-v3/self-test.mjs`: 21 passed
- `play/test/share-link.test.mjs`: 246 passed
- `play/test/daily-pool.test.mjs`: 32 passed
- `play/test/free-pool.test.mjs`: fails immediately on a
  hardcoded `/home/hatch/workspace/sixways-site/...` path
  (pre-existing on this branch). A relocated copy then fails
  the stale assertion `freePoolCount("6-hard") === 0` while
  the shipped pool already contains 6-hard boards. The rest of
  that file regenerates v2 pool boards from share codes and
  was still running after several minutes; this experiment
  does not change the pool or v2 generation.

Production files were not edited.
