/* Build the publish-only GitHub Pages artifact.
 *
 * GitHub Pages used to publish the main branch from the repository
 * root, which served the whole repository at sixways.app: agent
 * guidance, internal docs, the counter Worker, tools, and tests
 * included. This script is the fix's core. It copies an explicit
 * list of files — only what a browser, a crawler, or an app-link
 * verifier actually requests — into an output directory, and the
 * Pages workflow uploads that directory and nothing else.
 *
 * The list names files, never directories or globs, so dropping a
 * new file into assets/ or play/ cannot ship it by accident. The
 * cost of that strictness is real and deliberate: a genuinely new
 * page or asset stays unpublished until someone adds it here.
 * tests/publish-allowlist.test.mjs softens that cost by failing
 * when shipped code references a local file the list doesn't
 * carry, and it also fails if a forbidden path ever gets in.
 *
 * Usage: node tools/publish-site.mjs [output-dir]   (default _site)
 */
import { cpSync, existsSync, lstatSync, mkdirSync, realpathSync, rmSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const PUBLISH_FILES = [
  // Pages plumbing. The custom domain lives in the repository
  // settings once Pages deploys from Actions, and an artifact
  // isn't Jekyll-processed, so neither file changes behaviour;
  // both stay so the artifact matches what legacy publishing
  // served and a rollback doesn't have to think about them.
  ".nojekyll",
  "CNAME",

  // App-link verification. Hidden by name, which is exactly why
  // the workflow sets include-hidden-files: the upload action
  // excludes dotfiles by default and would silently break
  // universal links and Android app links without it.
  ".well-known/apple-app-site-association",
  ".well-known/assetlinks.json",

  // Pages, English and French, plus the shared stylesheet.
  "index.html",
  "privacy.html",
  "support.html",
  "stats.html",
  "styles.css",
  "fr/index.html",
  "fr/privacy.html",
  "fr/support.html",

  // The game: page, core, landscape layer, and both board pools
  // the page fetches. play/test/ is not here on purpose.
  "play/index.html",
  "play/sixways-core.js",
  "play/web-landscape.css",
  "play/web-landscape.js",
  "play/daily-pool-v1.json",
  "play/freeplay-pool-v1.json",

  // Funnels and clean aliases. /test/ and its QR code are the
  // tester signup; ig/yt/x (+/test) are the addresses humans read.
  "get/index.html",
  "test/index.html",
  "test/qr-optin.png",
  "ig/index.html",
  "ig/test/index.html",
  "x/index.html",
  "x/test/index.html",
  "yt/index.html",
  "yt/test/index.html",

  // Scripts and artwork the pages load, plus the install icons.
  "assets/app-store-badge-en.svg",
  "assets/app-store-badge-fr.svg",
  "assets/count.js",
  "assets/install.js",
  "assets/sw-register.js",
  "assets/vitals.js",
  "assets/web-vitals.js",
  "apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/icon-maskable-512.png",

  // Offline shell, install manifest, and crawler surface. The
  // two Markdown files are deliberate machine-readable twins:
  // index.html links /index.md and test/index.html links
  // /android-test.md as rel=alternate. test.md is not one of
  // them — a Worker route captures /test*, so that file is a
  // stale leftover the site already answers 404 for.
  "sw.js",
  "manifest.webmanifest",
  "robots.txt",
  "sitemap.xml",
  "llms.txt",
  "index.md",
  "android-test.md"
];

/* Defence in depth, independent of the list above: even a careless
 * edit to PUBLISH_FILES can't put these in the artifact, because
 * the build refuses them and the test asserts the refusal. */
export const FORBIDDEN_PREFIXES = [
  ".cursor/",
  ".github/",
  "counter/",
  "docs/",
  "experiments/",
  "play/test/",
  "tests/",
  "tools/",
  "worker/"
];

export const FORBIDDEN_FILES = [
  ".gitignore",
  "AGENTS.md",
  "README.md",
  "package.json",
  "test.md"
];

export function validatePublishFiles(files, root = ROOT) {
  const problems = [];
  const seen = new Set();
  for (const file of files) {
    if (typeof file !== "string" || file === "") {
      problems.push("empty or non-string entry");
      continue;
    }
    if (seen.has(file)) problems.push(file + ": listed twice");
    seen.add(file);
    // Every segment has to be a plain name. "./docs/x", "play//test/x"
    // and "a/../docs/x" all resolve to forbidden files while matching
    // none of the forbidden strings, so they're refused here rather
    // than normalised into something the next check might miss.
    if (file.includes("\\") ||
        file.split("/").some((seg) => seg === "" || seg === "." || seg === "..")) {
      problems.push(file + ": not a clean repository-relative file path");
      continue;
    }
    // Case-folded, because a case-insensitive filesystem happily
    // opens "agents.md" and "DOCS/DESIGN.md".
    const folded = file.toLowerCase();
    if (FORBIDDEN_FILES.some((f) => f.toLowerCase() === folded) ||
        FORBIDDEN_PREFIXES.some((p) => folded.startsWith(p))) {
      problems.push(file + ": forbidden, this never ships");
      continue;
    }
    const abs = join(root, file);
    if (!existsSync(abs)) {
      problems.push(file + ": listed but missing from the repository");
      continue;
    }
    const stat = lstatSync(abs);
    if (stat.isSymbolicLink() || !stat.isFile()) {
      problems.push(file + ": not a regular file");
      continue;
    }
    // The leaf being a regular file isn't enough: a symlinked
    // directory anywhere above it would let the copy read from
    // outside the repository.
    if (realpathSync(abs) !== join(realpathSync(root), file)) {
      problems.push(file + ": resolves outside its repository path");
    }
  }
  return problems;
}

export function buildSite(outDir, root = ROOT, files = PUBLISH_FILES) {
  const problems = validatePublishFiles(files, root);
  if (problems.length) {
    throw new Error("publish allowlist is not safe to build:\n  " +
      problems.join("\n  "));
  }
  const out = resolve(outDir);
  // The build clears its output directory, so the guard has to be
  // strict about where that can be: never the filesystem root,
  // never the repository or an ancestor of it, and inside the
  // repository only the one directory the workflow uses. Without
  // the last rule, `node tools/publish-site.mjs play` would delete
  // the game and call it a build.
  const relToRoot = relative(out, root);
  const holdsRepo = relToRoot === "" ||
    (!relToRoot.startsWith(".." + sep) && relToRoot !== ".." && !isAbsolute(relToRoot));
  const relInRepo = relative(root, out);
  const insideRepo = relInRepo !== "" && !relInRepo.startsWith(".." + sep) &&
    relInRepo !== ".." && !isAbsolute(relInRepo);
  if (dirname(out) === out || holdsRepo || existsSync(join(out, ".git")) ||
      (insideRepo && out !== join(root, "_site"))) {
    throw new Error("refusing to clear " + out +
      ": build into _site or a directory outside the repository");
  }
  rmSync(out, { recursive: true, force: true });
  for (const file of files) {
    const dest = join(out, file);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(join(root, file), dest);
  }
  return files.slice();
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2] || join(ROOT, "_site");
  const files = buildSite(outDir);
  console.log("published " + files.length + " files to " + resolve(outDir));
  for (const file of files) console.log("  " + file);
}
