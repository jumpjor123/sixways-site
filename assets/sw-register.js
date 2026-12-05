/* Sixways service worker registration — see sw.js for the caching
 * strategy and update flow. Registered from the landing pages and
 * /play; one registration covers the whole origin. Guarded so it is
 * a no-op everywhere a service worker cannot exist (the Android
 * app's local WebView copy of the play page included): failures are
 * swallowed, offline support is an enhancement, never a dependency.
 */
(function () {
  "use strict";
  if (!("serviceWorker" in navigator)) return;
  if (location.protocol !== "https:" && location.hostname !== "127.0.0.1" && location.hostname !== "localhost") return;
  window.addEventListener("load", function () {
    try {
      navigator.serviceWorker.register("/sw.js").catch(function () {});
    } catch (e) { /* no worker, no harm */ }
  });
})();
