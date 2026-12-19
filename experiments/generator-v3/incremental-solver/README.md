# Incremental solver — Stage 2 approach A

Experiment only. **Not merge-ready for production.**
`play/sixways-core.js` is untouched.

This folder keeps the v2 candidate walk (same RNG stream, same
path-only gate-6 filter, same carve repair shape, same post-process
edits) and replaces the uniqueness counter.

## Copied code

`pipeline.mjs` is copied from `../v2-instrumented.mjs`, which copied
`carveAndProveSeeded`, `v2Count`, `v2Proven`, `linkKeyCmp`,
`v2PostProcess`, and `generateV2Board` from `play/sixways-core.js`.
The copy exists because `makeSolver` is closed over inside the core.
The only substitution is the solver.

`solver.mjs` copies the core solver's `canPlace`, `connectedOK`,
`pruneOK`, and candidate generation, then adds:

- a sound distance prune to remaining givens
- a solution cache reused when clues only get tighter
- a deterministic restart finder used only after a carve-sized
  exhaustive search caps with fewer than two solutions

Finding two solutions is a sound `count >= 2`. The finder never
proves uniqueness.

## Run

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/incremental-solver/solver-check.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/incremental-solver/generator.mjs --json-out experiments/generator-v3/incremental-solver/results/stage2.json
```

Measured Stage 2 numbers are in `RESULTS.md`.
