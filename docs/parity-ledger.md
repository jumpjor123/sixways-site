# Sixways parity ledger

Read-only audit of feature parity across the native iOS app, the Android Capacitor wrap, and the web player / marketing site.

**Audit date:** 2026-12-19  
**States used in every cell:** `present` · `absent` · `present-but-different` · `n/a`

| Repository | Role | Audited HEAD |
|---|---|---|
| `jumpjor123/Sixways` | Native iOS (SwiftUI). Marketing version **1.0.4** (`project.yml` `MARKETING_VERSION`). | `589c4d1f64b50dc0a7b18fa298032bc8b5c39161` (2026-12-10, “Build 103: error-marker fix…”) |
| `jumpjor123/sixways-android` | Capacitor wrap of the web core. **1.0.29 / versionCode 33** (`android/app/build.gradle`). | `343d49ac9f1f412c0f22b6d6a696fbf739dc57d4` (2026-12-09, “vc33 / 1.0.29 — FR glow hint copy”) |
| `jumpjor123/sixways-site` | Marketing site, free web player, funnel counter. | `e12c9365ac0873ba6ade02655b408e2ee2d8a528` (2026-12-19, “Clean source aliases /ig /yt /x…”) |

Each HEAD above is also `origin/main` of that repository at audit time. This ledger describes those three trees and nothing later.

Evidence form: `repo` · `path` · symbol, string, hash, or commit. For an absence, the search terms are named.

---

## Coverage statement

**Examined directly**

- Game-core constants and Daily routing in `sixways-site/play/sixways-core.js` and the Swift ports (`Difficulty.swift`, `PuzzleGenerator.swift`, `DailyRace.swift`, `PuzzleGates.swift`, `ScoreStore.swift`, `BoardCode.swift`).
- Byte identity of `sixways-core.js` (Android vs site) and of both pool JSON files (all three repos), by MD5 / SHA-256.
- Play-page strings, share handlers, tutorial gates, error-marker CSS, C1 block, and counter call sites in `play/index.html` and Android `src/index.html`.
- iOS localization source of truth `Sixways/Core/Localization.swift` plus catalog pins in `harness/main.swift`.
- Unlock / restore / share-link exemption on iOS (`UnlockStore.swift`, `GameViewModel.swift`) and Android (`app-config.js`, `PlayBillingPlugin.java`, `src-bridge/bridge.js`, `tools/patches.mjs`).
- Deep-link wiring: iOS entitlements + `ShareLinkOpenPolicy.swift`; Android `AndroidManifest.xml` + bridge `appUrlOpen`; site `.well-known/apple-app-site-association` and `assetlinks.json`.
- Counter contract (`counter/README.md`, `assets/count.js`, `assets/vitals.js`, `counter/worker.js`) against `privacy.html` / `fr/privacy.html`.
- Git history for the named recent fixes (counter race, clean aliases, error-marker, FR glow hint, tutorial recurrence).
- Android sync pins, patch anchors, page-function pins, and whether a current `sync-web.mjs` run can succeed against this site HEAD.
- Case-insensitive search for a former product name across all three trees (locations listed in §8; the token itself is omitted here).

**Inferred, not executed**

- That a board code minted on one platform opens on the others. Inference rests on: identical core MD5, identical pool file hashes, identical share-link golden vectors (`play/test/share-link-vectors.json` SHA-256 `b092781d23abd3bba5037391eca5dd7077a5c846753c1545fa043acde2098abd` equals `Sixways/harness/share-link-vectors.json`), and matching codec comments. The Swift harness and the site Node suites were **not** re-run in this audit.
- That iOS `gate6Limit` (`Int(base * sqrt(n/36) + 0.5)`) and JS `Math.floor(base * Math.sqrt(N/36) + 0.5)` agree for N ∈ {36, 60, 90}. The formulas were compared; boards were not regenerated.
- That Android `SixwaysCount(...)` call sites are inert because `count.js` is stripped. The generated page still contains the guarded calls; `window.SixwaysCount` is undefined unless a script defines it. No device run was made.
- App Store / Play Console live metadata. Store-facing claims below are taken from in-repo listing packs and site HTML, not from the live stores.

**Not examined**

- Signed IPAs / AABs, Play Console, App Store Connect, live `sixways.app` responses, or a real-device share-link round trip.
- Pixel layout, draw-lens gesture timing, or WebView performance.
- Full EN/FR key-by-key diff of every iOS catalog entry against every web `STR` key (spot-checked the moments named in the brief; a complete string census was not produced).
- iOS `www/` leftover web tree beyond the former-name search.
- Whether Play Billing still functions with `INTERNET` stripped (manifest comment asserts IPC; not verified on device).
- Counter live counts. The README’s historical loss figures are operational notes, not re-measured here.

This audit does **not** claim a complete map of every UI string or every layout patch. It does claim a checked map of the items named in the brief, with the gaps above.

---

## Shared-core identity (the copies that must match)

