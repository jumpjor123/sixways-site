# Sixways site — guidance for coding agents

Sixways is a hex number-path puzzle: free app and web demo, one-time unlock for 60/90 boards, no ads, no subscription. Never use the former product name in code, metadata, copy, commit messages, or PR text, and never copy a published puzzle. This repository is public: code facts only, no figures, codes, or secrets.

## Hard boundaries
- Agents open pull requests and merge them when the change is reviewed, tests pass, scope is clean, and it touches no store submission, billing/entitlements, public copy needing QA, or live experiment; anything failing one of those tests, plus deploys beyond this repo's automatic Pages publish, store uploads, and repository settings, belongs to the maintainer. Merging is not releasing.
- Pages publishes an explicit allowlist, never the repository root: `tools/publish-site.mjs` names every file the site serves, and `.github/workflows/pages.yml` deploys only that artifact. A new page or asset isn't live until it's added to the list — the publish tests fail when shipped code references a file the list doesn't carry, and they refuse docs, counter, tools, tests, and agent guidance outright. The workflow's `include-hidden-files: true` is load-bearing, since the upload action would otherwise drop `.well-known/`.
- Commits use the GitHub noreply address, not a personal one. Set it per clone: `git config user.name jumpjor123` and `git config user.email 189556780+jumpjor123@users.noreply.github.com`. Shipped files carry no personal names either, comments included; the publish tests guard the names that used to be there, and new ones are on you.
- Run `npm test` before opening any PR; all tests must pass, and a proven production bug becomes a marked expected-failure plus a PR section, never a silent fix.
- Share strings are frozen as shipped. The French Daily name is « Défi du Jour » (capital J), never « Course du jour » or « course quotidienne ». French copy changes need native-speaker QA before they ship; say so in the PR.
- The counter records daily aggregate buckets only — no identifiers, referrers, boards, or raw times. Anything that would send more than a bucketed event name is out of scope by default. Counter writes must stay atomic (D1 increments); read-modify-write on shared state lost about 40% of events in December 2026.
- Privacy pages are the public contract: any counter event change must update `privacy.html` in the same PR, with French proposed and flagged for native QA.
- Visible addresses stay clean: sixways.app/ig, /yt, /x (+/test) for anything a human reads; `?src=` tags only where display text hides the destination.
- Experiment hygiene: do not change live experiment event names, arm assignment, or dismissal keys unless the task says so explicitly. "Not now" was promised as permanent.
- Layout changes need device evidence at device-faithful content boxes before they ship; a screenshot at raw screen size isn't proof. Hit areas stay at or above 24px.
- `play/sixways-core.js` is the canonical core the Android wrap syncs. Core logic changes ripple: note the Android re-sync in the PR. The Android page sync also pins page functions, so renaming or reshaping `showWin` or counter tags can block that sync — flag it.
- Published isn't served, and served isn't visible on a device. Never claim store availability from console or API state alone.
- Guidance lands on `main` or it doesn't exist. When a rule bites twice, it graduates into this file. Never hard-code volatile facts in docs; point at the source of truth instead.
