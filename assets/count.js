/* Sixways funnel counting — first-party and aggregate-only.
 *
 * Sends one of three event names to the site's own counter endpoint:
 *   "visit" — a landing page view (pages opt in via data-event="visit")
 *   "play"  — a game start on /play (fired by the game on first move)
 *   "store" — a click on an App Store / Google Play / tester link
 *             (detected here for every page that loads this script)
 *   "test"  — a /test page view (data-event="test") or a click on the
 *             tester signup form link
 *   "win_*" — a ranked win on /play, fired by the game when the
 *             result is recorded: win_<size>_<tier>_<bucket> for
 *             Free Play, win_daily_<bucket> for the Daily Race,
 *             the bucket being the game's own elapsed clock in
 *             coarse bands (see play/index.html countWin and
 *             counter/README.md)
 *   "complete" — any board completion on /play, ranked or
 *             unranked, once per board (2026-12-16; see
 *             play/index.html countComplete)
 *   "share" — a click on a /play share control, counted at click
 *             time (2026-12-16; "shared" remains the inbound side)
 *   "c1_*"  — the C1 win-screen-prompt experiment's arm-tagged
 *             events (play/show/store/share × arm c|t), fired by
 *             the game (STAGED on branch c1-winscreen-prompt)
 *   "c1r_*" — the C1 RESTART's twins (2026-12-19; the first run
 *             was unreadable because the counter lost simultaneous
 *             beacons — see counter/worker.js)
 *   "c1v2_*" — the live C1 run (2026-12-20). The treatment copy
 *             changed, so the experiment restarted under a fresh
 *             namespace and arm roll rather than mixing two prompts
 *             into one readout. The dismissal key didn't change:
 *             dismissal was promised as permanent.
 *   "src_<page>_<bucket>" — a coarse source bucket twinning each
 *             arrival (visit / playpage / test / shared): reddit,
 *             youtube, instagram, x, search, direct, share, other
 *   "playpage", "play_daily", "store_apple/google/tester",
 *   "player_new/returning" — 2026-12-19 additions, below.
 *   "play_<size>_<tier>" — a Free Play start at that size and
 *             difficulty (36/60/90 × easy/medium/hard/expert),
 *             fired by the game on first move beside `play`.
 *             Daily starts stay on play_daily.
 *
 * Privacy contract (this is a brand promise, not a detail):
 *   - the request carries the event name and NOTHING else;
 *   - no cookies, no identifiers, no fingerprinting, no
 *     cross-site requests;
 *   - TWO on-device values, both added 2026-12-19 and both
 *     described on the privacy page: the session's source bucket
 *     (sessionStorage, gone when the tab closes — without it, a
 *     visitor who lands on the homepage from Reddit and then
 *     clicks through to /play would count as "direct", which
 *     would make the whole measure misleading), and the date this
 *     browser last opened /play (localStorage, so the site can
 *     count returning browsers in aggregate). Neither value is
 *     ever sent anywhere: the server sees only "reddit" or
 *     "player_returning", never a URL and never a date. The
 *     referrer is read here, reduced to a bucket, and discarded
 *     on the device — it does not leave the browser;
 *   - the endpoint is same-origin ("/api/count") unless the owner
 *     points SIXWAYS_COUNT_ENDPOINT at his own counter host;
 *   - counting must never break the page: every failure is swallowed.
 */