| Artifact | Site | Android | iOS | Match? |
|---|---|---|---|---|
| `sixways-core.js` MD5 | `dd2fbf3d6e1bcdc592f517c9fad419ae` (`play/sixways-core.js`) | same (`src/sixways-core.js`) | n/a (Swift port) | Android = site. Pin in `sixways-android/tools/sync-web.mjs` `EXPECTED_CORE_MD5`. |
| Daily pool file SHA-256 | `bb825b3c88c530f12943932744ea8047f1ea591cb4ad00ba14bb2087d2bb1f53` | same | same (`Sixways/daily-pool-v1.json`) | All three byte-identical. Payload pin `0fe139168bdbcd8fb04097b5684661ca5a4fe9d5b8bdcbb39714a8bd0ce45df4`. |
| Free Play pool file SHA-256 | `a06771fdcd718289ea86850f35e2b30130b709e5754e144287a6610e3687abff` | same | same | All three byte-identical. Payload pin `3faacbd0da7736fac85710145e24ef37af5b0866bd68b69dfaafafcaa63d4c6b` (2,527 boards). |
| Share-link golden vectors | `play/test/share-link-vectors.json` | uses the same core | `harness/share-link-vectors.json` | File SHA-256 identical across site and iOS. |

Android’s **page** (`src/index.html`) is **not** a current patch of site `play/index.html`. See §7.

---

## 1. Game rules and content

### 1.1 Board sizes

| Item | iOS | Android | Web |
|---|---|---|---|
| Sizes 36 / 60 / 90 (side 4 / 5 / 6, centre cell removed) | present | present | present |
| Evidence | `Sixways` · `Sixways/Core/Difficulty.swift` · `BoardSize` `.small=4` → 36, `.medium=5` → 60, `.large=6` → 90; `HexGrid.build` skips `(0,0)` | `sixways-android` · `src/sixways-core.js` · `buildGrid` comment “36 / 60 / 90 cells” (byte-identical to site core) | `sixways-site` · `play/sixways-core.js` · `buildGrid` L13–14 |

### 1.2 Difficulties and generator targets

Player-facing tiers on every platform: Easy, Medium, Hard, Expert.

Target fractions (carve before repair). A one-given difference would be drift; the fractions match.

| | Easy | Medium | Hard | Expert |
|---|---|---|---|---|
| givenFrac | 0.19 | 0.13 | 0.08 | 0.055 |
| linkFrac | 0.26 | 0.16 | 0.09 | 0.05 |
| solver cap | 500000 | 500000 | 650000 | 800000 |

Evidence: `Sixways` · `Difficulty.swift` · `givenFraction` / `linkFraction` / `solverCap`; `sixways-site` · `play/sixways-core.js` · `DIFFS`. Android inherits the site core.

Rounded carve targets (`max(2, round(N * givenFrac))` givens including endpoints 1 and N; `round((N-1) * linkFrac)` links):

| N | Easy g/l | Medium | Hard | Expert |
|---|---|---|---|---|
| 36 | 7 / 9 | 5 / 6 | 3 / 3 | 2 / 2 |
| 60 | 11 / 15 | 8 / 9 | 5 / 5 | 3 / 3 |
| 90 | 17 / 23 | 12 / 14 | 7 / 8 | 5 / 4 |

Evidence: `PuzzleGenerator.swift` `wantGivens` / `wantLinks`; core `generate()` / `carveAndProveSeeded`. Repair may raise clues (iOS repair cap 120). Served Free Play boards come from the frozen pool, whose observed given ranges sit above these targets; the pool files are byte-identical, so pool contents match.

Node cap: `max(150000, cap - (side-4)*125000)` on both ports (`Difficulty.swift` comment; core `generate()`).

Gate-6 run limits (Easy exempt): Medium base 9, Hard/Expert base 6, scaled by `sqrt(N/36)`. For 36/60/90 that is Medium 9/12/14 and Hard-Expert 6/8/9. Evidence: `PuzzleGates.gate6Limit`; core `gate6Limit`.

| Item | iOS | Android | Web |
|---|---|---|---|
| Four difficulties, matching fractions, caps, gate-6 | present | present | present |
| Candidate glow on Easy+Medium only | present | present | present |
| Evidence (glow) | `Difficulty.showsCandidateGlow` | page + core (synced) | `play/index.html` how-to / glow path; core behaviour |

### 1.3 Free vs unlock

| Item | iOS | Android | Web |
|---|---|---|---|
| 36-cell, all four difficulties, Daily: free | present | present | present |
| 60 and 90 behind the one-time unlock | present | present | n/a as a purchase; cards locked |
| Evidence | `UnlockStore.swift` `BoardSize.requiresUnlock` is true unless `.small`; paywall copy | `src/app-config.js` `productId`; `patches.mjs` `gate.card.60/90` keep cards enabled and gated; README “Free: the 36-cell board…” | `play/index.html` L1423–1425: 36 “Free”; 60/90 `locked` `disabled`, label **“In the iPhone app”** / FR **“Dans l'app iPhone”** (`sizeInApp`) |
| Share-link exemption (a linked 60/90 board opens without unlock, per board) | present | present | present |
| Evidence | `Puzzle.viaShareLink`, `GameSession.isShareLinkExempt`, `GameViewModel` restore/start guards | `openLinkBoard` does not consult `SixwaysGate`; comment “D6 exemption is per-board via the link only” (`src/index.html` ~4847) | same `openLinkBoard` comment (`play/index.html` ~4943); restore of a stored 60/90 session is refused (`side > 4`) |

