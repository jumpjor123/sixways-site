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
      if (navigator.sendBeacon) {
        navigator.sendBeacon(url);
      } else if (window.fetch) {
        fetch(url, { method: "POST", keepalive: true })
          .catch(function () { /* dropped counts are acceptable */ });
      }
    } catch (e) { /* measurement is never allowed to break the page */ }
  }

  function report(metric) {
    // metric.rating: "good" | "needs-improvement" | "poor"
    var bucket = metric.rating === "good" ? "good"
      : metric.rating === "poor" ? "poor" : "mid";
    send(metric.name.toLowerCase() + "_" + bucket);
  }

  try {
    webVitals.onINP(report);
    webVitals.onLCP(report);
    webVitals.onCLS(report);
  } catch (e) { /* older browsers: no vitals, no harm */ }
})();
