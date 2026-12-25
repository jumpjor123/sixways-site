<!-- MIRROR of jumpjor123/Sixways docs/DESIGN.md — do not edit here; edit canonical and re-copy. -->

<!-- Sixways DESIGN.md — canonical design document, adapted format (see METHOD.md).
     Canonical values are the iOS app's audited set (Sixways/Views/Palette.swift,
     1.0.3 snapshot, ~/workspace/sixways-103-assembly-2026-12-02/tree-main/) plus
     web-surface tokens only the web build carries (sixways-site/play/index.html).
     Four stores are checked against this table: site (sixways-site/styles.css),
     play (sixways-site/play/index.html), android (sixways-android/src/index.html,
     generated from the play page by sync-web.mjs, plus the native shell colour
     @color/sixwaysCream), and ios (Palette.swift).
     Every value below was read from those sources on 2026-12-04; anything marked
     INFERRED in the prose is a judgement call, not a sourced value.
     Check drift with tools/design_check.py. -->

---
version: sixways-1
name: Sixways
description: Hex-grid number-path puzzle. Warm cream paper, deep teal ink, one burnt-orange accent. Flat, quiet, no shadows — the app icon is the logo.
colors:
  brand:
    orange: "#CC520E"
    teal: "#0E636B"
    cream: "#F3EEE4"
  light:
    canvas: "#F3EEE4"
    surface: "#FCF9F3"
    surface-elevated: "#E8E1D3"
    border: "#D4CBB8"
    text-primary: "#0B2E33"
    text-secondary: "#466164"
    text-tertiary: "#5C7276"
    accent-primary: "#B44A0A"
    accent-primary-ink: "#FFFDF9"
    accent-text: "#A84209"
    accent-teal: "#0E636B"
    brand-orange: "#CC520E"
    hex-empty: "#FCF9F3"
    hex-given: "#E4DAC6"
    hex-filled: "#EFE7D3"
    hex-candidate: "rgba(204, 82, 14, 0.14)"
    hex-winlit: "rgba(224, 100, 31, 0.32)"
    hex-stroke: "#7E7460"
    hex-hole: "#F3EEE4"
    hex-hole-dot: "#C4B28F"
    hex-hole-shadow-opacity: "0.10"
    link-pending: "#D95D14"
    link-satisfied: "#0E636B"
    link-soft: "#D9825F"
    error: "#C42E22"
    error-surface: "#FCE5E2"
    scrim: "rgba(11, 46, 51, 0.42)"
  dark:
    canvas: "#0A2B2F"
    surface: "#11393E"
    surface-elevated: "#18494F"
    border: "#265D64"
    text-primary: "#F5EFE4"
    text-secondary: "#9EC1C4"
    text-tertiary: "#7FA5A8"
    accent-primary: "#F28232"
    accent-primary-ink: "#082124"
    accent-text: "#F28232"
    accent-teal: "#7DE2D6"
    brand-orange: "#E0641F"
    hex-empty: "#15454B"
    hex-given: "#225D64"
    hex-filled: "#17393F"
    hex-candidate: "rgba(242, 130, 50, 0.20)"
    hex-winlit: "rgba(240, 133, 76, 0.40)"
    hex-stroke: "#7FB0B8"
    hex-hole: "#0A2B2F"
    hex-hole-dot: "#F5EFE4"
    hex-hole-shadow-opacity: "0.35"
    link-pending: "#F58938"
    link-satisfied: "#7DE2D6"
    link-soft: "#E59A78"
    error: "#FF887A"
    error-surface: "#422226"
    scrim: "rgba(0, 0, 0, 0.55)"
  increased-light:
    border: "#BFB39A"
    text-secondary: "#374E52"
    text-tertiary: "#374E52"
    hex-stroke: "#6B6151"
    error: "#A82318"
  increased-dark:
    border: "#35707A"
    text-secondary: "#B9D6D9"
    text-tertiary: "#B9D6D9"
    hex-stroke: "#93BEC5"
    error: "#FF887A"
typography:
  display:
    fontFamily: ui-rounded, "SF Pro Rounded", system-ui, sans-serif
    fontSize: 3.2rem
    fontWeight: 800
    lineHeight: 1.08
    letterSpacing: -0.01em
    dynamicType: largeTitle
  headline:
    fontFamily: ui-rounded, "SF Pro Rounded", system-ui, sans-serif
    fontSize: 1.45rem
    fontWeight: 800
    dynamicType: title
  label:
    fontFamily: ui-rounded, "SF Pro Rounded", system-ui, sans-serif
    fontSize: 1.05rem
    fontWeight: 700
    letterSpacing: 0.01em
    dynamicType: headline
  body:
    fontFamily: -apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif
    fontSize: 17px
    fontWeight: 400
    lineHeight: 1.6
    dynamicType: body
  secondary:
    fontFamily: -apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.5
    dynamicType: subheadline
  caption:
    fontFamily: -apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.4
    dynamicType: footnote
  board-numeral:
    fontFamily: system-ui, sans-serif
    fontSize: 21px
    fontWeight: 700
    dynamicType: none (fixed — 21pt on 36/60-cell boards, 18pt on 90-cell)
