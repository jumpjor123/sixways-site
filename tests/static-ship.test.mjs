import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { repoPath } from "./helpers/repo.mjs";
import { resolveSitePath, resolveSiteUrl } from "./helpers/site-path.mjs";

function extractPrecache(swSrc) {
  const start = swSrc.indexOf("var PRECACHE = [");
  assert.ok(start >= 0, "PRECACHE array not found in sw.js");
  const from = swSrc.indexOf("[", start);
  let depth = 0;
  for (let i = from; i < swSrc.length; i++) {
    if (swSrc[i] === "[") depth++;
    else if (swSrc[i] === "]") {
      depth--;
      if (depth === 0) {
        return Function("return " + swSrc.slice(from, i + 1))();
      }
    }
  }
  throw new Error("unclosed PRECACHE array");
}

describe("service worker precache matches shipped files", () => {
  const swSrc = readFileSync(repoPath("sw.js"), "utf8");
  const precache = extractPrecache(swSrc);

  it("lists every offline shell asset that exists in the repo", () => {
    assert.ok(precache.length >= 10);
    const missing = [];
    for (const urlPath of precache) {
      const rel = resolveSitePath(urlPath);
      if (!rel) missing.push(urlPath);
    }
    assert.deepEqual(missing, [], "PRECACHE paths with no file: " + missing.join(", "));
  });

  it("does not omit play assets referenced from the precached play page", () => {
    const playHtml = readFileSync(repoPath("play/index.html"), "utf8");
    const scriptSrcs = [...playHtml.matchAll(/<script[^>]+src=["']([^"']+)["']/g)].map((m) => m[1]);
    const linkHrefs = [...playHtml.matchAll(/<link[^>]+href=["']([^"']+\.css)["']/g)].map((m) => m[1]);
    const precacheSet = new Set(precache);
    const required = [];
    for (const src of scriptSrcs.concat(linkHrefs)) {
      const urlPath = src.startsWith("../")
        ? "/assets/" + src.replace(/^\.\.\/assets\//, "")
        : src.startsWith("/")
          ? src
          : "/play/" + src;
      if (urlPath.startsWith("/assets/") || urlPath.startsWith("/play/")) {
        if (!precacheSet.has(urlPath)) required.push(urlPath);
      }
    }
    assert.deepEqual(required, [], "play boot assets missing from PRECACHE: " + required.join(", "));
  });
});

describe("manifest and icon references resolve", () => {
  const manifest = JSON.parse(readFileSync(repoPath("manifest.webmanifest"), "utf8"));

  it("points every manifest icon at a file on disk", () => {
    for (const icon of manifest.icons) {
      const rel = resolveSitePath(icon.src);
      assert.ok(rel, "missing icon file for " + icon.src);
    }
  });

  it("matches icons linked from the play page and service worker precache", () => {
    const swPrecache = extractPrecache(readFileSync(repoPath("sw.js"), "utf8"));
    for (const icon of manifest.icons) {
      assert.ok(swPrecache.includes(icon.src), icon.src + " should be precached");
    }
    const playHtml = readFileSync(repoPath("play/index.html"), "utf8");
    assert.match(playHtml, /href="\/manifest\.webmanifest"/);
    assert.ok(existsSync(repoPath("apple-touch-icon.png")), "apple-touch-icon.png");
    assert.ok(swPrecache.includes("/icons/icon-192.png"));
  });
});

describe("sitemap URLs map to real routes", () => {
  const xml = readFileSync(repoPath("sitemap.xml"), "utf8");
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);

  for (const loc of locs) {
    it(loc + " resolves under the repo", () => {
      const { external, rel } = resolveSiteUrl(loc);
      assert.equal(external, false);
      assert.ok(rel, "no file for sitemap URL " + loc);
    });
  }
});

describe("llms.txt URLs map to real routes", () => {
  const txt = readFileSync(repoPath("llms.txt"), "utf8");
  const links = [...txt.matchAll(/\((https:\/\/sixways\.app[^)]+)\)/g)].map((m) => m[1]);

  it("documents at least the primary funnels", () => {
    assert.ok(links.length >= 5);
  });

  for (const href of links) {
    it(href + " resolves under the repo", () => {
      const { rel } = resolveSiteUrl(href);
      assert.ok(rel, "no file for llms link " + href);
    });
  }
});