# Generator v3 — Stage 1 profile

Experiment only. Not merge-ready for production. `play/sixways-core.js`
was not modified.

This note is the map Stage 2 agents should read before changing the
generator. Numbers come from the harness on this VM (4 cores, Node
22). They are not a promise about another machine.

## How the baseline was measured

- Generator: `v2-baseline.mjs`, an instrumented copy of the shipped
  v2 pipeline. Completed unlimited runs matched `generateSeededV2`
  on the self-test sample (all 36-cell difficulties × 3 seeds, plus
  60-medium × 3 seeds) and on 90-expert seed `3124685441`.
- Output kind: **v2-bit-identical**. A seed still names today's v2
  board. Pool boards today are those v2 boards.
- Acceptance: the harness ignores generator claims. A board is
  accepted only when shape checks pass, an uncapped uniqueness
  recount returns `count === 1`, and the shipped
  `evaluateGates` returns `pass === true`.
- Seeds: SplitMix32 from master `0x51c0ffee`. Default mode uses the
  first 16 of that stream; each cell walks a prefix (see
  `cells.mjs`).
- Default harness wall time: **617.7 s** (under the ~20 min box).
- Extra 90-cell sample: 4 further seeds, **366.0 s**.
- Quick mode wall time: **18.7 s**.

Uniqueness "uncapped" means node cap `20_000_000`. No accepted or
rejected finished board in these samples hit that cap.

## Headline table (default mode)

| Cell | Attempts | Accepted | Time to accept median (range) | Gate 6 rejects | Gate 4 rejects | Timeouts | Carve share of stage time |
| --- | ---: | ---: | --- | ---: | ---: | ---: | ---: |
| 36-easy | 8 | 8 | 10 ms (6–73 ms) | 0 | 0 | 0 | 13% |
| 36-medium | 8 | 8 | 31 ms (9–342 ms) | 0 | 0 | 0 | 35% |
| 36-hard | 6 | 3 | 869 ms (301 ms–3.43 s) | 3 | 0 | 0 | 83% |
| 36-expert | 6 | 4 | 1.30 s (314 ms–1.96 s) | 2 | 0 | 0 | 87% |
| 60-easy | 4 | 4 | 697 ms (114 ms–1.82 s) | 0 | 0 | 0 | 46% |
| 60-medium | 4 | 4 | 2.54 s (166 ms–7.39 s) | 0 | 0 | 0 | 77% |
| 60-hard | 3 | 2 | 9.75 s (8.63–10.88 s) | 1 | 0 | 0 | 95% |
| 60-expert | 3 | 1 | 20.3 s (n=1) | 2 | 0 | 0 | 96% |
| 90-easy | 3 | 2 | 22.5 s (2.11–42.9 s) | 0 | 0 | 1 | 55% |
| 90-medium | 3 | 2 | 23.1 s (22.3–23.9 s) | 0 | 0 | 1 | 81% |
| 90-hard | 4 | 0 | — (0 accepts) | 4 | 0 | 0 | 92% |
| 90-expert | 3 | 1 | 70.9 s (n=1) | 2 | 0 | 0 | 96% |

Time to accept is the wall time from the previous accept (or cell
start) to the next independently verified board, so rejected seeds
in between are included. That is the pool-fill cost.

90-easy and 90-medium each timed out one seed at the 40 s / 60 s
seed budget. Those timeouts are real v2 costs, not harness noise:
the budgeted attempt returned no board.

## Extra 90-cell sample (strict time box)

Same generator, next four frozen seeds
(`3198234065`, `3785951238`, `1171531342`, `1381200013`).
90-expert walked the first three of those.

| Cell | Attempts | Accepted | Gate 6 | Gate 4 | Notes |
| --- | ---: | ---: | ---: | ---: | --- |
| 90-hard | 4 | 1 | 2 | 1 | Accept seed `3785951238` in 11.4 s after 13 paths. |
| 90-expert | 3 | 0 | 2 | 1 | All three walked 48 paths. |

