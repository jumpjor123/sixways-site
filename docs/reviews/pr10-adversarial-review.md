# PR #10 adversarial review

Independent review of [PR #10](https://github.com/jumpjor123/sixways-site/pull/10) (`pool-schema-labels-2026-12-20` against `main`). Production code was not changed. This review adds probing tests in `tests/pr10-adversarial.test.mjs`.

**Verdict: mergeable with fixes.**

The schema split holds on the evidence below: identity stayed cell-for-cell identical to `main`, version-4 codes still name the identity cell, retired boards still open and never deal, and a loaded empty label does not fall through to the generator. Merge still needs the rulings PR #10 already listed, plus the test and residual-behaviour items ranked below. 1.0.5 is held; nothing in this review releases anything.

## What was compared

- `main` at `4b768a8` (pool format 1, stored version-4 boards).
- PR head at `964749e` (pool format 2, same boards and same labels).
- Identity fields checked record by record: `cell`, `index`, `side`, `diff`, `version`, `seed32`, `origin*`, `givens`, `links`, `solution`. Zero mismatches across 2,807 records. The ship suite pins a SHA-256 of that identity payload so CI does not need `origin/main`.
- `generateSeededV2`, `encodeBoardCode`, and `decodeBoardCode` bodies are unchanged from `main`.

## Test results actually run

Baseline on the PR head, before the new probes:

```
npm test
# tests 182
# pass 182
# fail 0
```

After adding `tests/pr10-adversarial.test.mjs`:

```
npm test
# tests 202
# suites 25
# pass 202
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

The first CI run of this review branch failed because two probes called `git show origin/main` on a shallow checkout. Those probes now pin the identity hash and refuse a format-1 clone of the shipped boards.

Additional regeneration checks run outside `npm test`, because a 90-cell seeded board takes about 25 seconds:

- All 1,170 version-2 boards of side 4 regenerated from `(side, originDiff, seed32)` and matched the pool record cell for cell. Failures: 0.
- A side-5 / side-6 sample also matched both the pool record and `main`'s `generateSeededV2`. Failures: 0.
- Version-1 pins for sides 4 and 5 matched `main`.

The ship suite regenerates every one of the 165 Easy-labelled origin Hard/Expert boards of side 4, plus one board of each larger size. It does not regenerate every 60- and 90-cell board.

No browser pass was run for this review. Page behaviour below is from source, extracted functions, and the Node suite.

## Attacks that held

### Identity versus `dealDiff` / retired / calibration

- Shipped records currently have `dealDiff === diff`, `retired === false`, and calibration `2026-12-20-score-bands`. That matches the PR claim that this change carries machinery, not new labels.
- A stored board whose identity cell is `4-expert` and whose current label is Easy still mints a version-4 code for `4-expert`. The old page mint (`played difficulty + pool index`) opens the other board when two cells share an index. That regression is real, and it is latent on the shipped pool because labels still match identity cells.
- Version-4 codes minted the way `main` minted them still open the same 280 stored boards.
- Relabelled and retired records still open from their codes and present `dealDiff`.
- The loader accepts `dealDiff !==` identity cell, which is the point of the schema. It still requires a real difficulty, a boolean `retired`, a non-empty calibration string, unique ids, and `nextId > max(id)`.

### Dealer tiers

- Eligibility is by size and current label, not identity cell.
- Retired boards stay out of tiers 1–3, including after a relabel.
- An empty label returns `[]` in every tier and does not leak another label or size.
- A thin label still recycles inside the dealable set. A single-board label still deals.

### Link versions

- Version 1 never consults the pool, even when the seed equals a version-2 pool record. The version-1 board and the version-2 pool board differ, so a pool hit would have been a silent substitution.
- Version 2 looks up `(side, originDiff, seed32)`, then presents `dealDiff`. Every origin/label mismatch in the shipped pool round-trips that way, including the 165 Easy-labelled origin Hard/Expert boards.
- Free-play version 3 still decodes as `future-version`.
- Version 4 looks up identity cell+index and requires a version-4 record. A version-4 code aimed at a seeded index returns null rather than opening the version-2 board.
- A version-2 code for a seed the pool does not hold still falls through to regeneration. A version-4 miss fails the link; it does not substitute.

### Corrupt, empty, and unloaded pools

- Format 1 (`main`'s shipped file), empty boards, truncated solutions, illegal givens, wrong header counts, missing `dealDiff`, non-boolean `retired`, and `nextId = 0` are refused. The previously loaded pool stays live.
- `setFreePool` does not check `sha256`. The page does, against both the file header and `FREE_POOL_SHA256`. A swapped file that fails the pin never reaches the core.
- The page `newGame` guard still surfaces a loaded empty label as an error and returns before pre-deal or `dealSeededV2`. `startPredeal` still returns once the pool is loaded.
- A pool that never loads still leaves the generator path in place. That is the PR's stated scope line.

### Restored sessions

- A `main`-era free session has `poolCell` / `poolIndex` and no `poolId`. `materializePuzzle` restores it, and `freeBoardCode` still mints the identity version-4 code.
- A restored seeded Easy board whose `seedDiff` is Hard still shares the origin code, and opening that code presents Easy from the pool.
- Link sessions store only the code. Reopening them goes through `openLinkBoard`, so they pick up the current label.
- Free-session restore rematerializes the snapshot, including the label saved in `diffKey`. See the proposal below.

## Mutation checks

Each mutation was applied alone, then reverted. Production files were restored afterwards.

Caught by the existing PR tests:

- Version-4 mint from played difficulty.
- Presenting identity `diff` instead of `dealDiff`.
- Dealing retired boards, including during recycle.
- Dealing by identity difficulty instead of `dealDiff`.
- Skipping version-2 pool lookup in the core.
- Minting seeded codes from the played label.
- Skipping the `nextId` check, allowing duplicate ids, or clobbering the prior pool on a failed load.
- Page empty-label guard removed; `startPredeal` allowed with a loaded pool; recent lists reverted to V2.

Caught only after the new probes:

- Version-2 lookup keyed by `dealDiff` instead of `originDiff`.
- Version-1 lookup consulting the pool by seed.
- Version-4 lookup accepting a version-2 record at that index.
- Page `openLinkBoard` skipping the pool for version 2. The original 165-board regression only exercised the core helper, so the Easy-as-Hard page bug could have returned without a failing test.

The shipped-pool round-trip alone does not catch a version-4 mint from played difficulty, because current labels still match identity cells. The synthetic relabel test is the one that catches it.

## Fixes needed, by severity

### High — must land or be ruled before merge

1. **Keep the page version-2 pool lookup pinned.** Production currently asks the pool for version 2 and version 4. The original suite would not have noticed if that page branch were removed. This review adds the pin; PR #10 should keep an equivalent assertion.
2. **Jordan's open rulings from PR #10**, still unresolved:
   - Recipients play a board under its current label.
   - `BEST_EPOCH` resets scores as well as times.
   - Empty-label copy reuses “Couldn't create a puzzle.”
   - Depth floor is only “more than zero.”
   - Generator still covers a pool that failed to load.
3. **Do not merge or ship this ahead of the held app release.** The PR itself says the web pool should not go live first. 1.0.5 is held.

### Medium — behaviour proposals, not silent fixes

These are proposals for Jordan. They are not shipped decisions.

4. **Restored free sessions keep the saved label; a fresh link open uses the current label.** After a later recalibration, a player who resumes yesterday's Easy board can keep Easy glow and scoring, while the same board opened from its share link presents the new label. Codes still name identity, so the board itself stays the same. Decide whether restore should refresh `dealDiff` from the pool.
5. **If the pool fails to load, version-2 links regenerate from origin difficulty.** The 165 Easy-labelled origin Hard/Expert boards would again open as Hard or Expert, glow included. That is the generator-fallback scope line. Confirm it, or keep a local label table for that offline path.
6. **Recent lists are keyed by current label.** A board dealt as Easy, then relabelled Medium, is absent from the Medium recent list and can be dealt again immediately under the new label. Ids make the history reusable; they do not carry a board's exclusion across labels.
7. **Android re-sync.** `play/sixways-core.js` changed. The page renamed `freePoolEligibleIndices` to `eligibleFreePoolRecords`. `showWin` kept its shape. Any wrap patch that pins the old name needs to follow.

### Low — hygiene, not merge blockers

8. The loader accepts a calibration string of only spaces. Shipped records are fine.
9. The loader checks that listed links are real consecutive edges. It does not require the full printed-link set. A truncated but otherwise valid link list can load. Hash pinning is the page's defence for the shipped file.
10. `play/test/free-pool.test.mjs` still expects format 1 and a hardcoded `/home/hatch/workspace/...` path. It is outside `npm test`.
11. French C1 drafts already on `main` still say « course quotidienne ». PR #10 did not introduce those strings. The new dormant `toastBestReset` French draft uses « Défi du jour » and still needs native-speaker QA before the epoch can bump.
12. Ids may be sparse. `nextId` only has to exceed the current maximum. That is compatible with never-reuse.

## What this review did not find

- No identity drift against `main`.
- No version-4 code that opens the wrong shipped board.
- No retired board that deals.
- No empty loaded label that silently generates.
- No version-1 link that opens a pool board.
- No restored `main`-era session that loses its share identity.
- No change to Daily keys, `BEST_EPOCH` (still 0), or share-string freeze.

## Recommendation

Treat PR #10 as **mergeable with fixes**: keep the identity/label split, add or keep the page-level version-2 lookup pin, and get Jordan's rulings before merge. Do not treat this review as approval to merge, deploy, or release.
