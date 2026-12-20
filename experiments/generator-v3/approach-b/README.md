# Approach B, randomised

The by-construction generator from the v3 experiment (PR #7), carried
over here with its pattern artifacts fixed, because the generation
pilot needs a base that doesn't print the path search into its
solutions. Only the generator came across; the harness and results
stay on that branch, and those results describe fingerprinted paths,
so don't quote them for this version.

What changed: paths come from the core's backbite-randomised finder,
the edit orders that leaned one way are shuffled, and boards are
stored-record only with no share-code identity. The header of
`generate.mjs` has the details.

Before any batch from this generator fills a pool, run it through
`node tools/generation/artifact-test.mjs <batch.json>`.
