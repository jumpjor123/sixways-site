import { readFileSync } from "node:fs";
import vm from "node:vm";
import { repoPath } from "./repo.mjs";

const html = readFileSync(repoPath("play/index.html"), "utf8");

function countNeedle(haystack, needle) {
  let n = 0;
  let from = 0;
  while (true) {
    const i = haystack.indexOf(needle, from);
    if (i < 0) return n;
    n++;
    from = i + needle.length;
  }
}

/** Slice from `startNeedle` through text before `endNeedle` (exclusive). */
export function slicePlaySource(startNeedle, endNeedle) {
  const startHits = countNeedle(html, startNeedle);
  if (startHits === 0) {
    throw new Error("play source slice start needle not found: " + startNeedle);
  }
  if (startHits !== 1) {
    throw new Error("play source slice start needle is not unique (" + startHits + " hits): " + startNeedle);
  }
  const start = html.indexOf(startNeedle);
  const end = html.indexOf(endNeedle, start);
  if (end < 0) {
    throw new Error("play source slice end needle not found: " + endNeedle);
  }
  if (end <= start) {
    throw new Error("play source slice end needle is not after start: " + endNeedle);
  }
  return html.slice(start, end);
}

/** Run extracted page JS in a fresh VM context; returns the context. */
export function runInPlayContext(source, extra = {}) {
  const ctx = { console, JSON, Math, Number, Array, Map, Set, String, Object, isFinite, Promise, ...extra };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return ctx;
}

export { html as playIndexHtml };
