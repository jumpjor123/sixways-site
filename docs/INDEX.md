# Docs — sixways-site

The canonical Sixways documentation lives in the **jumpjor123/Sixways**
repo, `docs/` directory:

- `docs/DESIGN.md` — the single master design document (tokens + prose)
- `docs/GAME.md` — the game: mechanic, difficulties, Daily Race, sharing, unlock model
- `docs/GENERATION.md` — how boards are made and judged (gates 1–6)
- `docs/UI.md` — design-system map: the four token stores + the checker
- `docs/METHOD.md` — design governance: canonical/mirror rules, drift policy
- `docs/INDEX.md` — the full document index

This repo carries exactly one doc file: **`docs/DESIGN.md` in this
directory, a marked MIRROR** of the canonical file, because this repo's
token stores (`styles.css`, `play/index.html`) are governed by it.
Do not edit the mirror — edit canonical in jumpjor123/Sixways and
re-copy. Canonical always wins; a mirror is re-copied, never
hand-merged. `tools/design_check.py` (design workdir) verifies the
mirrors and reports STALE-MIRROR.
