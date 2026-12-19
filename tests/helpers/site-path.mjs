import { existsSync } from "node:fs";
import { join } from "node:path";
import { repoPath } from "./repo.mjs";

/** Map a sixways.app pathname to an on-disk file under the repo root. */
export function resolveSitePath(pathname) {
  let p = pathname;
  if (!p.startsWith("/")) p = "/" + p;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);

  const candidates = [];
  const leaf = p.slice(1);
  const looksLikeFile = /\.[a-z0-9]+$/i.test(leaf);
  if (p === "/" || p === "") {
    candidates.push("index.html");
  } else if (looksLikeFile) {
    candidates.push(leaf);
  } else {
    candidates.push(join(p.slice(1), "index.html").replace(/\\/g, "/"));
    candidates.push(p.slice(1) + ".html");
  }
  for (const rel of candidates) {
    const abs = repoPath(rel);
    if (existsSync(abs)) return rel;
  }
  return null;
}

export function resolveSiteUrl(urlStr) {
  const u = new URL(urlStr);
  if (u.hostname !== "sixways.app") return { external: true };
  const rel = resolveSitePath(u.pathname);
  return { external: false, rel, pathname: u.pathname };
}