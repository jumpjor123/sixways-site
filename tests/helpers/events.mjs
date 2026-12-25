import { readFileSync } from "node:fs";
import { repoPath } from "./repo.mjs";

export const WIN_BUCKETS = ["lt60", "60to120", "120to300", "300to600", "gt600"];
export const SRC_BUCKETS = ["reddit", "youtube", "instagram", "x", "search", "direct", "share", "other"];
export const SRC_PAGES = ["visit", "playpage", "test", "shared"];
export const START_SIZES = [36, 60, 90];
export const START_DIFFS = ["easy", "medium", "hard", "expert"];

export function buildWinEvents() {
  const events = [];
  for (const n of [36, 60, 90]) {
    for (const d of ["easy", "medium", "hard", "expert"]) {
      for (const b of WIN_BUCKETS) events.push("win_" + n + "_" + d + "_" + b);
    }
  }
  for (const b of WIN_BUCKETS) events.push("win_daily_" + b);
  return events;
}

export function buildSrcEvents() {
  const events = [];
  for (const p of SRC_PAGES) {
    for (const b of SRC_BUCKETS) events.push("src_" + p + "_" + b);
  }
  return events;
}

export function buildStartEvents() {
  const events = [];
  for (const n of START_SIZES) {
    for (const d of START_DIFFS) events.push("play_" + n + "_" + d);
  }
  return events;
}

export const PLAIN_EVENTS = [
  "visit", "play", "complete", "store", "test", "shared", "share",
  "c1_play_c", "c1_play_t", "c1_show_c", "c1_show_t",
  "c1_store_c", "c1_store_t", "c1_share_c", "c1_share_t",
  "inp_good", "inp_mid", "inp_poor",
  "lcp_good", "lcp_mid", "lcp_poor",
  "cls_good", "cls_mid", "cls_poor",
  "playpage", "play_daily",
  "store_apple", "store_google", "store_tester",
  "player_new", "player_returning", "test_beacon",
  "c1r_play_c", "c1r_play_t", "c1r_show_c", "c1r_show_t",
  "c1r_store_c", "c1r_store_t", "c1r_share_c", "c1r_share_t",
  "c1r_dismiss_t",
  "c1v2_play_c", "c1v2_play_t", "c1v2_show_c", "c1v2_show_t",
  "c1v2_store_c", "c1v2_store_t", "c1v2_share_c", "c1v2_share_t",
  "c1v2_dismiss_t"
];

export function documentedEvents() {
  return PLAIN_EVENTS.concat(buildWinEvents(), buildSrcEvents(), buildStartEvents());
}

function extractAssignedArray(src, marker) {
  const start = src.indexOf(marker);
  if (start < 0) throw new Error("missing " + marker);
  const from = src.indexOf("[", start);
  let depth = 0;
  for (let i = from; i < src.length; i++) {
    if (src[i] === "[") depth++;
    else if (src[i] === "]") {
      depth--;
      if (depth === 0) return src.slice(from, i + 1);
    }
  }
  throw new Error("unclosed array after " + marker);
}

function extractWinBuilder(src) {
  const start = src.indexOf('const WIN_BUCKETS = ["lt60"');
  const endMarker = 'WIN_BUCKETS.forEach(function (b) { WIN_EVENTS.push("win_daily_" + b); });';
  const end = src.indexOf(endMarker);
  if (start < 0 || end < 0) throw new Error("win-event builder not found");
  return src.slice(start, end + endMarker.length);
}

function extractStartBuilder(src) {
  const start = src.indexOf("const START_SIZES = [36, 60, 90];");
  const endMarker = [
    "START_SIZES.forEach(function (n) {",
    "  START_DIFFS.forEach(function (d) {",
    '    START_EVENTS.push("play_" + n + "_" + d);',
    "  });",
    "});"
  ].join("\n");
  const end = src.indexOf(endMarker);
  if (start < 0 || end < 0) throw new Error("start-event builder not found");
  return src.slice(start, end + endMarker.length);
}

export function winEventsFromSource(relPath) {
  const src = readFileSync(repoPath(relPath), "utf8");
  const builder = extractWinBuilder(src);
  const fn = new Function(builder + "\nreturn WIN_EVENTS;");
  return fn();
}

export function startEventsFromSource(relPath) {
  const src = readFileSync(repoPath(relPath), "utf8");
  const builder = extractStartBuilder(src);
  const fn = new Function(builder + "\nreturn START_EVENTS;");
  return fn();
}

export function eventsFromSource(relPath) {
  const src = readFileSync(repoPath(relPath), "utf8");
  const win = winEventsFromSource(relPath);
  const start = startEventsFromSource(relPath);
  const srcEvents = [];
  const srcBuckets = Function("return " + extractAssignedArray(src, "const SRC_BUCKETS"))();
  ["visit", "playpage", "test", "shared"].forEach((p) => {
    srcBuckets.forEach((b) => srcEvents.push("src_" + p + "_" + b));
  });
  const plain = Function("return " + extractAssignedArray(src, "const EVENTS ="))();
  return plain.concat(win, srcEvents, start);
}
