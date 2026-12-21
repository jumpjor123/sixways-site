# Sixways site

Sixways is a hexagonal number-path puzzle. You fill the honeycomb with one unbroken chain of numbers, consecutive numbers have to be neighbours, and link diamonds force the path through them.

This repo is [sixways.app](https://sixways.app): the site, the free web player at [/play/](https://sixways.app/play/), and the game core the Android app syncs. The 36-cell board is free at every difficulty in the browser, and the apps add the larger boards through a one-time unlock. There are no ads and no subscription.

## Where things live

- `play/` — the web player, and `play/sixways-core.js`, which is the canonical game core. Android copies that file verbatim, so a core change here ripples outward.
- `index.html`, `privacy.html`, `support.html` and `fr/` — the site itself, in English and French.
- `tests/` — the test suite, including the guards on what gets published.
- `tools/` — publishing and maintenance scripts.
- `assets/`, `icons/`, `get/` and the short alias folders — images and the clean addresses people actually see, like sixways.app/ig.

The site is static files. `package.json` exists for tests, not for a build step.

## Working on it

```sh
npm test
```

Node 24.14 or newer. Run the tests before opening a pull request; they cover accessibility, aliases, publishing and the share-link and daily-pool contracts, and they're written to fail when production breaks rather than to describe it.

## Publishing

GitHub Pages serves an explicit allowlist, never the repository root. `tools/publish-site.mjs` names every file the site serves, and the tests fail when shipped code references a file the list doesn't carry. A new page or asset isn't live until it's added to that list. That's a deliberate guard, not an oversight to work around.

## Contributing

`AGENTS.md` carries the detailed guidance, and it's worth reading before a change. The short version:

- Never copy a published puzzle, and never use the former product name in code, metadata or copy.
- Share strings are frozen as shipped, because people already hold those links.
- French copy needs native-speaker QA before it ships. The Daily is « Défi du Jour ».
- The privacy pages are the public contract. If a change affects what's recorded, the privacy page changes in the same pull request.
- Layout changes need evidence at device-faithful sizes. A screenshot at raw screen size isn't proof.
- Core logic changes need an Android re-sync noted in the pull request.

## Privacy

The game doesn't ask who you are. What's recorded is described plainly at [sixways.app/privacy.html](https://sixways.app/privacy.html), and that page is the authority rather than this README.
