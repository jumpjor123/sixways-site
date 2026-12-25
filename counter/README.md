# Sixways funnel counter

The server half of the site's funnel counting (`assets/count.js`) and
field performance vitals (`assets/vitals.js`). Daily aggregate
buckets per event name, nothing else:

| Event   | Meaning                                             |
|---------|-----------------------------------------------------|
| `visit` | a landing page view (`/` or `/fr/`)                 |
| `play`  | a game start on `/play` (first move of a new board) |
| `complete` | a board completion on `/play` — every completion, ranked or unranked, once per board (added 2026-12-16) |
| `store` | a click to the App Store, Google Play or `/test/`   |
| `test`  | a `/test` page view or tester-form click            |
| `shared` | a landing that dealt a shared board                |
| `share` | a click on a share control on `/play` (win-card Share Result or menu Share This Puzzle) — the click, not sheet completion (added 2026-12-16) |
| `inp_good` / `inp_mid` / `inp_poor` | one page view's INP rating bucket (likewise `lcp_*`, `cls_*`) |
| `win_<size>_<tier>_<bucket>` | a ranked Free Play win in the web player (likewise shared-board plays, at their size and tier) |
| `win_daily_<bucket>` | a Daily Race win in the web player (first completion of the day only) |
| `c1_play_c` / `c1_play_t` | C1 experiment (STAGED, not live): a game start, tagged with the visitor's arm — `c` control, `t` treatment |
| `c1_show_c` / `c1_show_t` | C1: a win-card exposure (once per completed board, same gate as `complete`), by arm |
| `c1_store_c` / `c1_store_t` | C1: a store/tester click anywhere on `/play`, by arm |
| `c1_share_c` / `c1_share_t` | C1: a share-control click, by arm (guardrail metric) |
| `playpage` | a `/play` page load (2026-12-19; arrivals were invisible before, because `visit` only counts the homepage) |
| `play_daily` | a Daily Race start, twinning `play` at the same call sites |
| `play_<size>_<tier>` | a Free Play start at that size and difficulty (36/60/90 × easy/medium/hard/expert); Daily stays on `play_daily` (proposal, not yet live until the worker is redeployed) |
| `store_apple` / `store_google` / `store_tester` | which door a `store` click went through |
| `src_<page>_<bucket>` | coarse source of an arrival (`visit`/`playpage`/`test`/`shared` × reddit/youtube/instagram/x/search/direct/share/other) |
| `player_new` / `player_returning` | one per browser per day on `/play`, from a date that stays on the device |
| `c1r_*` | the 19 Dec C1 restart's arm-tagged events, plus `c1r_dismiss_t` — archived by disuse |
| `c1v2_*` | the live C1 run (20 Dec copy restart): arm-tagged play/show/store/share, plus `c1v2_dismiss_t` |
| `test_beacon` | our own verification fires, so a proof never has to pollute a real event |

The vitals events (added 2026-12-05) carry ONLY the bucket name —
never the measured value. The worker must be redeployed for the new
names to count (it answers 400 to unknown events, and the beacons
treat that as a dropped count, by design).

The win events (added 2026-12-05, solve-time capture) bucket the
game's own elapsed clock at the moment the result is recorded:
`lt60` / `60to120` / `120to300` / `300to600` / `gt600` seconds.
Only the bucketed event name is sent — never a board, never a time
value, never an identifier. Unranked boards (the guided starter,
all-links-floor and fallback boards), abandoned games and daily
replays fire no win event, and the native apps send nothing at all.

