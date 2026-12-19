# Approach B — by-construction clue placement

Experiment only. **Not merge-ready for production.** No production
wiring, no pool-file changes, no deploy. `play/sixways-core.js` is
untouched.

This generator stops treating the gates as a rejection lottery.
It keeps Hamiltonian paths whose path-only gate-6 run leaves slack,
places a spread-satisfying given skeleton with gaps, drops a path
as soon as that skeleton already fails gate 6, proves uniqueness
with givens that keep the run under the tier limit, and uses links
only as a last resort. The shipped `evaluateGates` check is the
backstop.

`outputKind` is `v3-seeded`: a seed still names a board, but not
today's v2 board.

No core symbols were copied. The module imports the shipped core.

## Run

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/approach-b/generate.mjs --json-out experiments/generator-v3/approach-b/results/stage2-challenger.json
```

Numbers and the verdict live in `RESULTS.md`.
