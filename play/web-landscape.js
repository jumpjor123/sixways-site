/* ============================================================
   WEB-ONLY: phone-landscape header home (2026-11-28).

   Companion to web-landscape.css: in the short-landscape band
   the mode switch and the HUD stats ride in the header row —
   the arrangement the Android app uses (there it lives in the
   app patch layer's placeHud override). The canonical page's
   own placeHud() is left untouched — its body is pinned by the
   app build — so this script WRAPS it: every placeHud() call
   (boot, mode change, resize, the page's own media-query
   listeners) runs the original placement first, then this
   adjust moves the two nodes into the header when the band
   matches, and restores the mode switch to its recorded
   toolbar position when it doesn't (the stats' non-band homes
   are placeHud's own job).

   The relocation does not depend on any single call path:
   - the wrapper covers every call that resolves placeHud by
     name (boot, setMode, the debounced resize handler);
   - this script's own media-query listeners settle on the
     next animation frame, after every listener of the same
     viewport change has run, whichever order they fired in;
   - a MutationObserver on the three possible parents
     re-settles if any other path (e.g. a listener holding the
     original function reference) moves the nodes — observer
     callbacks run as microtasks, before the next paint.

   The stylesheet is gated on the `wl` class added below: if
   this script does not run (blocked, failed, JS off), the page
   keeps the canonical landscape layout — defective pad, but
   fully functional — instead of hiding the toolbar and HUD
   with their contents stranded inside them.

   This file is web-only. The app build strips the <script>
   tag (see tools/patches.mjs in sixways-android:
   web.landscape.js.remove), so the generated app page is
   byte-identical with or without it.
   ============================================================ */
(function () {
  "use strict";
  var BAND = window.matchMedia("(orientation: landscape) and (max-height: 600px) and (max-width: 1023px)");
  var origPlaceHud = window.placeHud;
  if (typeof origPlaceHud !== "function") return;

  var header = document.querySelector("header");
  var toolbar = document.querySelector(".toolbar");
  var row = document.querySelector(".hud-row");
  var ms = document.querySelector(".mode-switch");
  var stats = document.getElementById("hud-stats");
  if (!header || !toolbar || !ms || !stats) return;

  /* The mode switch's original home, recorded before anything
     moves it, so a band round trip restores the exact node
     position (the toolbar's first child is a whitespace text
     node — firstChild games would not reproduce it). */
  var msHome = { parent: ms.parentNode, next: ms.nextSibling };

  document.documentElement.classList.add("wl");

  function placeHeaderHome() {
    if (BAND.matches) {
      var actions = document.querySelector(".header-actions");
      if (ms.parentNode !== header) header.insertBefore(ms, actions);
      if (stats.parentNode !== header) header.insertBefore(stats, actions);
    } else if (ms.parentNode === header) {
      msHome.parent.insertBefore(ms, msHome.next);
    }
  }

  window.placeHud = function () {
    origPlaceHud();
    placeHeaderHome();
  };

  function misplaced() {
    if (BAND.matches) return ms.parentNode !== header || stats.parentNode !== header;
    return ms.parentNode === header;
  }

  /* Settle on the next frame: by then every media-query and
     resize listener for this viewport change has run, in
     whatever order the browser dispatched them. */
  var settleQueued = false;
  function settle() {
    if (settleQueued) return;
    settleQueued = true;
    var run = function () { settleQueued = false; window.placeHud(); };
    if (window.requestAnimationFrame) window.requestAnimationFrame(run);
    else setTimeout(run, 0);
  }

  [BAND,
   window.matchMedia("(max-width: 767px)"),
   window.matchMedia("(orientation: landscape)")].forEach(function (mq) {
    if (mq.addEventListener) mq.addEventListener("change", settle);
    else if (mq.addListener) mq.addListener(settle);
  });

  /* Safety net: any relocation of the two nodes, from any
     call path, is corrected before the next paint. The check
     is idempotent — the adjust's own moves re-fire the
     observer once and find nothing to do. */
  if (window.MutationObserver) {
    var observer = new MutationObserver(function () {
      if (misplaced()) window.placeHud();
    });
    [header, toolbar, row].forEach(function (el) {
      if (el) observer.observe(el, { childList: true });
    });
  }

  /* The main script has already booted (and placed the HUD)
     by the time this file loads — settle the header home for
     the viewport as it is now. */
  placeHeaderHome();
})();