The `complete` and `share` events (added 2026-12-16, conversion
instrumentation) close the two gaps the win family leaves: `complete`
fires for EVERY board completion — ranked or unranked, including the
guided starter, floor and fallback boards — once per board at the
moment the result is recorded, mirroring the win events' write-once
guards (daily replays and restored boards fire nothing), so the
funnel's completion step is one number instead of a 65-name sum.
`share` fires at click time in both share handlers (the win card's
Share Result and the menu's Share This Puzzle), before the share
sheet or clipboard fallback: it counts the click (intent), not sheet
completion, because the clipboard path has no completion signal.
`shared` is unchanged — the pair reads as shares sent vs shares
opened. Both events carry only the event name, like everything else
here, and the native apps send neither.
The full 65 win names are built programmatically in worker.js and
server.js (identical lists) so they cannot drift by a typo.

The `play_<size>_<tier>` events (proposal) split Free Play starts
the same way ranked wins are already split: 36/60/90 ×
easy/medium/hard/expert. They fire beside `play` on the first move
of a new board, including shared-board plays at their size and
tier, and including unranked boards because `play` already counts
those starts. Daily Race starts stay on `play_daily` and are not
also counted as 36 medium. Only the event name is sent. The 12
names are built programmatically in worker.js and server.js
(identical lists). Until the worker is redeployed it answers 400
to the new names and the beacons drop, by design.

## The 2026-12-19 race fix, and how to read older days

The Worker used to store a whole UTC day as one KV object and do
read-increment-write, so simultaneous beacons overwrote each other.
Cloudflare's edge log showed 94/86/99 beacon requests on 17–19 Dec
against 47/51/59 recorded events, and experiment C1 — which fires an
arm-tagged twin in the same instant as every play and completion —
came out unreadable (9 treatment plays, 0 control, against 47
recorded plays). Writes now go to D1 as a single atomic upsert per
(day, event), awaited, so a 204 means the count landed. A live proof
fired 210 beacons in parallel and recorded 210.

**Every day before 19 Dec 2026 is a floor, not a figure.** Roughly 40%
of beacons were lost on 17–19 Dec; the loss was smaller before C1
started firing twins on the 16th, but it wasn't zero, because a win
has always fired several events at once. The 19th is a mixed day (KV
floor up to 13:34Z, exact after). Nothing was migrated: the read path
sums the frozen KV object and the D1 rows, so history reads exactly as
it always did and the response shape never changed.

C1 restarted the same day under a fresh namespace (`c1r_*`) and a fresh
arm roll, so no date arithmetic can pull pre-fix data into the readout.
`c1_*` stays in place, archived by disuse. The dismissal key didn't
change: "Not now" was promised as permanent.

## The 2026-12-20 C1 copy restart (`c1v2_*`)

The treatment copy changed the next day, because the old prompt wasn't
true: it claimed "this board saved", and a won free board clears its
session. The new copy says what the board was, names the one-time
unlock where it promises the 60/90 boards, and invites a Daily Race
challenge. Mixing two prompts into one readout would have made the
result unreadable in a different way, so the experiment restarted
again: fresh namespace `c1v2_*` (dismissal included, as
`c1v2_dismiss_t`) and a fresh arm key (`sixways.c1v2.arm`), which
re-randomizes returning players. `c1_*` and `c1r_*` stay allowlisted
and archived by disuse — don't sum them into a v2 readout, and don't
treat the 19–20 Dec `c1r_*` days as a baseline for the new copy.

The dismissal key on the device (`sixways.c1.dismissed`) still hasn't
changed, for the same reason as before. The button now says "Skip"
(« Passer ») rather than "Not now", precisely because dismissal is
permanent and "not now" implied a later ask. One consequence is worth
knowing when the readout comes: anyone who dismissed an earlier run
can land in v2 treatment and will never see the prompt, so treatment
exposure is very slightly diluted. That's the price of keeping the
promise, and it's small.

The Worker has to be redeployed with the new names before the site
change goes live, or the first v2 beacons answer 400 and are dropped.

## Source buckets and tagged links

`assets/count.js` derives one of eight words on the device — `reddit`,
`youtube`, `instagram`, `x`, `search`, `direct`, `share`, `other` —
from a `?src=` tag if there is one, otherwise from the referrer's
hostname, which it then discards. An untagged board link counts as
`share` unless a known site sent it. Only internal navigation inherits
the session's bucket.

**If people can see the address, it stays clean.** That's Jordan's rule
(2026-12-19), and it outranks tagging: a `?src=` tag belongs only where
the display text hides the destination — Reddit markdown, a button on
our own site, an email, a document. Anywhere a human reads the raw
address (an Instagram bio or caption, a YouTube description, an X post,
a video caption, anything spoken or printed), use a clean alias instead:

| Visible address | Lands on | Bucket |
|---|---|---|
| `sixways.app/ig` | `/play/` | instagram |
| `sixways.app/yt` | `/play/` | youtube |
| `sixways.app/x` | `/play/` | x |
| `sixways.app/ig/test` (likewise `yt/test`, `x/test`) | `/test/` | as above |

An alias is a tiny static page (`ig/index.html` and friends, generated
by `make_aliases.py` in the 19 Dec job workdir). It stores the bucket in
sessionStorage under count.js's own key and `replace()`s to the real
page, which sees a same-origin referrer and inherits it. No counter
loads on the alias, so the arrival counts exactly once, and no tag ever
shows in the address bar — the one exception is a browser that blocks
sessionStorage, where the alias falls back to `?src=` after the click
rather than losing the visit. A board code may ride along (`/ig?b=CODE`),
though a board link is rarely something you'd print. Reddit gets no
alias, because markdown already hides the destination there.

Where the destination *is* hidden, tag it — the tag is the only signal
that survives apps that strip referrers:

| Where | Link shape |
|---|---|
| Reddit board or comment (markdown text, never a bare URL) | `[words](https://sixways.app/play/?b=CODE&src=reddit)` |
| Reddit tester ask (markdown text, never a bare URL) | `[words](https://sixways.app/test/?src=reddit)` |
| Email, document, our own buttons | `?src=other` unless a bucket fits |

Only those eight values are accepted; anything else is ignored by the
page and rejected by the intake Worker's allowlist, so a campaign name
or a board number can't end up in the data. Share strings stay
untagged because they're frozen, which is why `share` is inferred.

## Privacy contract

- The beacon request carries **only the event name**, and it goes out
  with `referrerPolicy: "no-referrer"`, so the page's own URL — board
  code and source tag included — isn't in the headers either. No
  cookies, no identifiers, no fingerprinting, nothing cross-site.
- Two on-device values, both described on the privacy page: the
  session's source bucket (sessionStorage, gone with the tab) and the
  date this browser last opened `/play` (localStorage). Neither value
  is sent anywhere. The server hears "reddit" or "player_returning",
  never a URL and never a date.
- The counter stores **only** daily aggregate counts per event name
  (UTC days). It never reads, logs or stores IP addresses, user agents
  or referrers — the code literally never looks at them.
- Aggregate daily counts cannot identify or profile anyone.
  `player_new`/`player_returning` count browsers, not people, and
  should always be reported that way.
- Rate and abuse: the allowlist is the intake gate. Unknown names,
  including crafted start labels such as `play_36_easy_extra` or
  `play_48_hard`, answer 400 and record nothing. Extra query
  parameters are ignored. Writes are POST-only, and a browser that
  labels the beacon as cross-site gets 403. There is no per-visitor
  rate limit in this code, because that would require reading an IP
  address or setting an identifier, which this counter refuses to
  do. A flood of scripted POSTs can only inflate a daily aggregate.
  A Cloudflare rule in front of `/api/count` would be a maintainer
  deploy choice and needs a privacy-wording decision first, because
  edge rate limiting keys on the IP address.

## Why this exists as a separate service

sixways.app is hosted on **GitHub Pages, which is static-only and
cannot persist anything**. There is no same-origin endpoint to count
into until one of the two variants below is deployed on infrastructure
the owner controls. Until then the site's beacons fire at `/api/count`
and are dropped by GitHub Pages — harmless, and no counts accumulate.
Deploying either variant turns counting on with no site changes
(the Node variant must be reachable at the site's `/api/` path, e.g.
via a reverse proxy; the Worker variant can serve `sixways.app/api/*`
directly once the zone is on Cloudflare, or live on a subdomain — in
that case set `window.SIXWAYS_COUNT_ENDPOINT` before `assets/count.js`
loads).

## Variant A — Node server (any VPS / home server)

```sh
node server.js            # listens on $PORT (default 8787)
```

- Counts live in `counts.json` next to `server.js`
  (override with `COUNTS_FILE`).
- Put it behind your reverse proxy so `https://sixways.app/api/`
  reaches it, or on a subdomain (see the endpoint note above).

## Variant B — Cloudflare Worker + D1 (what's live)

1. Create a D1 database with `counts(day, event, n, PRIMARY KEY(day,
   event))` and bind it as `DB`. Bind the historical KV namespace as
   `COUNTS` too — it's read-only history now, and the read path sums it.
2. Deploy `worker.js` (the `COUNTS_KEY` secret has to be re-supplied on
   every API PUT; see the deploy script in the job workdir).
3. Add the route `sixways.app/api/*` (requires the sixways.app zone to
   be on Cloudflare with the site proxied), or use a workers.dev /
   subdomain URL plus `SIXWAYS_COUNT_ENDPOINT`.

Redeploying for the `play_<size>_<tier>` names needs no D1 schema
change: the table is still one row per UTC day and event name. The
existing `DB` and `COUNTS` bindings and the `COUNTS_KEY` secret stay
as they are. Until that redeploy, the live worker answers 400 to the
new names. This repository change does not deploy the worker and
does not change Cloudflare.

Counts live in D1, one row per UTC day and event.

## Reading the counts

- Human view: **https://sixways.app/stats.html** (unlinked, not in the
  sitemap) renders the last 30 days.
- Machine view: `GET /api/counts` returns
  `{ "days": [{date, visit, play, store} …30], "totals": {…} }`.

## API

- `POST /api/count?e=visit|play|store` → `204`. Writes are POST-only
  (`405` otherwise), and the Worker answers `403` when a browser
  labels the beacon as cross-site. Any other event name → `400`.
  This isn't a rate limit: scripted POSTs still count, and a real
  limit would be a Cloudflare rule in front of `/api/count`, which
  needs a privacy-wording decision first because edge rate
  limiting keys on the IP address the counter promises not to use.
- `GET /api/counts` → the JSON above, `Cache-Control: no-store`,
  readable cross-origin only from `https://sixways.app`.