rounded:
  sm: 6px
  md: 16px
  lg: 18px
  full: 999px
spacing:
  section: 26px
  gutter: 22px
  card-gap: 16px
  paragraph: 16px
motion:
  state-change:
    duration: 180ms
    delay: 0ms
    timingFunction: ease
components:
  button-primary:
    fill: "{colors.light.accent-teal}"
    text: "{colors.light.surface}"
    rounded: "{rounded.full}"
    padding: 13px
  button-accent:
    fill: "{colors.light.accent-primary}"
    text: "{colors.light.accent-primary-ink}"
    rounded: "{rounded.full}"
    padding: 13px
  card:
    fill: "{colors.light.surface}"
    stroke: "{colors.light.border}"
    rounded: "{rounded.md}"
    padding: 20px
  board-cell:
    fill: "{colors.light.hex-empty}"
    stroke: "{colors.light.hex-stroke}"
    text: "{colors.light.text-primary}"
  board-cell-given:
    fill: "{colors.light.hex-given}"
    stroke: "{colors.light.hex-stroke}"
    text: "{colors.light.text-primary}"
  board-cell-filled:
    fill: "{colors.light.hex-filled}"
    stroke: "{colors.light.hex-stroke}"
    text: "{colors.light.accent-teal}"
  board-cell-candidate:
    fill: "{colors.light.hex-candidate}"
    stroke: "{colors.light.hex-stroke}"
  board-hole:
    fill: "{colors.light.hex-hole}"
    dot: "{colors.light.hex-hole-dot}"
  link-pending:
    stroke: "{colors.light.link-pending}"
  link-satisfied:
    stroke: "{colors.light.link-satisfied}"
  pad-chip:
    fill: "{colors.light.surface}"
    text: "{colors.light.text-secondary}"
  pad-chip-placed:
    fill: "{colors.light.surface}"
    text: "{colors.light.accent-teal}"
  pad-digit-unplaced:
    text: "{colors.light.text-tertiary}"
deltas:
  - "brand-orange | ios | all | absent | The icon orange is not a Palette.swift token; iOS UI uses accent-primary (its deepened derivative) and link-pending. Registered 2026-12-04."
  - "hex-filled | ios | all | absent | Web-surface token: the play page tints player-filled cells; iOS carries no fill-step token and renders placed numerals in accent-teal on the empty fill. Registered 2026-12-04."
  - "hex-winlit | ios | all | absent | Web-surface token: the win-state lit tint exists only in the web build's vocabulary. Registered 2026-12-04."
  - "link-soft | ios | all | absent | Web-surface token: soft link tone used by web link rendering; iOS link states are pending/satisfied only. Registered 2026-12-04."
  - "scrim | ios | all | absent | Web-surface token: sheet scrim colour; iOS uses system materials for sheets. Registered 2026-12-04."
  - "hex-hole-shadow-opacity | ios | all | absent | Web rendering detail (inner-shadow strength of the centre hole); iOS draws the hole flat. Registered 2026-12-04."
  - "surface-elevated | site | all | absent | Marketing CSS carries no elevated step; its cards sit on surface with hairline borders. Registered 2026-12-04."
  - "text-tertiary | site | all | absent | Marketing CSS runs a two-level text hierarchy (ink / ink-soft); no tertiary role on that surface. Registered 2026-12-04."
  - "text-tertiary | play | all | absent | Play page runs a two-level text hierarchy; unplaced pad digits use ink-soft where iOS uses text-tertiary. Registered 2026-12-04; confirmed as a documented delta by Jordan's apply ruling of 2026-12-04."
  - "text-tertiary | android | all | absent | Android web UI is generated from the play page (sync-don't-fork) and inherits its two-level text hierarchy; unplaced pad digits use ink-soft where iOS uses text-tertiary. Registered 2026-12-04 under the same ruling as the play delta."
  - "link-satisfied | site | light | absent | The marketing hero board's solution-path stroke (#0E636B, the canonical value) is set in the page markup (sixways-site/index.html), not in styles.css; styles.css carries only its dark remap. Registered 2026-12-04."
---