Web lock copy still names only the iPhone app. Android also sells the 60/90 unlock. That is a store-facing claim drift (§2.3), not a rules drift: the web demo remains 36-only except via share link (`docs/GAME.md` in the iOS repo, “Web demo lock”).

### 1.4 Daily puzzle

| Item | iOS | Android | Web |
|---|---|---|---|
| Fixed board: 36-cell Medium | present | present | present |
| Epoch 2026-12-01, local calendar midnight | present | present | present |
| Cutovers: day &lt; 5 → v1; 5…61 → v2; 62…792 → pool; &gt; 792 → v2 | present | present | present |
| First completion is official; replays are practice | present | present | present |
| Evidence | `DailyRace.swift` `DailyConfig`; `PuzzleGenerator.dailyV2CutoverDay=5`, `dailyPoolCutoverDay=62`, `dailyPoolLastDay=792`; `DailyRacePolicy.recording` write-once | same core + pool files; page `recordingDaily` | core `DAILY_SIDE=4`, `DAILY_DIFF="medium"`, `dayNumberFor`, `generateDaily`; `play/index.html` write-once comment at `recordingDaily` |

Day-number seed: iOS `DailyRace.seed(forDayNumber:)` XOR `0x5369787761797321`; core `SEED_SALT` / `dailySeed`. Same constant.

Pool files match, so Daily boards for pool days match by construction. Pre-pool days depend on the Swift port matching the JS generator; that parity is asserted by the projects’ own harnesses and was not re-proved here.

### 1.5 Hints, error marking, input, undo, win

| Item | iOS | Android | Web |
|---|---|---|---|
| Hint places a correct number; cost 150; teaching order between-givens → link-forced → single-candidate, else fallback | present | present | present |
| Evidence | `GameSession.requestHint` / `teachingHint`; `ScoreStore.hintCost = 150` | page + core `HINT_COST = 150` | `play/index.html` `btn-hint`; core `HINT_COST` |
| FR glow-hint rename « la surbrillance » + deduction sentence | present | present | present |
| Evidence | `Localization.swift` `guide.glow_intro` (commit `8f981fd`, 2026-12-09) | `src/index.html` `guideGlowIntro` FR (commit `c52d0d1` / `343d49a`) | `play/index.html` `guideGlowIntro` FR (commit `88d38fb`) |
| Show Mistakes; Expert starts with mistakes hidden; charged mistake 25 | present | present | present |
| Evidence | `Difficulty.startsWithMistakesHidden`; `ScoreStore.mistakeCost = 25` | page `showErrors` / Expert default; core `MISTAKE_COST` | same page logic on current site |
| Error messages carry a warning-triangle (not colour alone) | present | **absent** | present |
| Evidence | `PlayChrome.swift` / `BoardStageView.swift` `exclamationmark.triangle`; commit `589c4d1` 2026-12-10 | `src/index.html` has `.hud-msg.warn { color: var(--error); }` and **no** `::before` triangle. Search: `hud-msg.warn::before`, `board-status.error::before` | `play/index.html` L323–342, commit `be57729` 2026-12-09 |
| Tap and Draw input; Draw is Free Play only (not Daily, not starter) | present | present | present |
| Evidence | `FeatureFlags.drawPathEnabled = true`; `drawAvailable` | `DRAW_PATH_ENABLED = true`; `drawAvailable()` | same flags on site page |
| Undo restores board; clock does not rewind | present | present | present |
| Evidence | `GameSession.undo` header: elapsed is monotonic | page undo comment (inherited; Android timer patches retired after the fix landed upstream) | `play/index.html` undo: “Undo never rewinds the live clock” |
| Daily undo does not restore hint/mistake counters | present | present | present |
| Win = full board, values 1…N once, consecutive adjacency, links consecutive | present | present | present |
| Evidence | `GameSession.isSolved()` | page `checkWin()` | page `checkWin()` |
| Scoring par table, hint 150, mistake 25, parTime = par×0.24, +2/s under cap par/4, floor 0 | present | present | present |
| Evidence | `ScoreStore.par` / `compute` | core `PAR_TABLE` / `computeScore` | same core |

Draw-mode **implementation** differs (iOS UIKit recognizer / draw lens vs web pointer path). That is a platform input convention. Availability rules match.

### 1.6 Tutorial / starter

| Item | iOS | Android | Web |
|---|---|---|---|
| Guided starter: 36 Easy, 10 givens, 11 links, targets 2 then 20 then 17, unranked | present | present | present |
| Evidence | `StarterPuzzle.swift` givens/links/targets | `src/index.html` `STARTER_GIVENS` / `STARTER_LINKS` / `GUIDE_TARGETS` | `play/index.html` same constants |
| Tutorial is opt-in; menu replay does not overwrite a stored “off” | present | present | present |
| Recurrence guards (invite at most once; coach dismissal persists; guide does not follow an abandoned starter) | present-but-different | present | present |
| Evidence | Start page replaced the Batch 11 alert (`ContentView.swift` comment; `StartPagePolicy.isFirstRun`). Coach dismissal `@AppStorage("sixwaysCoachDismissed")`. Search for `sixways.invite.shown` in iOS Swift: no hits — iOS never used the web invite banner. | `src/index.html` `sixways.invite.shown` + `hasCompletedPuzzle()`; synced in `bb34764` 2026-11-25 | `play/index.html` L6035–6037; commit `fda91bd` 2026-11-25 |

