# Generator v3 experiment — module interface

This directory is an offline experiment. Nothing here is wired into
production, and `play/sixways-core.js` is not modified.

Stage 2 generators implement the interface below. The harness never
trusts a generator's own claims: every returned board is re-checked
with the shipped core's `evaluateGates` plus an uncapped uniqueness
recount.

## Module exports

A generator module (`.mjs`) must export:

| Export | Required | Meaning |
| --- | --- | --- |
| `id` | yes | Short string, e.g. `"v2-baseline"`. |
| `label` | yes | Human-readable name. |
| `outputKind` | yes | One of `"v2-bit-identical"`, `"v3-seeded"`, `"offline-only"`. |
| `generate(request)` | yes | Produce one candidate for one seed. See below. |
| `notes` | no | Free-text caveats (version stamp, stored-record needs). |

`outputKind` meanings:

- `v2-bit-identical` — for every `(side, diff, seed32)`, a completed
  run returns exactly the board `generateSeededV2` returns today.
- `v3-seeded` — a seed still names a board, but the board may differ
  from v2. Shipping this would need a v3 share-code version stamp
  (today `BOARD_CODE_VERSION` is 3 and free-play version 3 is
  rejected as future). Sketch that stamp in `notes`.
- `offline-only` — the generator is a pool filler. Pool records
  would store the finished board (givens, links, solution), not
  rely on regenerating from the seed. Sketch the record shape in
  `notes`.

## `generate(request)`

`request` is a plain object:

```
{
  side:     4 | 5 | 6,          // hex side; cells = 36 | 60 | 90
  cells:    36 | 60 | 90,
  diff:     "easy" | "medium" | "hard" | "expert",
  cell:     "4-easy" … "6-expert",
  seed32:   uint32,
  budgetMs: number,             // wall-clock budget for THIS seed
  core:     SixwaysCore         // shipped play/sixways-core.js
}
```

Return value:

```
{
  puzzle:  <core puzzle> | null,
  reason:  "board" | "timeout" | "exhausted" | "error",
  stats:   { ... } | undefined   // optional; recorded, never trusted
}
```

Rules:

1. Deterministic: the same `(side, diff, seed32)` and a budget that
   does not fire must return the same board.
2. `puzzle` uses the core shape: `cells`, `N`, `solution` (Map),
   `solByNum` (array), `givens` (Map cell→num), `givenByNum`
   (Map num→cell), `links` (Set of `"a-b"` keys with `a < b`),
   `side`, `diff`.
3. If `budgetMs` elapses before a board is proven, return
   `{ puzzle: null, reason: "timeout" }`. A budget may reject a
   seed; it must not change the board a completed run produces.
4. Returning a board that fails gates is allowed. The harness will
   reject it and count the failing gate. Do not mark a board
   accepted yourself.
5. Optional `stats` may include stage timings and solver-node
   counts. The harness copies them into the report for profiling
   and ignores them for acceptance.

## What the harness measures

For each cell, the harness walks a frozen seed list until the cell
time budget is spent. Per seed it:

1. Calls `generate` with the remaining seed budget.
2. Independently verifies the board (shape, Hamiltonian path,
   givens/links consistent with the solution, uncapped uniqueness
   `count === 1`, `evaluateGates(...).pass === true`).
3. Records accept or reject. Rejection buckets: `gate1`, `gate2`,
   `gate3`, `gate4`, `gate6`, `timeout`, `exhausted`, `malformed`.

Reported per cell:

- attempts, accepted boards
- time to accepted board: median, min, max (wall time from the
  start of the cell walk until that accept, including rejected
  seeds in between — the pool-fill cost)
- generation time of accepted boards: median, min, max
- rejection counts by gate and by timeout
- solver nodes per candidate and per accepted board
- independent verification result for every accepted board

`--quick` is time-boxed to about 2 minutes. Default mode is
time-boxed to about 20 minutes. `--mode stage2` is the frozen
comparison run defined in `PROFILE.md`.

## Running

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/harness.mjs --quick
node experiments/generator-v3/harness.mjs
node experiments/generator-v3/harness.mjs --mode stage2
node experiments/generator-v3/harness.mjs --generator path/to/yours.mjs --mode stage2
```
