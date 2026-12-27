"use strict";
/* Signup form (Phase 2 tester intake) — injected by
   scripts/build-page.mjs. Posts JSON to the intake Worker; success
   and already-registered render identically (the formDone text).
   Turnstile is INVISIBLE (widget mode switched 2026-12-09): the
   widget is rendered explicitly into a hidden container and the
   challenge executes on submit; the token arrives via the render
   callback and is attached to the POST before it is sent. No
   token, no success — the Worker siteverifies every token and
   refuses fail-closed when it is missing or invalid. */
(function () {
  var form = document.getElementById("signup-form");
  if (!form) return;
  var msg = document.getElementById("signup-msg");
  var done = document.getElementById("signup-done");
  var btn = document.getElementById("sf-submit");
  function s(key) {
    var dict = window.STR && window.STR[window.lang || "en"];
    return (dict && dict[key]) || "";
  }

  var tsId = null;   // Turnstile widget id, once rendered
  var tsToken = "";  // latest challenge token
  var pending = null; // payload waiting for a token
  var watchdog = null;

  function collect() {
    var platform = form.querySelector('input[name="platform"]:checked');
    return {
      email: document.getElementById("sf-email").value,
      platform: platform ? platform.value : "",
      name: document.getElementById("sf-name").value,
      lang: (window.lang === "fr" ? "fr" : "en"),
      // No country and no per-person source word: the aggregate
      // counter already shows which posts bring visitors.
      website: form.querySelector('input[name="website"]').value,
      turnstile_token: ""
    };
  }

  function fail() {
    if (watchdog) { clearTimeout(watchdog); watchdog = null; }
    pending = null;
    tsToken = "";
    msg.textContent = s("formError");
    btn.disabled = false;
    if (window.turnstile && tsId !== null) {
      try { window.turnstile.reset(tsId); } catch (e) {}
    }
  }

  function post(payload) {
    fetch("/api/tester/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      referrerPolicy: "no-referrer",
      body: JSON.stringify(payload)
    }).then(function (res) {
      if (!res.ok) throw new Error("signup failed");
      form.hidden = true;
      done.hidden = false;
      msg.textContent = "";
    }).catch(fail);
  }

  function renderTs() {
    if (tsId !== null || !window.turnstile) return;
    var box = document.getElementById("ts-container");
    if (!box) return;
    tsId = window.turnstile.render(box, {
      sitekey: "__TURNSTILE_SITE_KEY__",
      execution: "execute",
      callback: function (token) {
        tsToken = token;
        if (pending) {
          var p = pending;
          pending = null;
          if (watchdog) { clearTimeout(watchdog); watchdog = null; }
          p.turnstile_token = token;
          post(p);
        }
      },
      "expired-callback": function () { tsToken = ""; },
      "error-callback": function () { if (pending) fail(); }
    });
  }
  // api.js is loaded with ?render=explicit&onload=sixwaysTsReady.
  window.sixwaysTsReady = renderTs;

  form.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var payload = collect();
    btn.disabled = true;
    msg.textContent = s("formSending");
    if (tsToken) {
      payload.turnstile_token = tsToken;
      post(payload);
      return;
    }
    renderTs(); // in case api.js arrived after this script ran
    if (window.turnstile && tsId !== null) {
      pending = payload;
      watchdog = setTimeout(function () { if (pending) fail(); }, 20000);
      try { window.turnstile.execute(tsId); } catch (e) { fail(); }
      return;
    }
    // Turnstile script unavailable (blocked / offline): post without
    // a token and let the Worker refuse — fail-closed, never a
    // silent success; fail() shows the retry message.
    post(payload);
  });
})();
