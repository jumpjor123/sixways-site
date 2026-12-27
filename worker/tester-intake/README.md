# Tester-intake Worker (CI mirror)

Source mirror of the `sixways-tester-intake` Cloudflare Worker that
serves the tester signup page and intake API, kept here so its test
suite runs in this repo's CI (`npm test`). The deploy configuration
(routes, database binding, secrets) is deliberately not in this
public repo; deploys happen from the maintainer's workspace copy.
Keep this mirror in sync when the Worker changes: copy `src/`,
`test/`, and `schema.sql` over, then run the tests.

Run: `node worker/tester-intake/test/run.mjs`
