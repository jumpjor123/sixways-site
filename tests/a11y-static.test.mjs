import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { playIndexHtml } from "./helpers/play-page.mjs";

describe("play page static accessibility contracts", () => {
  it("exposes polite status region and labelled board", () => {
    assert.ok(playIndexHtml.includes('id="live-region"'));
    assert.ok(playIndexHtml.includes('role="status"'));
    assert.ok(playIndexHtml.includes('aria-live="polite"'));
    assert.match(playIndexHtml, /id="board"[^>]*role="group"[^>]*aria-label=/);
  });

  it("wires win dialog and primary modals for assistive tech", () => {
    assert.match(playIndexHtml, /id="win"[^>]*role="dialog"[^>]*aria-labelledby="win-title"/);
    assert.match(playIndexHtml, /aria-modal="true"/);
  });

  it("keeps a Tab focus-trap handler on open modals", () => {
    assert.match(
      playIndexHtml,
      /addEventListener\(\s*["']keydown["']\s*,\s*function\s*\(\s*e\s*\)\s*\{[\s\S]{0,400}e\.key\s*!==\s*["']Tab["'][\s\S]{0,200}modalStack/
    );
    assert.match(
      playIndexHtml,
      /querySelectorAll\(\s*["']button,\s*\[href\],\s*input,\s*select,\s*textarea,\s*\[tabindex\]/
    );
    assert.match(playIndexHtml, /focusables\[0\]/);
    assert.match(playIndexHtml, /focusables\[focusables\.length\s*-\s*1\]/);
  });

  it("includes global and targeted prefers-reduced-motion rules", () => {
    assert.match(playIndexHtml, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(playIndexHtml, /animation:\s*none\s*!important/);
    assert.match(playIndexHtml, /\.hex\.winlit\s*\{[^}]*transition\s*:\s*none/);
  });

  it("defines :focus-visible outline for interactive controls", () => {
    const rule = playIndexHtml.match(/:focus-visible\s*\{[^}]*outline\s*:\s*([^;}{]+)/);
    assert.ok(rule, ":focus-visible outline rule must exist");
    const outline = rule[1].trim();
    assert.doesNotMatch(outline, /^(none|0(?:\D|$))/i);
    assert.match(outline, /solid/);
  });

  it("uses the French Daily name Défi du jour", () => {
    assert.ok(playIndexHtml.includes("Défi du jour"));
  });

  it("does not use the forbidden French Daily name Course du jour", () => {
    assert.doesNotMatch(playIndexHtml, /course du jour/i);
  });

  // The C1 v2 copy restart (2026-12-20) removed "course
  // quotidienne" from the win-screen prompts, so the guard that
  // PR #17 had to mark expected-failure is a plain test again.
  it("does not use the forbidden French Daily phrasing course quotidienne", () => {
    assert.equal(
      /course quotidienne/i.test(playIndexHtml),
      false,
      "play/index.html still contains the forbidden phrasing course quotidienne"
    );
  });
});
