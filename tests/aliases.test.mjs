import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { aliasHtml, runAlias, loadCountJs } from "./helpers/browser.mjs";

const ALIASES = [
  { path: "ig/index.html", href: "https://sixways.app/ig", dest: "/play/", bucket: "instagram" },
  { path: "yt/index.html", href: "https://sixways.app/yt", dest: "/play/", bucket: "youtube" },
  { path: "x/index.html", href: "https://sixways.app/x", dest: "/play/", bucket: "x" },
  { path: "ig/test/index.html", href: "https://sixways.app/ig/test", dest: "/test/", bucket: "instagram" },
  { path: "yt/test/index.html", href: "https://sixways.app/yt/test", dest: "/test/", bucket: "youtube" },
  { path: "x/test/index.html", href: "https://sixways.app/x/test", dest: "/test/", bucket: "x" }
];

describe("clean aliases handoff", () => {
  for (const alias of ALIASES) {
    it(alias.path + " lands on " + alias.dest + " with bucket " + alias.bucket, () => {
      const html = aliasHtml(alias.path);
      assert.equal(/<script[^>]+src=["'][^"']*count\.js/.test(html), false, alias.path + " must not load the counter");
      assert.equal(/<script[^>]+src=["'][^"']*\/api\/count/.test(html), false);
      const result = runAlias(html, { href: alias.href });
      assert.equal(result.stored, alias.bucket);
      assert.equal(result.replaced, alias.dest);
      assert.equal(result.replaced.includes("src="), false);

      const destPath = alias.dest === "/play/" ? "https://sixways.app/play/" : "https://sixways.app/test/";
      const pageEvent = alias.dest === "/play/" ? "playpage" : "test";
      const page = loadCountJs({
        href: destPath,
        referrer: alias.href,
        session: { "sixways.src": alias.bucket },
        dataEvent: pageEvent
      });
      assert.equal(page.bucket, alias.bucket);
      assert.ok(page.events().includes("src_" + pageEvent + "_" + alias.bucket));
    });
  }

  it("falls back to ?src= when sessionStorage throws", () => {
    const html = aliasHtml("ig/index.html");
    const result = runAlias(html, { href: "https://sixways.app/ig", sessionMode: "blocked" });
    assert.equal(result.replaced, "/play/?src=instagram");
  });

  it("falls back to ?src= when sessionStorage silently discards writes", () => {
    const html = aliasHtml("yt/index.html");
    const result = runAlias(html, { href: "https://sixways.app/yt", sessionMode: "discard" });
    assert.equal(result.replaced, "/play/?src=youtube");
  });

  it("falls back on a /test alias the same way", () => {
    const html = aliasHtml("x/test/index.html");
    const result = runAlias(html, { href: "https://sixways.app/x/test", sessionMode: "blocked" });
    assert.equal(result.replaced, "/test/?src=x");
  });

  it("lets a board code ride along only to /play/", () => {
    const play = runAlias(aliasHtml("ig/index.html"), { href: "https://sixways.app/ig?b=44xdwt5hm" });
    assert.equal(play.replaced, "/play/?b=44xdwt5hm");
    const test = runAlias(aliasHtml("ig/test/index.html"), { href: "https://sixways.app/ig/test?b=44xdwt5hm" });
    assert.equal(test.replaced, "/test/");
  });

  it("never lets a stray src= on an alias override the alias itself", () => {
    const result = runAlias(aliasHtml("ig/index.html"), {
      href: "https://sixways.app/ig?src=reddit"
    });
    assert.equal(result.stored, "instagram");
    assert.equal(result.replaced, "/play/");
  });

  it("drops every query parameter other than a play board code", () => {
    const result = runAlias(aliasHtml("yt/index.html"), {
      href: "https://sixways.app/yt?utm_source=newsletter&foo=1&src=other"
    });
    assert.equal(result.replaced, "/play/");
  });

  it("preserves the hash across the handoff", () => {
    const result = runAlias(aliasHtml("x/index.html"), {
      href: "https://sixways.app/x?b=44xdwt5hm#daily"
    });
    assert.equal(result.replaced, "/play/?b=44xdwt5hm#daily");
  });

  it("preserves the hash on the storage-blocked fallback too", () => {
    const result = runAlias(aliasHtml("ig/index.html"), {
      href: "https://sixways.app/ig#rules",
      sessionMode: "blocked"
    });
    assert.equal(result.replaced, "/play/?src=instagram#rules");
  });
});

describe("alias regressions on the destination pages", () => {
  it("still reads a hidden ?src=reddit board link as reddit", () => {
    const page = loadCountJs({
      href: "https://sixways.app/play/?b=44xdwt5hm&src=reddit",
      dataEvent: "playpage"
    });
    assert.equal(page.bucket, "reddit");
  });

  it("still reads a plain /play/ arrival as direct", () => {
    const page = loadCountJs({
      href: "https://sixways.app/play/",
      dataEvent: "playpage"
    });
    assert.equal(page.bucket, "direct");
  });
});
