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
 *
 * Privacy contract (this is a brand promise, not a detail):
 *   - the request carries the event name and NOTHING else;
 *   - no cookies, no localStorage/sessionStorage, no identifiers,
 *     no fingerprinting, no cross-site requests;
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
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url);
      } else if (window.fetch) {
        fetch(url, { method: "POST", keepalive: true })
          .catch(function () { /* dropped counts are acceptable */ });
      }
    } catch (e) { /* counting is never allowed to break the page */ }
  }

  window.SixwaysCount = send;

  // A page opts into a page-view event with data-event="visit" on this
  // script tag. Other pages load the script only for store-click
  // detection (and, on /play, for the game's SixwaysCount("play")).
  var me = document.currentScript;
  if (me && me.getAttribute("data-event")) {
    send(me.getAttribute("data-event"));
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
    if (host === "apps.apple.com" ||
        host === "play.google.com" ||
        host === "testflight.apple.com" ||
        (host === "sixways.app" && /^\/test\/?$/.test(url.pathname))) {
      send("store");
    }
  }, true);
})();