Combined 90-hard: **1 accept / 8 seeds**. Combined 90-expert:
**1 accept / 6 seeds**. These n are small. A median time-to-accept
for 90-hard cannot be claimed from the default box (0 accepts).
The extra-sample accept is one observation, not a median.

If the 1/8 accept rate held, a 90-hard pool board would take on
the order of several failed ~30–50 s seeds plus one accept. That
sentence is extrapolation, not a measurement.

## Where the time goes

On 60-hard and every 90-cell hard/expert sample, **carve-and-prove
is 92–96% of measured stage time**. Link minimization, corridor
repair, spread repair, A3 dirty-link retests, and given
minimization together are a few percent. Path search and the
path-only gate-6 filter are cheap (tens to hundreds of
milliseconds per cell walk).

A3 is the exception on easier large boards: 60-easy spent 36% of
stage time in A3, 90-easy 33%. Those cells still finish quickly
enough that A3 is not the cliff.

Independent verification (`evaluateGates` + uniqueness) is cheap
next to generation: typically 1–15 ms, even on 90-cell boards.
Gate 4's per-link recounts did not dominate verification on the
accepted boards in this sample (accepted 90-expert board: 1 link,
gate check 56 ms including uniqueness).

### Candidate deaths inside a seed

v2 tries up to 48 Hamiltonian paths per seed. Deaths recorded by
the instrumented copy, default mode:

| Cell | Path-only gate 6 | Cheap gates after carve | Gate 4 unproven after carve | Carve failed to prove unique |
| --- | ---: | ---: | ---: | ---: |
| 36-hard | 186 | 61 | 2 | 0 |
| 36-expert | 114 | 56 | 1 | 0 |
| 60-hard | 55 | 30 | 11 | 0 |
| 60-expert | 99 | 36 | 12 | 0 |
| 90-hard | 145 | 47 | 36 | 0 |
| 90-expert | 109 | 34 | 30 | 0 |

No candidate in these samples died because carve failed to prove
uniqueness. Paths either bounced off the cheap path-only gate-6
filter, paid a full carve + post-process and failed cheap gates
(almost always gate 6), or finished with gate 4 unproven at v2's
internal caps.

The path-only filter rejects many paths before carve, but a
90-hard seed that eventually fails still carves on the order of
12–15 paths. Each of those pays the uniqueness repair loop.

### Seed-level rejections (independent harness)

Across the default run, finished boards that the harness rejected
failed **gate 6** or, later, **gate 4**. Gate 1, 2, and 3 did not
reject a finished board in these samples. Timeouts hit 90-easy
and 90-medium once each.

v2's deal check is `v2CheapVerdict`, which does **not** run gate 4.
Gate 4 is treated as "by construction" after minimization. That
construction is incomplete on some best-effort boards (next
section). The harness uses production `evaluateGates`, so those
boards are rejected here even if a deal loop would have kept them.

## Gate 4: where the core exemption and v2's caps matter

Core `gateLinksOk` (used by `evaluateGates`) accepts a link if
removing it yields `count > 1`, **or** the recount hits the
difficulty node cap, **or** solver nodes drop by ≥ 25%. The
user-facing rule "every link load-bearing" is stricter than that
exemption.

v2 minimization uses even tighter caps: `V2_EDIT_CAP = 1200`, then
A3 retests dirty links at `V2_A3_CAP = 8000`. A link whose removal
proof caps stays on the board. `gate4Proven` is false if any such
dirty link remains, and `generateV2Board` keeps walking paths.

Two measured consequences:

1. **False unproven, extra walk.** 90-expert seed `3124685441`
   returned a board whose cheap gates pass and whose single link
   `35-36` is strictly load-bearing (removal recount finished with
   `count === 2` in 13 418 nodes). 13 418 is above the A3 cap, so
   v2 marked gate 4 unproven, walked all 48 paths, and returned
   the board as best-effort after 70.8 s. The independently valid
   board first appeared at path index 42. The harness accepted it.
   Core gate 4 passed without using the cap exemption.

