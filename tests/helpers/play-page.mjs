import { readFileSync } from "node:fs";
import vm from "node:vm";
import { repoPath } from "./repo.mjs";

const html = readFileSync(repoPath("play/index.html"), "utf8");

/** Slice from `startNeedle` through text before `endNeedle` (exclusive). */
export function slicePlaySource(startNeedle, endNeedle) {
  const start = html.indexOf(startNeedle);
  const end = html.indexOf(endNeedle, start);
  if (start < 0 || end < 0 || end <= start) {
    throw new Error("play source slice not found: " + startNeedle);
  }
  return html.slice(start, end);
}

/** Run extracted page JS in a fresh VM context; returns the context. */
export function runInPlayContext(source, extra = {}) {
  const ctx = { console, JSON, Math, Number, Array, Map, Set, String, Object, isFinite, ...extra };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  return ctx;
}

export { html as playIndexHtml };