iOS first-run UX is a start-page “Your First Puzzle” card, not the web invite banner. Same opt-in rule, different chrome. Treated as platform convention unless a maintainer says the start page reintroduced recurrence.

---

## 2. Copy and localization

### 2.1 Daily’s French name

Required name: **« Défi du Jour »** (capital J, maintainer ruling 2026-12-20). Shipped strings below still read « Défi du jour »; that lowercase form is now a recorded gap, not the standard — closing it is a French-copy change needing native-speaker QA and an Android re-sync, and the frozen share headline stays frozen.

| Surface | iOS | Android | Web |
|---|---|---|---|
| Mode / menu / card | present — `menu.daily_race` FR `Défi du jour`; `daily.card_title` `Défi du jour · %@` | present — `STR.fr.modeDaily` `Défi du jour` | present — `play/index.html` `modeDaily`; `fr/index.html` “Une fois par jour, le Défi du jour” |
| FR Daily **share** headline | **present-but-different** — FR `share.daily` is the English template `🏁 Sixways Daily · %@ — …` | present — `🏁 Sixways · Défi du jour · {label} — …` | present — same as Android |
| C1 win-prompt FR drafts | n/a | n/a (C1 not in Android page) | **present-but-different** — `c1Prompt36` etc. say « une course quotidienne » / « la course quotidienne du jour » |

Evidence: `Localization.swift` L374; harness pin `sharepkg: daily template untouched` requiring FR `share.daily` identical to EN (`harness/main.swift` ~5447–5451); site `play/index.html` L2381 and L2225–2228.

Shipped chrome uses « Défi du jour » everywhere it is the product name. Two exceptions: the frozen iOS FR Daily share line, and the live C1 French drafts.

Search for `Défi quotidien`: no hits in shipped UI. `Course du jour` appears only in historical Android review markdown, not in `src/index.html`.

### 2.2 English / French pairs

| Item | iOS | Android | Web |
|---|---|---|---|
| Player UI localized EN+FR | present | present | present |
| Evidence | `Info.plist` `CFBundleLocalizations` en, fr; `Localization.swift` dual tables | `STR.en` / `STR.fr` in generated page | same tables on `play/index.html` |
| C1 prompt strings EN+FR | n/a | absent (not synced) | present (FR marked draft) |
| Android paywall strings EN+FR | n/a (native paywall keys) | present (`patches.mjs` `strings.en` / `strings.fr`) | n/a |
| FR share-invite wording | present-but-different: « Une grille Sixways pour toi … Une seule solution. » | present: « Un plateau Sixways pour toi … Une solution unique. » | same as Android |

iOS FR drafts are flagged `needs_review` / “pending Alexandre QA” in `Localization.swift`. Web FR share drafts carry the same pending-QA comment. Report the difference; do not treat either as the canonical freeze without a ruling.

A full key census of iOS catalog vs web `STR` was not produced (see coverage). Spot checks of Daily, share, glow, paywall, and tutorial moments are in this section.

### 2.3 Store-facing claims (apps vs site)

| Claim | iOS listing pack | Android README | Site |
|---|---|---|---|
| 36 free, all difficulties; unlock adds 60/90; $3.99 / 3,99 $ once | present (`store-listing.md`, `store-listing-fr.md`) | present | present (`index.html`, `fr/index.html`) |
| Daily Race / Défi du jour named | **absent** from the App Store description (search `Daily` / `Défi` in those listing files: no hits) | present | present |
| Family Sharing included | present (listing + paywall when `isFamilyShareable`) | **absent** from Android paywall strings (search `Family Sharing` / `Partage familial` in sixways-android: no hits) | present on the marketing pages (“Family Sharing is included” / « Partage familial inclus ») |
| No ads / no tracking / no subscription | present | present | present |
| Android availability | n/a | closed testing (README) | homepage: Android “not on the Play Store yet”, tester CTA |
| Web 60/90 lock label | n/a | n/a | “In the iPhone app” / « Dans l'app iPhone » — omits Android |

`docs/GAME.md` (iOS repo) states a Game Center Daily Race leaderboard `sixways.lb.daily`. `GameCenter.swift` only defines size boards `sixways.lb.cells36/60/90`. That is iOS docs-vs-code drift; Daily wins currently submit on the 36-cell size board (`WinRecorder` / default `leaderboardID`).

---

## 3. Share behaviour

Share strings are frozen on some surfaces. Differences are reported; this ledger does not propose unifying them.

### 3.1 Exact share strings

**Win, free play** (composed with link on the next line)

| | EN | FR |
|---|---|---|
| Web + Android | `This Sixways board took me {time}. Your turn:` | `Ce plateau Sixways m'a pris {time}. À toi de jouer :` |
| iOS | same EN (`share.win_took`) | same FR (`share.win_took`) |

Time units on this sentence: EN `2m 23s` / `47s`, FR `2 min 23 s` / `47 s` (web `fmtShareTime`; iOS share-time formatter). Daily share keeps the frozen `m:ss` clock.

**Win, Daily** (line 1 + app line + link)

