# Sixways site — guidance for coding agents

Sixways is a hex number-path puzzle: free app and web demo, one-time unlock for 60/90 boards, no ads, no subscription. Never use the former product name in code, metadata, copy, commit messages, or PR text, and never copy a published puzzle. This repository is public: code facts only, no figures, codes, or secrets.

## Hard boundaries
- Agents open pull requests. Merges, deploys, store uploads, and repository settings belong to the maintainer.
- Run `npm test` before opening any PR; all tests must pass, and a proven production bug becomes a marked expected-failure plus a PR section, never a silent fix.
- Share strings are frozen as shipped. The French Daily name is « Défi du jour », never « Course du jour » or « course quotidienne ». French copy changes need native-speaker QA before they ship; say so in the PR.
- The counter records daily aggregate buckets only — no identifiers, referrers, boards, or raw times. Anything that would send more than a bucketed event name is out of scope by default. Counter writes must stay atomic (D1 increments); read-modify-write on shared state lost about 40% of events in December 2026.
- Privacy pages are the public contract: any counter event change must update `privacy.html` in the same PR, with French proposed and flagged for native QA.
- Visible addresses stay clean: sixways.app/ig, /yt, /x (+/test) for anything a human reads; `?src=` tags only where display text hides the destination.
- Experiment hygiene: do not change live experiment event names, arm assignment, or dismissal keys unless the task says so explicitly. "Not now" was promised as permanent.
- Layout changes need device evidence at device-faithful content boxes before they ship; a screenshot at raw screen size isn't proof. Hit areas stay at or above 24px.
- `play/sixways-core.js` is the canonical core the Android wrap syncs. Core logic changes ripple: note the Android re-sync in the PR. The Android page sync also pins page functions, so renaming or reshaping `showWin` or counter tags can block that sync — flag it.
- Published isn't served, and served isn't visible on a device. Never claim store availability from console or API state alone.