2. **Decorative links on a best-effort board.** 90-hard seed
   `1171531342` and 90-expert seed `1171531342` returned boards
   that pass `v2CheapVerdict` and fail independent `evaluateGates`
   gate 4. On the 90-hard board, removing `31-32`, `45-46`,
   `34-44`, `49-59`, `39-49`, or `39-48` left `count === 1` with a
   finished recount and a node drop below 25%. Those diamonds are
   decorative. The core cap exemption did **not** apply: the
   recounts completed. On the 90-expert board every remaining link
   was decorative under the same test.

So gate 4's capped-search exemption is real in the core, and it
did not decide these two rejects. The rejects are ordinary
non-load-bearing links that v2 left in place after minimization
caps. Any Stage 2 generator that reports success from
`v2CheapVerdict` alone will be marked down by this harness.

## Solver nodes versus size

Finished-board uniqueness recount nodes (independent verify),
default mode, medians where n > 0:

| Cell | Median verify nodes | Nodes / cell |
| --- | ---: | ---: |
| 36-easy | 968 | 27 |
| 36-medium | 448 | 12 |
| 36-hard | 524 | 15 |
| 36-expert | 598 | 17 |
| 60-medium | 3621 | 60 |
| 60-hard | 952 | 16 |
| 90-medium | 5499 | 61 |
| 90-expert | 7524 | 84 |

These finished-board counts stay in the thousands. Generation
nodes per seed are three to four orders of magnitude larger,
because a seed may carve dozens of candidates:

| Cell | Median generation nodes / candidate seed |
| --- | ---: |
| 36-medium | 2.0e4 |
| 36-hard | 7.0e5 |
| 60-hard | 7.3e6 |
| 90-hard | 1.9e7 |
| 90-expert | 3.2e7 |

The December solver speedup already made each node cheaper. The
cliff is how many uniqueness proofs a seed pays, not the cost of
one node.

## What this sample cannot claim

- No 90-hard median time-to-accept from the default box (0/4).
- 90-expert default accept is n=1 (70.9 s). Combined n=1/6.
- 60-expert accept is n=1.
- Timeouts on 90-easy and 90-medium mean those seed budgets are
  tight for v2; a longer budget would change timeout counts.
- Pool-board 25-minute fills are not re-measured here. The
  harness time boxes are shorter on purpose.
- JS/Swift bit-exactness of a future generator is untested in
  this stage. The baseline copy matched JS `generateSeededV2` on
  the samples above.

## Three hypotheses to test first

1. **Stop a seed at the first board that independently passes
   `evaluateGates`, and reject best-effort boards that fail gate
   4.** v2 currently ignores `evaluateGates` during the walk and
   uses `v2CheapVerdict` plus an internal gate-4 proof at caps
   1200/8000. That both wastes paths (hypothesis 1, case
   `3124685441`) and can emit decorative-link boards (seed
   `1171531342`). Plausible speedup: small on seeds whose first
   valid board appears at path 42 of 48; larger on seeds that
   already hold a valid board early and keep walking. Quality
   goes up if gate 4 is actually enforced. This does not by
   itself fix 90-hard seeds that never produce a gate-6 pass.

2. **Reject doomed paths before a full carve, using a gate-6
   predictor stronger than the current path-only lower bound.**
   On 90-hard, 6 of 8 sampled seeds died at gate 6 after paying
   ~92% of time in carve. The path-only filter is cheap and
   already removes many paths, but failed seeds still carve
   about a dozen paths. If half of those carves could be skipped,
   90-hard seed time could plausibly drop by ~1.5×. This is the
   hypothesis aimed at the 90% gate-6 reject story.

3. **Cut uniqueness recounts inside carve-and-prove.** Carve is
   the 92–96% bucket on the slow cells. The repair loop recounts
   uniqueness after every clue addition, up to 120 repairs, at
   the difficulty node cap. A cheaper failed count, an
   incremental solver, or fewer repairs would attack the actual
   hotspot. Plausible speedup 1.3–2× if repair recounts dominate
   carve; Stage 2 must measure carve nodes, not assume it.
   Per-node solver work is no longer the low-hanging fruit.