| | EN line 1 | FR line 1 |
|---|---|---|
| Web + Android | `🏁 Sixways Daily · {label} — ⏱ {time} · Score {score} · 🔥 {streakPhrase}` | `🏁 Sixways · Défi du jour · {label} — ⏱ {time} · Score {score} · 🔥 {streakPhrase}` |
| iOS | `🏁 Sixways Daily · %@ — ⏱ %@ · Score %lld · 🔥 %@` | **same English line** |

App line, all platforms: EN `Sixways — the hex number-path puzzle` · FR `Sixways — le puzzle de nombres en hexagones`.

**Menu “Share This Puzzle”**

| | EN | FR |
|---|---|---|
| Web + Android | `A Sixways board for you: {cells} cells, {diff}. Exactly one solution.` | `Un plateau Sixways pour toi : {cells} cases, {diff}. Une solution unique.` |
| iOS | same EN | `Une grille Sixways pour toi : %lld cases, %@. Une seule solution.` |

Daily composition freeze: web comment “The Daily share string is frozen as shipped”; iOS harness “The daily composition is FROZEN (byte-identical to the shipped Nov 28 string)”.

Link trailer on every platform: `https://sixways.app/play/?b=<code>` (or bare `/play` if no code).

### 3.2 Board-code format

| Item | iOS | Android | Web |
|---|---|---|---|
| 40-bit payload, 8 Crockford Base32 + GF(32) check, display `XXX-XXX-XXX`, URL lowercase | present | present | present |
| Versions: v1 frozen, v2 generator, v3 pool dailies only | present | present | present |
| Evidence | `BoardCode.swift` header; `version = 3` | site core copied verbatim | `sixways-core.js` `BOARD_CODE_VERSION = 3`, `encodeBoardCode` |

A code from one platform opening on another is the intended contract (`docs/GAME.md`; Android README Daily parity). Golden vectors match between site and iOS harness. Live cross-open was not re-run.

### 3.3 Deep links / app links

| Item | iOS | Android | Web |
|---|---|---|---|
| Open `https://sixways.app/play/?b=…` in the installed app | present | present | present (the URL itself) |
| Evidence | `Sixways/Sixways.entitlements` `applinks:sixways.app`; site `.well-known/apple-app-site-association` paths `/play/*` | `AndroidManifest.xml` App Links `/play` and `/play/`, `autoVerify=true`; bridge `appUrlOpen` → `window.SixwaysOpenLink` | `intakeLink` reads `?b=` |
| Association file hosted | n/a (Apple fetches the site) | n/a | present |

AASA `appID` and assetlinks package name are public association records; fingerprints live in those files and are not repeated here.

Future-day Daily links are refused (`ShareLinkOpenPolicy.swift`; web `intakeLink`). Past days can open.

---

## 4. Monetization and entitlements

No credentials, keys, or tester codes are recorded here.

| Item | iOS | Android | Web |
|---|---|---|---|
| Product id `com.sixways.app.unlock` | present | present | n/a (no purchase) |
| Evidence | `UnlockStore.productID`; `store-listing.md` | `src/app-config.js` `productId` | size cards locked; no StoreKit/Play |
| Price presentation | present — StoreKit `displayPrice` in `paywall.unlock_price` `Unlock Full Game · %@`; listing $3.99 | present-but-different — fallback `Unlock — $3.99` / `Débloquer — 3,99 $`, live `Unlock — {price}` when Play returns a localized price | n/a |
| Restore | present — `UnlockStore.restore()` → `AppStore.sync()` + entitlement scan | present — paywall Restore → `queryPurchases` | n/a |
| What unlock opens | 60 and 90 boards; 36 + Daily stay free | same | n/a |
| Family Sharing | present when the live product says so | absent from paywall copy; Play family library not described in-repo | site claims Family Sharing for “the app” |
| Tester / promo unlock | present — `SIXWAYS_FULL_ACCESS` compile flag, Playgrounds preview only (`UnlockStore.swift` comment: never in App Store configs) | present — `testUnlockAll` default false; unlocked flavour overlay via `tools/enable-test-unlock.mjs`; store builds assert the flag off | n/a |
| Entitlement source of truth | StoreKit current entitlements; nothing cached in defaults | Play owned-purchases query; `SixwaysUnlocked` published by the bridge | n/a |

Platforms promise the same unlock contents (60 and 90). Price **presentation** differs by store convention (localized StoreKit/Play price vs a hard-coded fallback). Family Sharing is claimed on the site and iOS listing and is not claimed in the Android paywall — question for the maintainer (§9).

Web demo cannot buy the unlock. C1 treatment copy sends players to the App Store or the Android tester page.

---

## 5. Instrumentation and privacy

`counter/README.md` is authoritative for web events.

### 5.1 What the web counter records

Present on site HEAD (README table + `count.js` header): `visit`, `play`, `complete`, `store`, `test`, `shared`, `share`, vitals buckets `inp_*` / `lcp_*` / `cls_*`, `win_<size>_<tier>_<bucket>`, `win_daily_<bucket>`, archived `c1_*`, live restart `c1r_*`, `playpage`, `play_daily`, `store_apple` / `store_google` / `store_tester`, `src_<page>_<bucket>`, `player_new` / `player_returning`, `test_beacon`.

README API blurb still says `POST /api/count?e=visit|play|store`. The worker allowlist is the longer list. Internal doc drift inside the site repo.

