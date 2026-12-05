/* Sixways web-app install affordance — first-party, no tracking.
 *
 * Pattern (Chrome Modern Web Guidance, install-web-app): capture the
 * browser's beforeinstallprompt event and reveal the install control
 * ONLY while installation is actually possible. Never show a fake or
 * dead install button: on browsers that never fire the event (Safari,
 * Firefox) nothing is ever shown, and the control hides again after
 * the prompt is answered and once the app is installed.
 *
 * Markup contract (any page):
 *   - wrap/flag the control with [data-install] — it starts hidden and
 *     this script toggles its hidden state;
 *   - the clickable element carries [data-install-btn] (it may be the
 *     same element as [data-install]).
 */
(function () {
  "use strict";

  var deferredPrompt = null;

  function targets() {
    return document.querySelectorAll("[data-install]");
  }

  function setVisible(visible) {
    targets().forEach(function (el) { el.hidden = !visible; });
  }

  window.addEventListener("beforeinstallprompt", function (e) {
    e.preventDefault();
    deferredPrompt = e;
    setVisible(true);
  });

  window.addEventListener("appinstalled", function () {
    deferredPrompt = null;
    setVisible(false);
  });

  document.addEventListener("click", function (e) {
    var btn = e.target && typeof e.target.closest === "function" ? e.target.closest("[data-install-btn]") : null;
    if (!btn || !deferredPrompt) return;
    e.preventDefault(); // the control must never also navigate/submit
    var promptEvent = deferredPrompt;
    deferredPrompt = null;
    setVisible(false);
    try {
      promptEvent.prompt();
      // userChoice resolves with "accepted"/"dismissed"; either way the
      // saved event is spent and cannot be reused — stay hidden until
      // the browser offers a fresh beforeinstallprompt.
      if (promptEvent.userChoice) promptEvent.userChoice.then(function () {}, function () {});
    } catch (err) { /* install is a nicety; never break the page */ }
  });
})();