## Overview

Sixways is a hex-grid number-path puzzle: connect 1 to N through every cell,
exactly one solution. The visual identity comes from the app icon — a cluster
of cream hexagons on deep teal with a burnt-orange dotted path — and the rule
is absolute: **the app icon is the logo everywhere**; there is no separate
wordmark artwork and no badge variant.

The feel is warm paper: a cream canvas, teal ink, one orange accent,
hairline borders, generous whitespace. Nothing glows and there are no
shadows. It should read like a well-printed puzzle page that happens to be
software. The one material exception is Liquid Glass on iOS controls and
the board frame (Jordan's ruling, December 2026; see Liquid Glass below) —
glass is chrome, never the page. Dark mode is the same world at night — deep teal
canvas, cream text — driven by the device preference only; there is no
manual theme toggle.

This file is the canonical design document (method: METHOD.md). Where code
and this file disagree, the disagreement is drift: it gets closed or it gets
registered in the Documented Platform Deltas — never left silent.

## Colors

Three brand colours do everything: warm cream, deep teal, burnt orange.

- **Brand orange (#CC520E):** the icon orange. The single accent — links
  between cells (diamonds), the win moment, the outbound call to action.
  On filled buttons the value deepens to {colors.light.accent-primary}
  (#B44A0A) so cream text clears WCAG AA 4.5:1; small inline orange text
  uses {colors.light.accent-text} (#A84209) for the same reason. In dark
  mode the accent lifts to {colors.dark.accent-primary} (#F28232) and its
  ink inverts to near-black teal (#082124). The brand orange itself lifts
  on the web surfaces to {colors.dark.brand-orange} (#E0641F) in dark
  mode; iOS does not carry the brand-orange token (registered delta) and
  lifts through accent-primary instead.
- **Brand teal (#0E636B):** deep teal. Player-placed numerals, satisfied
  links, the primary button, selected states. In dark mode it lifts to
  {colors.dark.accent-teal} (#7DE2D6).
- **Brand cream (#F3EEE4):** the canvas in light mode; in dark mode the
  canvas becomes {colors.dark.canvas} (#0A2B2F) and the cream returns as
  the primary text colour.

Surfaces step tonally — canvas → surface → surface-elevated → parchment
(the given-cell tone, {colors.light.hex-given}) — separated by hairline
{colors.light.border}. Text is three levels: primary, secondary, tertiary;
tertiary exists for essential-but-muted text (unplaced pad digits) and is
held to the same 4.5:1 floor as all text (Palette.swift measures it at
4.85:1 light / 4.68:1 dark against its chip).

**Increased contrast** (iOS Increase Contrast setting) is a first-class
scheme here, not a footnote: five tokens carry variants in the
`increased-light` / `increased-dark` groups — border, text-secondary,
text-tertiary (which steps up to text-secondary's increased values),
hex-stroke and error. The web has no equivalent yet; if it gains one, it
follows the same five-token rule rather than restyling everything.

## Board Vocabulary

The board is the product; its colours are named tokens, not component
details.

- **Empty cell** — {colors.light.hex-empty}, one step above the canvas,
  stroked with {colors.light.hex-stroke}.
- **Given cell** — {colors.light.hex-given} (parchment); givens are the
  puzzle's furniture and never move or restyle. Every cell state carries
  a single border; a given's border is the same {colors.light.hex-stroke}
  at a heavier weight (2 against the standard 1.2), so the parchment
  fill plus the stroke weight are what mark a cell as given. There is no
  inner ring: the earlier inset second hexagon was removed 2026-12-07
  (Alexandre feedback Item 5 — the double border read as bulk).
- **Filled cell** — a cell the player has placed. On web it takes
  {colors.light.hex-filled}; on iOS it keeps the empty fill and the
  numeral carries the state (accent-teal). Both renderings are canonical;
  the difference is a registered platform delta. Like every other state
  it carries a single border, at the standard weight.
- **Candidate** — the valid-placement glow (Easy/Medium):
  {colors.light.hex-candidate}, a translucent orange tint. Orange, not
  teal — teal means *placed*.
- **Win-lit** — {colors.light.hex-winlit}, the win moment's tint (web
  vocabulary).
- **Stroke** — {colors.light.hex-stroke} (#7E7460 light). Raised in the
  Batch 18 HIG audit: the previous value measured 1.93:1 against the
  empty-cell fill, below the ~3:1 expected for essential graphical
  elements; the current light values measure 4.39:1 vs empty, 3.33:1 vs
  given. Never reintroduce the pre-audit value.
- **Centre hole** — the removed centre cell is a true hole, drawn in
  {colors.light.hex-hole} (exactly the canvas tone against the surface
  card) with a single centre dot in {colors.light.hex-hole-dot} echoing
  the icon's dotted path. It never renders as an empty cell.
- **Links** — the pre-given linked pairs (players call them diamonds; UI
  copy says links): pending in {colors.light.link-pending}, satisfied in
  {colors.light.link-satisfied}. Web also carries a soft link tone
  ({colors.light.link-soft}) for its link rendering.
- **Candidate pad** — pad digits are essential text, never decorative:
  unplaced digits in {colors.light.text-tertiary} (still ≥4.5:1 on their
  chip), placed digits in {colors.light.accent-teal}.

## Typography

Two voices, both system fonts — there is no bundled typeface.

- **Rounded** (ui-rounded / SF Pro Rounded stack) for display, headlines,
  the brand, buttons and step numerals: the game's voice, friendly and
  geometric like the hexagons.
- **Text** (SF Pro Text stack) for body copy at 17px / 1.6: the explainer's
  voice, set like a printed page.

Each type token records its web size and its SwiftUI Dynamic Type style in
the front matter (`dynamicType:`). INFERRED: the style-name mapping
(display → largeTitle, headline → title, label → headline, secondary →
subheadline, caption → footnote) is a judgement call from the app's style
usage counts, not a mapping written in source. The one hard rule from
source: **board numerals do not scale** — they are fixed system sizes,
21pt on 36/60-cell boards and 18pt on 90-cell boards, switched by cell
count. Never set board numerals in a decorative face, and never
letterspace them.

## Layout

One column, centred, with air around it. Web content measures 680px
(1120px on wide screens, prose capped at 780px); the play column is 760px
and the play screen never scrolls — the board flexes to fit exactly one
viewport. Sections are separated by hairline borders with {spacing.section}
of air above and below; cards in a grid sit {spacing.card-gap} apart;
headings sit 16px above their content.

Touch targets never go below a 24px hit area on any platform — that floor
is enforced by the layout-proof gate, not by taste.

## Elevation & Depth

There is none, deliberately. No shadows, no blur. Hierarchy is tonal:
canvas → surface → surface-elevated → parchment, separated by hairline
borders. If a design seems to need a shadow, it needs a border or a tonal
step instead. (The web board's centre hole carries an inner-shadow
*rendering detail* — {colors.light.hex-hole-shadow-opacity} — which is a
drawing technique for the hole, not elevation.) Liquid Glass is not
elevation either: it is the system material for controls and the board
frame only, under the rules below.

## Liquid Glass (iOS)

Jordan approved Liquid Glass throughout the iOS app in December 2026, with
variant B — subtle frame, solid hexes — merged 24 December 2026 after
cross-family review. The rules that ruling carries:

- Glass belongs on controls and the board frame: toolbar, timer/hex pill,
  tray and rail chrome. The board itself stays solid — hexes are solid
  fills, never glass, so numerals and state colours read at full contrast.
- Glass never becomes a sheet background. Build 191 device QA showed muddy
  dark-mode sheet colours and a double-surface close button; sheets keep
  tonal surfaces from the palette, one surface per sheet, one close control.
- The logo stays outlined with no wordmark beside it, glass or not.
- Dark mode is the gate: every glass change is checked on device in dark
  and light before release, because glass over the deep-teal canvas is
  where contrast fails first.
- Android and web do not imitate glass. They keep tonal hierarchy; the
  material difference is a platform delta, not drift.

## Shapes

Hexagons first: cells, the step-number badges (hexagon clip-path), the icon.
Rectangles are soft — cards at {rounded.md}, board cards at {rounded.lg},
buttons are full pills ({rounded.full}). The only sharp small radius is the
focus outline at {rounded.sm}. Never mix sharp-cornered containers into a
view; never round a hexagon.

## Motion & Micro-interaction

Motion is a light switch, not a door closing. Interactive feedback uses
{motion.state-change} (180ms, ease) — button colour and a 1px lift on hover.
Nothing loops, nothing bounces, nothing animates for decoration. Honour
prefers-reduced-motion.

## Voice & Content Strategy

Product surfaces only — app UI, site copy, store copy, share text.

- **Tone:** plain, warm, exact. No hype, no exclamation marks, no
  "revolutionary". State what the thing does.
- **Terminology (binding):** the board is a « plateau » in French, never
  « grille »; Daily Race is « Défi du Jour »; in French, *chiffre* is a
  single digit only — multi-digit values are *nombres*. In English the
  pre-given linked pairs are "links" (players call them diamonds; UI copy
  says links).
- **Promises kept verbatim everywhere:** no ads, no tracking, one optional
  one-time unlock, founding testers get the full game free.
- **Share copy is frozen** (menu share, win share, daily share strings were
  ruled once and ship verbatim; do not re-draft them).
- **Buttons name the outcome:** "Become a tester", "Join the test on
  Google Play", "Give feedback (60 seconds)" — verb first, never "OK" or
  "Submit".

## Components

Component definitions live in the front matter and reference tokens — a
component never restates a raw value. Our format extends Google's property
vocabulary with `fill`, `stroke`, `text` and `dot`, because the board cell
(the product's central component) has a stroke and states that the stock
vocabulary cannot express; state variants are separate named components.

- **Buttons** → primary is teal, pill, rounded-type label; accent is the
  deepened orange ({colors.light.accent-primary}, not the brand orange)
  and is reserved for the one action that leaves the product (store/test
  links). Hover deepens the fill one step (#0A4E54 on teal) and lifts 1px.
- **Cards** → surface fill, hairline border, {rounded.md}, flat. The
  highlighted plan card takes a 2px teal border and a 5% teal tint.
- **Board cells** → `board-cell`, `board-cell-given`, `board-cell-filled`,
  `board-cell-candidate`, `board-hole` — see Board Vocabulary.
- **Links** → `link-pending`, `link-satisfied`.
- **Number pad** → `pad-chip`, `pad-chip-placed`, `pad-digit-unplaced`:
  digits are essential text at every state (see Board Vocabulary).

## Documented Platform Deltas

The register in the front matter (`deltas:`) is the machine-readable
record; this section is its human face. A delta is a *deliberate*
difference with a reason. Anything not listed here and not matching the
canonical table is drift (see METHOD.md, drift policy).

- **iOS does not carry the web-surface tokens** — hex-filled, hex-winlit,
  link-soft, scrim, hex-hole-shadow-opacity. The web build's rendering
  vocabulary is finer-grained than the app's; iOS renders the same states
  with the shared tokens (placed numerals in accent-teal, sheets in system
  materials, the hole drawn flat).
- **iOS does not carry brand-orange as a token** — the icon orange lives
  in the icon; iOS UI uses accent-primary and link-pending, its
  derivatives.
- **Marketing CSS (styles.css) does not carry** surface-elevated or
  text-tertiary: that surface runs a two-level text hierarchy and a
  two-step surface ladder, by design of its simpler page types.
- **Play page does not carry text-tertiary** (registered 2026-12-04,
  confirmed as a documented delta by Jordan's apply ruling the same day):
  its unplaced pad digits use ink-soft where iOS uses the dedicated
  tertiary step. The Android web UI inherits this from the play page.
- **Marketing styles.css does not carry the hero board's light
  link-satisfied stroke**: the value (#0E636B, canonical) is set in the
  page markup (`sixways-site/index.html`); styles.css carries only its
  dark remap. A checker-scope fact, recorded so it is not misread as an
  absence.
- **Dark brand-orange is canonicalised at #E0641F** (Jordan's ruling,
  2026-12-04): the web surfaces' dark lift of the brand orange is the
  canonical value; iOS is unaffected — it does not carry the token and
  lifts through accent-primary dark (#F28232).

The Android app is a fourth store, not a fork: its web UI is generated
from the play page by `sixways-android/tools/sync-web.mjs`
(sync-don't-fork), so it carries the play token set and the play deltas.
Its native shell paints `@color/sixwaysCream` from the canvas token
(light #F3EEE4 in `res/values/`, dark #0A2B2F in `res/values-night/`),
and the checker verifies those carriers too. The packaged copy under
`android/app/src/main/assets/public/` is a build artifact of the source
and refreshes at build time.

## Do's and Don'ts

- Do use the app icon as the logo, unmodified, everywhere a logo appears.
- Do keep orange scarce: links, the win moment, the one outbound action.
- Do hold every text colour to WCAG AA on its actual background, in both
  schemes and under increased contrast — the palette's deepened
  light-mode accents exist for this.
- Do update this file in the same change as any token change, and run
  `tools/design_check.py` before a palette or type change ships.
- Don't add shadows, gradients or glows. Glass only where the Liquid
  Glass rules above put it — controls and board frame, never sheet
  backgrounds, never hexes, never imitated on Android or web.
- Don't introduce a new colour without adding it here first.
- Don't use a colour from the wrong scheme's group (dark-canvas values
  are not light-mode accents).
- Don't re-draft the frozen share strings or the four promises.
- Don't ship a layout change without the layout-proof run (device matrix,
  24px floor, golden diffs).
- Don't ship brand material from any asset other than the genuine shipped
  icon (brand-asset provenance rule).