C1 CSS comment still says “STAGED … NOT LIVE” (`play/index.html` ~586). The JS block documents the 2026-12-19 restart and `renderC1Prompt()` is wired. Treat C1 as live in this tree; the CSS comment is stale.

Clean aliases `/ig` `/yt` `/x` (and `/test` twins): commit `e12c936` 2026-12-19. Native apps: n/a.

### 5.2 What the native apps send

| Item | iOS | Android | Web |
|---|---|---|---|
| Funnel / vitals beacons to the Sixways counter | absent | absent (with leftover tags) | present |
| Evidence | Search in `Sixways/**/*.swift` for `URLSession`, `Firebase`, `analytics`, `telemetry`: no hits. StoreKit + GameKit only. `PrivacyInfo.xcprivacy`: tracking false. | `patches.mjs` `localonly.countendpoint.remove` / `localonly.countscript.remove`. Generated page has no `count.js` and no `SIXWAYS_COUNT_ENDPOINT`. Guarded `SixwaysCount` calls remain and no-op. **However** `src/index.html` still ends with `<script src="../assets/web-vitals.js">`, `vitals.js`, `install.js`, `sw-register.js`. Those files are **not** in `sixways-android/src/` (search: no `vitals.js`). Manifest strips `INTERNET`. | `play/index.html` loads `count.js` with `data-event="playpage"` |

Claim “native apps send nothing” to the developer counter: **holds for iOS** on source inspection. **Holds for Android funnel counting** (script stripped). Android still *references* vitals/install/SW scripts that the app bundle does not ship; with no `INTERNET` permission those tags cannot reach the counter even if a file appeared. Dead tags, not a live beacon, on this evidence.

Game Center (iOS) and Play Games (Android, flag `playGamesEnabled: false`) are platform services, disclosed on the privacy page, and are not the Sixways counter.

### 5.3 Privacy copy vs code

Site `privacy.html` / `fr/privacy.html` (updated 2026-12-19):

- App: developer collects nothing; optional Game Center / Play Games; store handles payment. Matches native source inspection, with the Play Games caveat that Android currently has the service flagged off.
- Website: aggregate visits, games started, store clicks, tester page, board shares, ranked wins by time bucket, performance timings, and since 19 Dec source bucket + new/returning. No cookies, identifiers, or IP.

Gaps (privacy prose vs README/code):

| Event family | In counter | Named on privacy page? |
|---|---|---|
| `complete` (every completion) | yes | no — page still describes ranked wins |
| `share` (outbound click) | yes | “board shares” is ambiguous with inbound `shared` |
| `playpage`, `play_daily` | yes | folded into “page visits” / “games started” |
| `src_*`, `player_new` / `player_returning` | yes | yes, 19 Dec paragraph |
| C1 / `c1r_*` | yes | no |

iOS in-repo `privacy-policy.md` still has placeholder `[DATE OF PUBLICATION]` and describes Game Center only (no Play Games, no website counter). The live policy URL is the site page.

---

## 6. Known-fix propagation

| Fix | Site | iOS | Android | Still owed? |
|---|---|---|---|---|
| Counter race (KV read-increment-write → D1 atomic upsert) | present · `3518981` 2026-12-19 | n/a (apps send nothing) | n/a | No for native. Site-only by design. |
| Clean source aliases `/ig` `/yt` `/x` | present · `e12c936` 2026-12-19 | n/a | n/a | No for native. |
| Error-marker (warning triangle) | present · `be57729` 2026-12-09 21:46 | present · `589c4d1` 2026-12-10 10:37 | **absent** · last page regen `4d5394c` 2026-12-08; last `src/index.html` touch `c52d0d1` 2026-12-09 14:30 (FR string only), **before** `be57729` | **Yes — Android.** |
| FR glow hint « la surbrillance » | present · `88d38fb` 2026-12-09 14:00 | present · `8f981fd` 2026-12-09 14:00 | present · `c52d0d1` 2026-12-09 14:30 + `343d49a` | No. |
| Tutorial recurrence | present · `fda91bd` 2026-11-25 01:21 | present-but-different · start-page first-run (`StartPagePolicy`); coach dismissal persisted. No `fda91bd` cherry-pick because iOS never shipped the web invite. | present · `bb34764` 2026-11-25 01:23, two minutes after the site fix | No evidence it is still owed on Android. iOS uses a different front door; confirm with maintainer if start-page first-run can re-prompt. |
| Conversion events `complete` + `share` | present · `e70e002` 2026-12-16 | n/a | n/a (and page not synced) | Native n/a. Android page lacks the site `showWin` body that fires `complete`. |
| C1 restart `c1r_*` | present · `3518981` | n/a | absent | Deliberate web experiment, unless product wants it in the Android wrap (unlikely: C1 sells the app). |

Android `c52d0d1` message says “Web sync” but the diff is one FR string inside generated `src/index.html`, without a full `sync-web.mjs` regen. That hand-edit is the current glow-hint delivery path; the next successful sync would rewrite the file from the site page (and would then pick up later site fixes **if** patches and pins are updated first).

---

## 7. Sync health (Android vs site main)

