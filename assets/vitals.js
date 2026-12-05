/* Sixways field performance vitals — first-party and aggregate-only.
 *
 * Measures real-visit INP (tap responsiveness), LCP (load) and CLS
 * (layout stability) with the vendored web-vitals library
 * (assets/web-vitals.js) and reports ONLY a rating bucket per metric
 * to the site's own counter endpoint — the same endpoint and privacy
 * contract as assets/count.js:
 *   - the request carries an event name and NOTHING else: never the
 *     metric value, never a URL, no cookies, no storage, no
 *     identifiers, no fingerprinting;
 *   - event names are <metric>_<bucket>: inp_good / inp_mid /
 *     inp_poor (likewise lcp_*, cls_*), bucketed at the web-vitals
 *     rating thresholds (INP good <= 200 ms, poor > 500 ms; LCP good
 *     <= 2.5 s, poor > 4 s; CLS good <= 0.1, poor > 0.25);
 *   - one report per metric per page view, sent by the library at
 *     its standard final-value point (page hide / unload);
 *   - every failure is swallowed: measurement never breaks the page.
 *
 * The counter endpoint counts only event names it knows. The vitals
 * names are added to counter/worker.js + counter/server.js in this
 * repo; until the worker is redeployed with that list, these beacons
 * are answered 400 and dropped — the same harmless pre-launch state
 * the funnel beacons were designed for.
 */
(function () {
  "use strict";

  if (!window.webVitals) return;

  var ENDPOINT = window.SIXWAYS_COUNT_ENDPOINT || "/api/count";

  function send(event) {
    try {
      var url = ENDPOINT + (ENDPOINT.indexOf("?") === -1 ? "?" : "&") +
        "e=" + encodeURIComponent(event);
      /* fetch with explicit privacy controls rather than sendBeacon:
       * sendBeacon's headers are browser-chosen, while this pins
       * credentials off and suppresses the Referer entirely, so not
       * even the page URL (a share link carries a board code) can
       * ride along — the event name is all that leaves the page.
       * (Our own counter worker also receives the request's IP and
       * user agent, as any first-party server does; it stores only
       * the event name.) */
      if (window.fetch) {
        fetch(url, {
          method: "POST", keepalive: true,
          credentials: "omit", referrerPolicy: "no-referrer"
        }).catch(function () { /* dropped counts are acceptable */ });
      } else if (navigator.sendBeacon) {
        navigator.sendBeacon(url);
      }
    } catch (e) { /* measurement is never allowed to break the page */ }
  }

  var reported = {};
  function report(metric) {
    // metric.rating: "good" | "needs-improvement" | "poor"
    var name = metric.name.toLowerCase();
    if (reported[name]) return; // one report per metric per page view,
    reported[name] = true;       // enforced here, not just by the library
    var bucket = metric.rating === "good" ? "good"
      : metric.rating === "poor" ? "poor" : "mid";
    send(name + "_" + bucket);
  }

  try {
    webVitals.onINP(report);
    webVitals.onLCP(report);
    webVitals.onCLS(report);
  } catch (e) { /* older browsers: no vitals, no harm */ }
})();
