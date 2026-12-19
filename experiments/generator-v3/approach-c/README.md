# Approach C — search ordering and caching

Experiment only. **Not merge-ready for production.**
`play/sixways-core.js` is not modified.

This generator keeps the v2 candidate stream (same
`freeStreamSeed`, Hamiltonian paths, path-only gate-6 filter,
and `carveAndProveSeeded`) and changes what happens after a
carve:

- re-minimize links at the difficulty node cap, because v2's
  edit cap of 1200 leaves decorative diamonds on 60- and
  90-cell boards
- accept only when shipped `evaluateGates` passes
- keep walking the seed stream past v2's 48-path stop, until
  the harness budget fires
- cache uniqueness recounts inside a seed

`outputKind` is `v3-seeded`. A seed still names a board, but
the board may differ from `generateSeededV2`.

## Run

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --generator experiments/generator-v3/approach-c/generator.mjs --json-out experiments/generator-v3/approach-c/results/stage2-challenger.json
```

Compare against `experiments/generator-v3/results/stage2-baseline.json`.
Numbers from that comparison are in `RESULTS.md`.