| Check | Result | Evidence |
|---|---|---|
| Core + both pools vs site | current, byte-identical | hashes in the identity table |
| Core / pool pins in `sync-web.mjs` | match current site | `EXPECTED_CORE_MD5`, pool SHA pins |
| `src/index.html` vs current `play/index.html` | **stale** | site page last changed `3518981` 2026-12-19; Android page last full regen `4d5394c` 2026-12-08 |
| Page-function pin `showWin` | **stale** — current site `showWin` hash `0e1a7bb38d4536316d034f961a3b70b892a03363bfae85aebfd676c5691302e4` vs pin `8e2cf138a6c9c57c817e5227a0ec91c14d9be20f45b4aed7f9658db862fefd8a` | `tools/page-pins.json`; a dry sync against this checkout fails on that pin |
| Patch anchors that miss on current site | `layout.fullbleed.css`, `localonly.countendpoint.remove`, `localonly.countscript.remove` | site now uses `SIXWAYS_COUNT_ENDPOINT="/api/count"` and `count.js` `data-event="playpage"`; patches still look for the old workers.dev URL and a tagless script (`patches.mjs` ~869–892) |
| What sync patches | META titles, paywall strings, 60/90 gate, session park/restore, strip store-handoff and win-upsell, strip web-landscape assets, inject paywall + `app.js`, landscape layout CSS, full-bleed insets, drop counter endpoint/script | `tools/patches.mjs` header groups META / STRINGS / GATE / HOOK / CHROME / LOCAL-ONLY |
| Hand-edits in synced files | `src/index.html` still carries the GENERATED banner. Commit `c52d0d1` edited that generated file in place (one FR string). `src/sixways-core.js` git history is sync-only. | `git log -- src/index.html`; banner L2 |
| Next successful sync would destroy | the `c52d0d1` in-place FR edit **unless** the site page already contains the same `guideGlowIntro` (it does, `88d38fb`). The in-place edit is therefore redundant with site HEAD, but the precedent remains: generated files have been hand-edited. | compare FR `guideGlowIntro` on site vs Android: identical |

Sync is healthy for Daily/core/pools and **unhealthy for the page**. A sync cannot land until `showWin` is re-pinned and the three patch anchors are updated. Until then Android play UX stays on the 8–9 Dec page: no error triangle, no C1 (probably fine), no 16–19 Dec page instrumentation (inert in-app anyway), and a `showWin` body older than the site’s.

Android README still says Version 1.0.0; `build.gradle` says 1.0.29. Doc drift, not player-facing.

---

## 8. Former product name (finding)

The brief forbids reproducing that token. Case-insensitive search hits:

**Site:** `play/sixways-core.js` line 6 (file header comment).

**Android:** `src/sixways-core.js` line 6 (same header, copied with the core); `tools/verify.mjs` (asserts the token is absent from **shipped** assets); review markdown `android-phaseA-review-round2.md`, `round3.md`, `round4.md`; `direction-toggle-review-brief.md`; `expenses/README.md`.

**iOS:** `Sixways/www/index.html`; review/docs `batch13-review-brief.md`, `ui-review-brief.md`, `ui-review-prompt.md`, `model-bakeoff-batch13.md`, `model-bakeoff-batch9.md`, `capstone-review-astra-raw.txt`, `capstone-review-astra.md`, `capstone-review-brief.md`, `direction-toggle-review-brief.md`, `full-review-astra-brief.md`, `full-review-astra.md`.

The token is in the **shared core header that ships** on web and Android. Android `verify.mjs` currently fails a packaged build if the token appears in shipped assets — that check and the synced core header cannot both be describing the same file set without an exclusion. Maintainer question.

---

## 9. Ranked drift list

Judgment key: **accidental** = a fix or copy landed on one surface and the others that needed it did not, with no freeze/experiment comment. **Deliberate** = a freeze pin, a “web-only” patch, a platform chrome difference, or an experiment namespace. **Question** = evidence is insufficient to choose.

### 1. Android is missing the error-marker triangle (accidental)

Site `be57729` (2026-12-09 evening) and iOS `589c4d1` (2026-12-10) added a warning triangle so error text does not rely on red alone. Android’s last full page regen is 2026-12-08; the 2026-12-09 Android commit only patched the FR glow string. Colour-blind and low-vision players on the closed-test Android build still get red-only error lines. Smallest fix: update the three stale patch anchors and the `showWin` pin, re-run `sync-web.mjs`, ship the next Android build. No string change is required; the site fix is CSS-only.

### 2. Android page sync is blocked (accidental)

Even after someone wants the triangle, `sync-web.mjs` currently fails: `showWin()` pin mismatch, and patches for full-bleed CSS / counter removal no longer find their anchors. Core and pools would still copy; the page would not regenerate. Smallest fix: re-review `showWin` against the Android hook contract (site `showWin` gained `complete` / C1 instrumentation), regenerate `tools/page-pins.json`, retarget the counter-removal patches at the current `/api/count` + `data-event="playpage"` tags, then sync.

### 3. C1 French drafts name the Daily « course quotidienne » (accidental, live on web)

Every other French player surface uses « Défi du jour ». The C1 treatment strings, which are live in `play/index.html` on this HEAD, use « une course quotidienne ». French web players in the treatment arm see a second name for the Daily. Smallest fix: replace those four `c1Prompt*` FR strings with « Défi du jour », or take C1 FR out of the live page until QA. Android/iOS are unaffected until a sync copies the strings into the wrap (C1 chrome is web-funnel; still a naming bug on the site).

