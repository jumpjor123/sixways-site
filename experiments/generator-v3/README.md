# Generator v3 — Stage 1 profiling harness

Experiment only. **Not merge-ready for production.** No production
wiring, no pool-file changes, no deploy.

`play/sixways-core.js` is untouched. v1 seeded generation stays
frozen.

## What is here

| File | Role |
| --- | --- |
| `INTERFACE.md` | Contract Stage 2 generators must implement. |
| `harness.mjs` | Shared benchmark. Independently verifies every board. |
| `v2-baseline.mjs` | Baseline adapter around the shipped v2 pipeline. |
| `v2-instrumented.mjs` | Timed copy of v2 carve / post-process / candidate loop. |
| `verify.mjs` | Core `evaluateGates` + uncapped uniqueness recount. |
| `self-test.mjs` | Identity check plus two deliberate cheats. |
| `PROFILE.md` | Where the time goes, and the Stage 2 bar. |
| `cells.mjs` | Frozen seeds and time boxes. |

## Copied core code

`v2-instrumented.mjs` copies these symbols from
`play/sixways-core.js` and adds timers / node counters:

- `carveAndProveSeeded`
- `v2Count`, `v2Proven`, `linkKeyCmp`, `v2PostProcess`
- `generateV2Board`

They were copied because the core closes over `makeSolver` and
keeps the post-process stages private, so an export wrapper cannot
attribute carve vs minimization vs corridor repair vs gate proofs.
The algorithm is unchanged. `self-test.mjs` checks bit-identity
against `generateSeededV2`.

Everything else is imported from the shipped core.

## Run

```
node experiments/generator-v3/self-test.mjs
node experiments/generator-v3/harness.mjs --quick
node experiments/generator-v3/harness.mjs
node experiments/generator-v3/harness.mjs --mode stage2 --json-out experiments/generator-v3/results/stage2-baseline.json
```

`--quick` is boxed to about 2 minutes. Default is boxed to about
20 minutes. Stage 2 agents run `--mode stage2` with their own
`--generator` and compare against the v2 baseline on the same
seeds.