(function () {
  "use strict";

  var ENDPOINT = window.SIXWAYS_COUNT_ENDPOINT || "/api/count";

  function send(event) {
    try {
      var url = ENDPOINT + (ENDPOINT.indexOf("?") === -1 ? "?" : "&") +
        "e=" + encodeURIComponent(event);
      // fetch with no-referrer, and deliberately no sendBeacon
      // fallback: the browser default would put this page's full
      // URL — board code, source tag and all — in the Referer
      // header of a request whose whole point is carrying nothing
      // but an event name, and sendBeacon can't set a referrer
      // policy. The Worker never reads the IP, user agent or
      // referrer, but the promise shouldn't depend on that. A browser without fetch simply
      // doesn't count, which is the right trade.
      if (window.fetch) {
        fetch(url, { method: "POST", keepalive: true, referrerPolicy: "no-referrer" })
          .catch(function () { /* dropped counts are acceptable */ });
      }
    } catch (e) { /* counting is never allowed to break the page */ }
  }

  window.SixwaysCount = send;

  /* ---------- Coarse source bucket (2026-12-19) ----------
     One of eight words, derived on-device. A ?src= tag on a link
     we posted wins, because it's the only signal that survives
     Reddit's app and Instagram's in-app browser, both of which
     strip referrers. Failing that, document.referrer's HOSTNAME
     is matched against the table below and thrown away. An
     untagged board link (?b=) counts as "share" — the share
     strings are frozen, so tagging them wasn't an option, and an
     untagged board code is overwhelmingly a shared board.
     Internal navigation keeps the session's existing bucket
     rather than overwriting it with "direct". */
  var SRC_BUCKETS = ["reddit", "youtube", "instagram", "x", "search",
    "direct", "share", "other"];
  function bucketForHost(host) {
    host = String(host || "").toLowerCase().replace(/^www\./, "");
    if (!host) return "direct";
    // Internal means this very host (plus the production name, for
    // the www redirect), so the rule also holds in local testing.
    var here = String(window.location.hostname || "").toLowerCase().replace(/^www\./, "");
    if (host === here || host === "sixways.app" || host.endsWith(".sixways.app")) return null;
    var has = function (d) { return host === d || host.endsWith("." + d); };
    if (has("reddit.com") || has("redd.it")) return "reddit";
    if (has("youtube.com") || has("youtu.be")) return "youtube";
    if (has("instagram.com")) return "instagram";
    if (has("x.com") || has("twitter.com") || has("t.co")) return "x";
    // Search engines run country domains (google.fr, google.co.uk),
    // so match the registrable name rather than listing domains —
    // but only in that position, or google.example.org would count
    // as search.
    var labels = host.split(".");
    var name = labels[labels.length - 2];
    if (["co", "com", "net", "org", "ac"].indexOf(name) !== -1 && labels.length > 2) {
      name = labels[labels.length - 3];
    }
    var engines = ["google", "bing", "duckduckgo", "ecosia", "yandex",
      "brave", "startpage", "kagi", "mojeek", "yahoo", "baidu", "qwant"];
    if (engines.indexOf(name) !== -1 && labels[0] !== "mail") return "search";
    return "other";
  }
  function sourceBucket() {
    var stored = null;
    try { stored = window.sessionStorage.getItem("sixways.src"); } catch (e) {}
    if (SRC_BUCKETS.indexOf(stored) === -1) stored = null;
    var bucket = null;
    var internal = false;
    try {
      var q = new URLSearchParams(window.location.search);
      var tag = (q.get("src") || "").toLowerCase();
      if (SRC_BUCKETS.indexOf(tag) !== -1) {
        bucket = tag; // an explicit tag wins outright, "direct" included
      } else {
        if (document.referrer) {
          bucket = bucketForHost(new URL(document.referrer).hostname);
          internal = bucket === null; // referrer was sixways.app itself
        }
        // An untagged board link is a shared board unless a known
        // site sent it: a board clicked in a Reddit thread really
        // did come from Reddit, and "other" tells us less than
        // "share" does.
        if ((!bucket || bucket === "other") && q.get("b") && !internal) bucket = "share";
      }
    } catch (e) { /* fall through */ }
    // Only internal navigation inherits the session's bucket, so
    // /play and /test keep where the visit came from. A landing
    // with no referrer at all is a fresh direct visit, not evidence
    // about an earlier one in the same tab.
    if (!bucket) bucket = internal ? (stored || "direct") : "direct";
    try { window.sessionStorage.setItem("sixways.src", bucket); } catch (e) {}
    return bucket;
  }
  var SRC = sourceBucket();
  window.SixwaysSrc = SRC; // the signup form reads this (form.js)
  window.SixwaysCountSrc = function (page) { send("src_" + page + "_" + SRC); };

  /* Returning browsers (2026-12-19). The date stays on the device;
     the server hears only new-or-returning, once per browser per
     day, because same-day reloads fire neither. These are
     browsers, not people, and the report should keep saying so. */
  function countPlayer() {
    try {
      var today = new Date().toISOString().slice(0, 10);
      var last = window.localStorage.getItem("sixways.lastPlayDay");
      if (last === today) return;
      // Write before sending: two /play tabs opening in the same
      // instant can still both count, but the window shrinks to
      // almost nothing, and a rare double is the right error here.
      window.localStorage.setItem("sixways.lastPlayDay", today);
      send(last ? "player_returning" : "player_new");
    } catch (e) { /* storage unavailable: count nothing */ }
  }

  // A page opts into a page-view event with data-event="visit" on this
  // script tag. Other pages load the script only for store-click
  // detection (and, on /play, for the game's SixwaysCount("play")).
  var me = document.currentScript;
  if (me && me.getAttribute("data-event")) {
    var pageEvent = me.getAttribute("data-event");
    send(pageEvent);
    if (["visit", "playpage", "test"].indexOf(pageEvent) !== -1) {
      send("src_" + pageEvent + "_" + SRC);
    }
    if (pageEvent === "playpage") countPlayer();
  }

  // Store clicks: capture-phase delegation so it works for every
  // anchor, including ones the game builds dynamically. The click is
  // never intercepted — the beacon races the navigation harmlessly.
  document.addEventListener("click", function (ev) {
    var node = ev.target;
    var a = node && node.closest ? node.closest("a[href]") : null;
    if (!a) return;
    var url;
    try { url = new URL(a.getAttribute("href"), window.location.href); }
    catch (e) { return; }
    var host = url.hostname;
    if (host === "forms.gle" || host === "docs.google.com") {
      send("test");
      return;
    }
    // "store" keeps its original meaning so the historical series
    // doesn't break; the twin says which door they went through
    // (2026-12-19 — Apple, Google and the tester page are three
    // different funnels, and one combined number hid that).
    if (host === "apps.apple.com" || host === "testflight.apple.com") {
      send("store"); send("store_apple");
    } else if (host === "play.google.com") {
      send("store"); send("store_google");
    } else if (host === "sixways.app" && /^\/test\/?$/.test(url.pathname)) {
      send("store"); send("store_tester");
    }
  }, true);
})();
