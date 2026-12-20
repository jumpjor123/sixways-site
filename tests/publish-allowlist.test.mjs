import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import {
  PUBLISH_FILES,
  FORBIDDEN_PREFIXES,
  FORBIDDEN_FILES,
  buildSite,
  validatePublishFiles
} from "../tools/publish-site.mjs";
import { repoPath } from "./helpers/repo.mjs";

/* Pages used to publish the repository root, so internal docs, the
 * counter Worker, and the tests were all served at sixways.app.
 * These tests are what keep the artifact publish-only: the build
 * must refuse forbidden paths outright, the artifact must hold
 * exactly the allowlist, and shipped code must not reference a
 * local file the allowlist forgot — that last one is what makes an
 * explicit file list safe to live with. */

const ALLOW = new Set(PUBLISH_FILES);

function walk(dir, prefix = "") {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? prefix + "/" + entry.name : entry.name;
    if (entry.isDirectory()) out.push(...walk(join(dir, entry.name), rel));
    else out.push(rel);
  }
  return out;
}

/** Map a reference found in `fromFile` to the file Pages would serve,
 *  or null when the reference isn't a local static file at all. */
function resolveReference(fromFile, ref) {
  if (!ref || ref.startsWith("#") || ref.startsWith("data:") ||
      ref.startsWith("mailto:") || ref.startsWith("tel:") ||
      ref.startsWith("javascript:") || ref.startsWith("//")) return null;
  let path = ref;
  if (/^https?:\/\//.test(ref)) {
    const url = new URL(ref);
    if (url.hostname !== "sixways.app") return null;
    path = url.pathname;
  }
  path = path.split(/[?#]/)[0];
  if (path === "" || path.startsWith("/api/")) return null; // Worker, not Pages
  let candidate;
  if (path.startsWith("/")) {
    candidate = path.slice(1);
  } else {
    const base = dirname(fromFile);
    candidate = posix.normalize(posix.join(base === "." ? "" : base, path));
  }
  if (candidate.endsWith("/")) candidate = candidate.slice(0, -1);
  if (candidate === "" || candidate === ".") return "index.html";
  if (ALLOW.has(candidate)) return candidate;
  if (ALLOW.has(candidate + "/index.html")) return candidate + "/index.html";
  if (ALLOW.has(candidate + ".html")) return candidate + ".html";
  return candidate;
}

function referencesIn(file) {
  const src = readFileSync(repoPath(file), "utf8");
  const refs = [];
  if (file.endsWith(".html")) {
    for (const m of src.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/g)) refs.push(m[1]);
    // Inline fetches: the board pools live here, not in an attribute.
    for (const m of src.matchAll(/\bfetch\(\s*["']([^"']+)["']/g)) refs.push(m[1]);
    // Paths the page's own script swaps in at runtime — the French
    // badge and footer links on the play page are strings, so an
    // attribute-only scan would never notice them going missing.
    for (const m of src.matchAll(/["'](\.\.\/[A-Za-z0-9_./?=&%#-]*|\.\.\/)["']/g)) refs.push(m[1]);
    for (const m of src.matchAll(/\bsrcset\s*=\s*["']([^"']+)["']/g)) {
      for (const part of m[1].split(",")) refs.push(part.trim().split(/\s+/)[0]);
    }
  }
  if (file.endsWith(".css")) {
    for (const m of src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) refs.push(m[1]);
  }
  // Shipped scripts, the service worker aside: sw.js names prefixes
  // like "/icons/" as well as files, and its precache list gets its
  // own exact check below.
  if (file.endsWith(".js") && file !== "sw.js") {
    for (const m of src.matchAll(/["'](\/[A-Za-z0-9_./-]+)["']/g)) refs.push(m[1]);
  }
  return refs;
}

describe("publish allowlist", () => {
  it("is valid as committed: every entry exists and none is forbidden", () => {
    assert.deepEqual(validatePublishFiles(PUBLISH_FILES), []);
  });

  it("refuses forbidden, escaping, and missing paths even if someone lists them", () => {
    const bad = [
      "AGENTS.md", "docs/parity-ledger.md", "counter/worker.js",
      "tools/generation/artifact-test.mjs", "tests/aliases.test.mjs",
      "play/test/share-link-vectors.json", "package.json", "test.md",
      ".github/workflows/test.yml", "../outside.txt", "/absolute.txt",
      "assets/", "no-such-page.html", "index.html", "index.html",
      // Spellings that reach a forbidden file without matching a
      // forbidden string, plus the case a Mac would happily open.
      "./AGENTS.md", "./docs/DESIGN.md", "play//test/share-link-vectors.json",
      "assets/../docs/DESIGN.md", "agents.md", "DOCS/DESIGN.md",
      "Counter/worker.js"
    ];
    const problems = validatePublishFiles(bad);
    for (const file of new Set(bad)) {
      assert.ok(problems.some((p) => p.startsWith(file + ":")),
        file + " should have been refused, got: " + problems.join("; "));
    }
    assert.throws(() => buildSite(join(tmpdir(), "sixways-never"), undefined, bad),
      /not safe to build/);
  });

  it("won't clear the repository, a source directory, or the filesystem root", () => {
    for (const out of ["/", repoPath(), repoPath("play"), repoPath("tests"),
                       repoPath("docs"), repoPath(".."), repoPath("_site", "nested")]) {
      assert.throws(() => buildSite(out), /refusing to clear/, out);
    }
  });

  it("builds an artifact holding exactly the allowlist", () => {
    const dir = mkdtempSync(join(tmpdir(), "sixways-publish-"));
    try {
      const out = join(dir, "_site");
      buildSite(out);
      assert.deepEqual(walk(out).sort(), PUBLISH_FILES.slice().sort());
      for (const file of walk(out)) {
        assert.ok(!FORBIDDEN_FILES.includes(file), file);
        assert.ok(!FORBIDDEN_PREFIXES.some((p) => file.startsWith(p)), file);
        // Copied, not transformed: the artifact is the committed file.
        assert.deepEqual(readFileSync(join(out, file)), readFileSync(repoPath(file)), file);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("carries the files nothing in the code links to, but the platforms require", () => {
    for (const file of [
      ".well-known/apple-app-site-association",
      ".well-known/assetlinks.json",
      "CNAME", ".nojekyll", "robots.txt", "sitemap.xml", "llms.txt",
      "sw.js", "manifest.webmanifest", "apple-touch-icon.png",
      "stats.html", "get/index.html",
      "ig/index.html", "ig/test/index.html",
      "x/index.html", "x/test/index.html",
      "yt/index.html", "yt/test/index.html"
    ]) assert.ok(ALLOW.has(file), file + " must stay published");
  });

  it("carries every local file the shipped pages, styles, and scripts reference", () => {
    const missing = [];
    for (const file of PUBLISH_FILES) {
      for (const ref of referencesIn(file)) {
        const resolved = resolveReference(file, ref);
        if (resolved && !ALLOW.has(resolved)) {
          missing.push(file + " -> " + ref + " (" + resolved + ")");
        }
      }
    }
    assert.deepEqual(missing, [],
      "referenced but not published; add the file to tools/publish-site.mjs " +
      "or fix the reference:\n" + missing.join("\n"));
  });

  it("carries the service worker precache, manifest icons, and crawler links", () => {
    const required = new Map(); // file -> where the requirement comes from
    const need = (from, ref) => {
      const resolved = resolveReference(from, ref);
      if (resolved) required.set(resolved, from);
    };
    const sw = readFileSync(repoPath("sw.js"), "utf8");
    const precache = sw.slice(sw.indexOf("var PRECACHE"), sw.indexOf("];", sw.indexOf("var PRECACHE")));
    for (const m of precache.matchAll(/"([^"]+)"/g)) need("sw.js", m[1]);
    const manifest = JSON.parse(readFileSync(repoPath("manifest.webmanifest"), "utf8"));
    for (const icon of manifest.icons) need("manifest.webmanifest", icon.src);
    need("manifest.webmanifest", manifest.start_url);
    for (const m of readFileSync(repoPath("sitemap.xml"), "utf8")
      .matchAll(/(?:<loc>|href=")(https:\/\/sixways\.app[^<"]+)/g)) need("sitemap.xml", m[1]);
    for (const m of readFileSync(repoPath("llms.txt"), "utf8")
      .matchAll(/\((https:\/\/sixways\.app[^)]+)\)/g)) need("llms.txt", m[1]);
    for (const m of readFileSync(repoPath("robots.txt"), "utf8")
      .matchAll(/Sitemap:\s*(\S+)/g)) need("robots.txt", m[1]);
    need("assets/sw-register.js", "/sw.js");

    assert.ok(required.size >= 20, "the scan found suspiciously little");
    const missing = [...required].filter(([file]) => !ALLOW.has(file))
      .map(([file, from]) => from + " needs " + file);
    assert.deepEqual(missing, [], missing.join("\n"));
  });

  it("keeps the deliberate Markdown twins, and only those", () => {
    assert.match(readFileSync(repoPath("index.html"), "utf8"),
      /rel="alternate" type="text\/markdown" href="https:\/\/sixways\.app\/index\.md"/);
    assert.match(readFileSync(repoPath("test/index.html"), "utf8"),
      /rel="alternate" type="text\/markdown" href="https:\/\/sixways\.app\/android-test\.md"/);
    assert.deepEqual(PUBLISH_FILES.filter((f) => f.endsWith(".md")).sort(),
      ["android-test.md", "index.md"]);
  });

  it("ships no former product name and no personal names", () => {
    // Spelled from codes because the repository rule is that the
    // former name never appears in code at all — a guard that
    // printed it would break the rule it enforces.
    const formerName = String.fromCharCode(114, 105, 107, 117, 100, 111);
    const banned = new RegExp("\\b(" + formerName + "|jordan|alexandre|isaac)\\b", "i");
    const hits = [];
    for (const file of PUBLISH_FILES) {
      if (!/\.(html|js|css|md|txt|xml|webmanifest|json)$/.test(file) && file !== "CNAME") continue;
      const src = readFileSync(repoPath(file), "utf8");
      src.split("\n").forEach((line, i) => {
        if (banned.test(line)) hits.push(file + ":" + (i + 1) + ": " + line.trim().slice(0, 120));
      });
    }
    assert.deepEqual(hits, [], hits.join("\n"));
  });
});
