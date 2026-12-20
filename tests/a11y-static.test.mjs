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
    assert.match(playIndexHtml, /Focus trap \(a11y fix 9\)/);
  });

  it("includes global and targeted prefers-reduced-motion rules", () => {
    assert.match(playIndexHtml, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(playIndexHtml, /animation: none !important/);
    assert.match(playIndexHtml, /\.hex\.winlit \{ transition: none/);
  });

  it("defines :focus-visible outline for interactive controls", () => {
    assert.match(playIndexHtml, /:focus-visible \{ outline: 3px solid var\(--teal\)/);
  });

  it("documents French Daily label id without forbidden alternates", () => {
    assert.ok(!playIndexHtml.includes("Course du jour"));
    assert.ok(playIndexHtml.includes("Défi du jour") || playIndexHtml.includes("dailyRace"));
  });
});