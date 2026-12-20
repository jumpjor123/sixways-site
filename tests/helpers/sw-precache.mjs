import assert from "node:assert/strict";

export function extractPrecache(swSrc) {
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