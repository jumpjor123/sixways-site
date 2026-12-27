# Sixways site review rules

These rules come from real incidents in this codebase. Flag violations plainly, with the file and line.

- **Concurrency:** flag any read-modify-write on shared state (KV, JSON files, ledgers). The counter lost about 40% of events this way in December 2026; atomic increments or locked writes only.
- **Instrumentation twins:** events that fire together (a play and its experiment twin) must not be able to overwrite each other, and a success response must mean the write landed.
- **Privacy contract:** flag any counter event added, renamed, or widened without a matching `privacy.html` change in the same PR. The counter sends bucketed event names only — flag identifiers, referrers, raw times, or board data in any payload.
- **Experiment hygiene:** flag changes to live experiment event names, arm assignment, dismissal keys, or arm copy in English unless the PR says the experiment is being restarted.
- **Naming:** the French Daily is « Défi du Jour ». Flag « Course du jour », « course quotidienne », and any appearance of the former product name anywhere, including comments and commit messages. Share strings are frozen as shipped; flag edits to them.
- **French QA:** French player-facing copy needs native-speaker QA before shipping. Flag a PR that changes French strings without saying so.
- **Clean links:** flag `?src=` tags in text a human reads. Visible addresses use sixways.app/ig, /yt, /x (+/test).
- **Android ripple:** `play/sixways-core.js` and page functions like `showWin` are synced and pinned by the Android repo. Flag core logic changes, pin-sensitive renames, or counter-tag reshapes that don't note the Android re-sync.
- **Cache and delivery:** revised media needs a new filename; flag in-place replacement of assets visitors may have cached.
- **Layout:** flag geometry, breakpoint, or inset changes without device evidence, hit areas under 24px, and `white-space: nowrap` chips that French text can push past a 360px viewport (the board-status error already sits about 2px past each edge).
- **Tests:** the Node suite must pass. Flag production changes with no test change where behavior moved, and tests weakened to make a failure disappear.
- **Claims:** flag PR descriptions that assert runtime, live-site, or on-device behavior from a compile or local run alone. This repo is public: flag figures, codes, or secrets in diffs and PR text.
