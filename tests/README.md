# Sixways site tests

Run from the repository root:

```sh
npm test
```

The suite uses Node's built-in test runner and `node:sqlite` (Node 24+
release candidate). It does not
call the live counter, does not change production files, and does not add
a deploy or build step.

Coverage lives in the pull request that introduced this suite.