A Stage 2 attempt that only speeds the solver, or that accepts
boards `evaluateGates` rejects, misses this map.

## Stage 2 acceptance bar

Stage 2 agents branch from this branch and run the same harness.

### Cells and seeds

```
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/v2-baseline.mjs --json-out experiments/generator-v3/results/stage2-baseline.json
node experiments/generator-v3/harness.mjs --mode stage2 --generator path/to/stage2-generator.mjs --json-out experiments/generator-v3/results/stage2-challenger.json
```

`--mode stage2` uses master seed `0x51c0ffee`, the first 12 frozen
seeds, and these cells:

| Cell | Cell budget | Seed budget | Max seeds |
| --- | ---: | ---: | ---: |
| 36-expert | 40 s | 20 s | 6 |
| 60-medium | 60 s | 30 s | 4 |
| 60-hard | 150 s | 120 s | 4 |
| 90-medium | 90 s | 60 s | 3 |
| 90-hard | 300 s | 180 s | 4 |
| 90-expert | 300 s | 180 s | 3 |

60-hard, 90-hard, and a time-boxed 90-expert sample are required.
The other three cells are regression checks: a change that wins
on 90-hard by wrecking 36-expert is not a win.

Also run:

```
node experiments/generator-v3/self-test.mjs
```

The self-test must still reject a redundant-link board and a
two-solution board. A Stage 2 generator does not replace that
test.

### What counts as a win

All of the following:

1. **Gates stay at least as strict.** Every board the harness
   accepts must pass independent `evaluateGates` and an uncapped
   uniqueness recount. No change to `play/sixways-core.js`. No
   weaker local copy of the gates.
2. **Report `outputKind`.** `v2-bit-identical`, `v3-seeded`, or
   `offline-only`. If a seed no longer regenerates today's v2
   board, say so and sketch the v3 share-code version stamp or
   the explicitly stored pool record (givens, links, solution,
   generator id). Bit-identical output is optional.
3. **Compare on the same command.** Same seeds, same budgets.
4. **Primary score, in order:**
   - More independently accepted boards on 90-hard inside the
     300 s box than the v2 baseline.
   - Then more accepted boards on 90-expert inside its box.
   - Then lower median time-to-accept on 60-hard, without
     accepting fewer 60-hard boards than baseline.
5. **No silent quality drop** on 36-expert, 60-medium, or
   90-medium: accepted boards still verify, and accept counts
   do not collapse.
6. Honest n, timeouts, and extrapolation. A strategy that fails
   with evidence is a successful Stage 2 report.

v2 baseline, `--mode stage2`, wall **508.9 s**
(`results/stage2-baseline.json`):

| Cell | Attempts | Accepted | Time to accept median (range) | Gate 6 | Gate 4 | Timeouts |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| 36-expert | 6 | 4 | 1.33 s (403 ms–2.10 s) | 2 | 0 | 0 |
| 60-medium | 4 | 4 | 2.59 s (173 ms–7.70 s) | 0 | 0 | 0 |
| 60-hard | 4 | 3 | 11.39 s (8.68–43.93 s) | 1 | 0 | 0 |
| 90-medium | 3 | 2 | 23.12 s (22.52–23.73 s) | 0 | 0 | 1 |
| 90-hard | 4 | 0 | — | 4 | 0 | 0 |
| 90-expert | 3 | 1 | 70.59 s (n=1) | 2 | 0 | 0 |

On this bar, a Stage 2 generator that independently accepts even
one 90-hard board inside the 300 s box beats the v2 baseline's
0/4. That is a low bar on purpose: the default and stage2 boxes
are short, and 90-hard accepts are rare for v2 on these seeds.

### Interface

Implement `INTERFACE.md`. The harness calls `generate(request)`
once per seed. Optional `stats` are stored and ignored for
acceptance.
