import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { repoPath } from "./helpers/repo.mjs";

// The 20 Dec 2026 C1 copy restart, exercised rather than grepped:
// the arm/dismiss/count code is lifted out of /play and run against
// a fake storage, so "an old arm is ignored" is a behaviour here,
// not a comment somebody could edit away.
const html = readFileSync(repoPath("play/index.html"), "utf8");

function c1Code() {
  const start = html.indexOf("var C1_ARM_KEY");
  const endMarker = "/* C1 store attribution:";
  const end = html.indexOf(endMarker);
  assert.ok(start >= 0 && end > start, "C1 arm block not found in play/index.html");
  return html.slice(start, end);
}

function runC1(store, random, opts = {}) {
  const sent = [];
  const lsGet = opts.brokenStorage ? () => null : (k) => (k in store ? store[k] : null);
  const lsSet = opts.brokenStorage ? () => {} : (k, v) => { store[k] = v; };
  const window = { SixwaysCount: (e) => sent.push(e) };
  const fakeMath = { random: typeof random === "function" ? random : () => random };
  const el = () => ({ hidden: false, style: {}, textContent: "", attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; } });
  const els = {};
  for (const id of ["win-prompt", "win-upsell", "win-prompt-text",
                    "win-prompt-store", "btn-win-prompt-dismiss"]) els[id] = el();
  const document = { getElementById: (id) => els[id] || null };
  const navigator = { userAgent: opts.userAgent || "Mozilla/5.0 (iPhone)" };
  const t = (k) => k; // keys stand in for copy; copy itself is checked below
  const api = new Function("lsGet", "lsSet", "window", "Math", "document",
    "navigator", "t", "G", "mode",
    c1Code() + "\nreturn { C1_ARM_KEY, C1_DISMISS_KEY, c1Arm, c1Count, c1Dismissed, c1MarkDismissed, renderC1Prompt };")(
    lsGet, lsSet, window, fakeMath, document, navigator, t,
    opts.G || { N: 36 }, opts.mode || "free");
  return { api, sent, store, els };
}
describe("C1 v2 restart: fresh arm, fresh namespace, permanent dismissal", () => {
  it("re-randomizes a player who was in treatment in both earlier runs", () => {
    const { api, store } = runC1(
      { "sixways.c1.arm": "t", "sixways.c1r.arm": "t" }, 0.1);
    assert.equal(api.C1_ARM_KEY, "sixways.c1v2.arm");
    assert.equal(api.c1Arm(), "c", "the v2 roll decides, not an earlier arm");
    assert.equal(store["sixways.c1v2.arm"], "c");
    assert.equal(store["sixways.c1r.arm"], "t", "earlier keys are left alone");
  });

  it("keeps a v2 arm once rolled, in both directions", () => {
    assert.equal(runC1({ "sixways.c1v2.arm": "t", "sixways.c1r.arm": "c" }, 0.1).api.c1Arm(), "t");
    assert.equal(runC1({ "sixways.c1v2.arm": "c" }, 0.9).api.c1Arm(), "c");
    assert.equal(runC1({}, 0.9).api.c1Arm(), "t");
  });

  it("honours a dismissal made under the old label", () => {
    const { api } = runC1({ "sixways.c1.dismissed": "1" }, 0.9);
    assert.equal(api.C1_DISMISS_KEY, "sixways.c1.dismissed");
    assert.equal(api.c1Dismissed(), true);
    assert.equal(runC1({}, 0.9).api.c1Dismissed(), false);
  });

  it("counts under c1v2_ only, dismissal included", () => {
    const { api, sent } = runC1({ "sixways.c1v2.arm": "t" }, 0.5);
    for (const name of ["play", "show", "store", "share"]) api.c1Count(name);
    assert.deepEqual(sent,
      ["c1v2_play_t", "c1v2_show_t", "c1v2_store_t", "c1v2_share_t"]);
    assert.ok(/SixwaysCount\("c1v2_dismiss_t"\)/.test(html));
    // No call site can still emit an earlier namespace.
    assert.equal(/SixwaysCount\(\s*["']c1r?_/.test(html), false);
  });

  it("drops the untrue saved-board claim and names the unlock", () => {
    const prompts = [...html.matchAll(/"c1Prompt(?:36|60|90|Daily)": "([^"]*)"/g)]
      .map((m) => m[1]);
    assert.equal(prompts.length, 8, "four prompts in each language");
    for (const line of prompts) {
      assert.equal(/saved|enregistr|course quotidienne/i.test(line), false, line);
    }
    // Six of the eight lines promise the 60/90 boards (the 90 line
    // in each language doesn't), and every one of those says so.
    const promising = prompts.filter((l) => /60|90/.test(l));
    assert.equal(promising.length, 6);
    for (const line of promising) {
      assert.ok(/one-time unlock|déblocage unique/.test(line), line);
    }
    assert.ok(html.includes('"c1PromptDismiss": "Skip"'));
    assert.ok(html.includes('"c1PromptDismiss": "Passer"'));
    assert.ok(html.includes('"c1PromptAndroid": "Join the free Android test"'));
  });

  it("renders the prompt by arm, dismissal, size and platform (executed)", () => {
    // Treatment, Android: test page, never a store listing.
    let r = runC1({ "sixways.c1v2.arm": "t" }, 0.5,
      { userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel)" });
    r.api.renderC1Prompt();
    assert.equal(r.els["win-prompt"].hidden, false);
    assert.equal(r.els["win-prompt-store"].attrs.href, "../test/");
    assert.equal(r.els["win-prompt-store"].textContent, "c1PromptAndroid");
    assert.equal(r.els["win-prompt-text"].textContent, "c1Prompt36");
    // Treatment, iPhone, 90: App Store and the 90 line.
    r = runC1({ "sixways.c1v2.arm": "t" }, 0.5, { G: { N: 90 } });
    r.api.renderC1Prompt();
    assert.match(r.els["win-prompt-store"].attrs.href, /^https:\/\/apps\.apple\.com\//);
    assert.equal(r.els["win-prompt-text"].textContent, "c1Prompt90");
    // Daily line wins over size.
    r = runC1({ "sixways.c1v2.arm": "t" }, 0.5, { mode: "daily", G: { N: 60 } });
    r.api.renderC1Prompt();
    assert.equal(r.els["win-prompt-text"].textContent, "c1PromptDaily");
    // Control never sees it; the passive upsell stays.
    r = runC1({ "sixways.c1v2.arm": "c" }, 0.5);
    r.api.renderC1Prompt();
    assert.equal(r.els["win-prompt"].hidden, true);
    assert.equal(r.els["win-upsell"].style.display, "");
    // A dismissal from an earlier run suppresses v2 treatment.
    r = runC1({ "sixways.c1v2.arm": "t", "sixways.c1.dismissed": "1" }, 0.5);
    r.api.renderC1Prompt();
    assert.equal(r.els["win-prompt"].hidden, true);
  });

  it("stays consistent within a session when storage fails", () => {
    let flip = false;
    const r = runC1({}, () => (flip = !flip) ? 0.1 : 0.9, { brokenStorage: true });
    const arm = r.api.c1Arm();
    for (let i = 0; i < 6; i++) assert.equal(r.api.c1Arm(), arm, "no mid-session re-roll");
    r.api.c1Count("play"); r.api.c1Count("show");
    assert.ok(r.sent.every((e) => e.endsWith("_" + arm)));
    // Skip hides the prompt it was clicked on, storage or no storage.
    const t2 = runC1({}, 0.9, { brokenStorage: true });
    t2.api.renderC1Prompt();
    assert.equal(t2.els["win-prompt"].hidden, false);
    t2.api.c1MarkDismissed();
    t2.api.renderC1Prompt();
    assert.equal(t2.els["win-prompt"].hidden, true);
    assert.equal(t2.api.c1Dismissed(), true);
  });
});