### 4. Privacy page lags the counter (accidental)

`complete` and outbound `share` shipped 2026-12-16; the 19 Dec privacy update described source and returning-browser counts and still does not name completions or distinguish share-clicks from share-landings. The page is the public contract. Smallest fix: one sentence on `privacy.html` and `fr/privacy.html` naming completions and share-button clicks, matching `counter/README.md`.

### 5. Web 60/90 cards say “In the iPhone app” (accidental / stale marketing)

Android closed testing already sells the same unlock. A web player who wants 90 cells is pointed only at iPhone. Smallest fix: change `sizeInApp` EN/FR to name the apps, or “In the apps”. Android patches already replace that label with “Full version”, so a site copy change needs a matching patch `find` string.

### 6. Site claims Family Sharing for “the app”; Android paywall does not (question)

iOS paywall shows Family Sharing only when StoreKit reports the product shareable. The marketing site states it unconditionally. Android paywall copy never mentions it. If Play’s family library is off, the site over-claims for Android buyers. Smallest fix: qualify the site sentence by platform, or add Play-accurate copy on Android. Needs a store-config fact this audit did not read from Play Console.

### 7. iOS FR Daily share line stays English (deliberate freeze, still a player-visible split)

Harness pin requires FR `share.daily` identical to EN. Web/Android FR Daily shares say « Défi du jour ». A French iOS player sharing a Daily result sends an English headline. The freeze is documented; whether it still outranks the « Défi du jour everywhere » rule is a maintainer question. Smallest fix if the naming rule wins: change the FR catalog value and the harness pin together.

### 8. FR share-invite: iOS « grille » / « une seule solution » vs web « plateau » / « une solution unique » (question)

Both are marked FR drafts pending QA. DESIGN.md says French UI uses « grille ». Web share copy uses « plateau ». Smallest fix: one FR QA pass that writes the same invite on all three, then freeze it.

### 9. App Store listing omits the Daily (question)

Site and Android README sell the Daily; `store-listing.md` / `store-listing-fr.md` do not mention it. May be intentional listing economy. Smallest fix if not: one Daily bullet in both listing packs.

### 10. Shared core header still carries the former product name (accidental leftover)

The token ships in `play/sixways-core.js` and Android’s synced copy. Android verify forbids it in shipped assets. Smallest fix: rewrite the header comment in the site core (the canonical file), re-pin MD5 after Swift parity check, sync Android.

### 11. `docs/GAME.md` Daily leaderboard vs `GameCenter.swift` (docs drift)

Canonical game doc names `sixways.lb.daily`; shipping iOS code only has per-size boards. Smallest fix: either wire the daily board or correct GAME.md. Not a cross-platform play bug.

### 12. Android leftover vitals/install/SW script tags (low)

Tags point at files the app does not bundle. Harmless if those URLs 404 inside the WebView; untidy, and a future mistaken copy of `vitals.js` into `src/` could start measuring. Smallest fix: strip those four tags in `patches.mjs` the same way `count.js` is stripped.

### Deliberate divergences (do not “fix” as drift)

- Web C1 experiment, funnel counter, clean aliases, vitals: web-only; Android patches exist specifically to keep the wrap local-only.
- Web 36-only demo vs native 60/90 unlock: product model.
- iOS start page vs web/Android invite banner: platform chrome.
- Draw-lens UIKit path vs web pointer draw: platform input.
- Share-string freezes listed in §3: report, do not unify in this audit.
- Android landscape layout patches: app chrome on top of the shared page.
- Price shown via StoreKit/Play localization vs a `$3.99` fallback.

### How deliberate vs accidental was decided

A difference is **deliberate** when the tree itself records a freeze, a web-only patch, an experiment namespace, or a platform convention (start page, StoreKit vs Play). It is **accidental** when a dated fix exists on the surface that needed it and a later tree that shares the same page or the same naming rule does not contain the fix, with no freeze comment. When the tree is silent (Family Sharing on Play, listing omission, FR draft ownership), the item is a **question**.

---

## 10. Maintainer questions

1. Should the frozen iOS FR Daily share line stay English, given the « Défi du jour everywhere » rule?
2. Is C1 meant to be live on site `main`? CSS says staged; JS runs the 19 Dec restart.
3. Does the Play unlock participate in family library / Family Sharing, and should the site sentence say so?
4. Should the App Store listing mention the Daily Race?
5. Is Android `verify.mjs` supposed to allow the former-name token in the synced core header, or should the header be rewritten?
6. After the 19 Dec counter work, should privacy copy name `complete` and outbound `share`?
7. Confirm iOS start-page first-run cannot re-show tutorial coaching after a decline (the web invite’s `sixways.invite.shown` guard has no iOS twin because the banner was never ported).

---

## 11. What this ledger is for

The expensive class of bug is a Daily or share code that opens a different board, or a purchase that opens different content. On this HEAD those two contracts hold: core and pools match, codec vectors match, unlock contents match.

The cheap class of bug is a page fix that never reached the Android wrap, or a French name that slipped in an experiment. Those are items 1–3 above, and they are the ones most likely to bite a player or a release first.
