import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoPath } from "./helpers/repo.mjs";
import { documentedEvents, buildWinEvents, buildStartEvents, WIN_BUCKETS, SRC_PAGES, SRC_BUCKETS, START_SIZES, START_DIFFS } from "./helpers/events.mjs";

const ALLOWED = new Set(documentedEvents());

function literalSixwaysCountEvents(html) {
  const out = new Set();
  for (const m of html.matchAll(/SixwaysCount\(\s*["']([^"']+)["']\s*\)/g)) out.add(m[1]);
  return out;
}

function c1v2EventsFromHtml(html) {
  const names = new Set();
  for (const m of html.matchAll(/c1Count\(\s*["']([^"']+)["']\s*\)/g)) names.add(m[1]);
  const events = new Set();
  for (const name of names) {
    events.add("c1v2_" + name + "_c");
    events.add("c1v2_" + name + "_t");
  }
  if (/SixwaysCount\(\s*["']c1v2_dismiss_t["']\s*\)/.test(html)) events.add("c1v2_dismiss_t");
  return events;
}

function countJsLiteralSends(src) {
  const out = new Set();
  for (const m of src.matchAll(/send\(\s*["']([^"']+)["']\s*\)/g)) out.add(m[1]);
  for (const m of src.matchAll(/send\(\s*(last\s*\?\s*["']([^"']+)["']\s*:\s*["']([^"']+)["'])\s*\)/g)) {
    out.add(m[2]);
    out.add(m[3]);
  }
  return out;
}

function dataEventsFromHtmlFiles() {
  const events = new Set();
  const scan = (rel) => {
    const html = readFileSync(repoPath(rel), "utf8");
    for (const m of html.matchAll(/count\.js[^>]+data-event=["']([^"']+)["']/g)) events.add(m[1]);
    for (const m of html.matchAll(/data-event=["']([^"']+)["'][^>]+count\.js/g)) events.add(m[1]);
  };
  for (const rel of ["index.html", "fr/index.html", "play/index.html", "test/index.html"]) scan(rel);
  return events;
}

describe("counter allowlist covers static call sites", () => {
  const playHtml = readFileSync(repoPath("play/index.html"), "utf8");
  const countSrc = readFileSync(repoPath("assets/count.js"), "utf8");

  it("SixwaysCount string literals on /play are on the worker allowlist", () => {
    const literals = literalSixwaysCountEvents(playHtml);
  const expected = new Set([
      "play", "play_daily", "complete", "shared", "share", "c1v2_dismiss_t"
    ]);
    for (const name of expected) assert.ok(literals.has(name), "expected literal " + name);
    for (const name of literals) {
      assert.ok(ALLOWED.has(name), "SixwaysCount literal not allowed: " + name);
    }
  });

  it("c1Count expansion is exactly the nine c1v2 names, all allowlisted", () => {
    // The prefix must come from c1Count itself, not just this file.
    assert.match(playHtml, /SixwaysCount\(\s*["']c1v2_["']\s*\+\s*name/);
    const events = c1v2EventsFromHtml(playHtml);
    assert.deepEqual([...events].sort(), [
      "c1v2_dismiss_t", "c1v2_play_c", "c1v2_play_t", "c1v2_share_c",
      "c1v2_share_t", "c1v2_show_c", "c1v2_show_t", "c1v2_store_c",
      "c1v2_store_t"
    ]);
    for (const name of events) assert.ok(ALLOWED.has(name), "c1v2 event not allowed: " + name);
    // No call site may emit an archived namespace, either quote style.
    assert.equal(/SixwaysCount\(\s*["']c1r?_/.test(playHtml), false);
  });

  it("count.js send() literals and data-event page names are allowed", () => {
    for (const name of countJsLiteralSends(countSrc)) {
      assert.ok(ALLOWED.has(name), "count.js send literal not allowed: " + name);
    }
    for (const page of dataEventsFromHtmlFiles()) {
      assert.ok(ALLOWED.has(page), "data-event page not allowed: " + page);
      if (["visit", "playpage", "test"].includes(page)) {
        for (const bucket of SRC_BUCKETS) {
          assert.ok(ALLOWED.has("src_" + page + "_" + bucket));
        }
      }
    }
  });

  it("vitals and dynamic win templates stay inside the documented sets", () => {
    for (const metric of ["inp", "lcp", "cls"]) {
      for (const bucket of ["good", "mid", "poor"]) {
        assert.ok(ALLOWED.has(metric + "_" + bucket));
      }
    }
    const winEvents = new Set(buildWinEvents());
    for (const e of winEvents) assert.ok(ALLOWED.has(e));
    for (const page of SRC_PAGES) {
      for (const b of SRC_BUCKETS) assert.ok(ALLOWED.has("src_" + page + "_" + b));
    }
    assert.deepEqual(new Set(WIN_BUCKETS), new Set(["lt60", "60to120", "120to300", "300to600", "gt600"]));
  });

  it("play start templates stay inside the documented size and difficulty sets", () => {
    const startEvents = new Set(buildStartEvents());
    assert.equal(startEvents.size, 12);
    for (const e of startEvents) assert.ok(ALLOWED.has(e), e);
    assert.match(playHtml, /SixwaysCount\("play_" \+ n \+ "_" \+ d\)/);
    assert.match(playHtml, /SixwaysCount\("play_daily"\)/);
    assert.equal(/SixwaysCount\("play_daily_"/.test(playHtml), false);
    for (const n of START_SIZES) {
      for (const d of START_DIFFS) {
        assert.ok(ALLOWED.has("play_" + n + "_" + d));
      }
    }
  });

  it("countPlayStart is the single start gate used by tap and draw", () => {
    assert.match(playHtml, /function countPlayStart\(/);
    const calls = playHtml.match(/countPlayStart\(\)/g) || [];
    assert.ok(calls.length >= 2, "expected tap and draw call sites");
    assert.equal(/if \(!window\.__swPlayFired\) \{ window\.__swPlayFired = true; if \(window\.SixwaysCount\) window\.SixwaysCount\("play"\)/.test(playHtml), false);
  });
});

describe("clean alias HTML stays counter-free", () => {
  const aliasDirs = ["ig", "yt", "x"];
  for (const dir of aliasDirs) {
    for (const sub of ["index.html", "test/index.html"]) {
      const rel = join(dir, sub);
      it(rel + " does not load count.js or beacon to /api/count", () => {
        const html = readFileSync(repoPath(rel), "utf8");
        assert.equal(/<script[^>]+src=["'][^"']*count\.js/.test(html), false);
        assert.equal(/\/api\/count/.test(html), false);
      });
    }
  }
});