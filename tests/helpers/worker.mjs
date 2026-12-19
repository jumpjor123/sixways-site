import { readFileSync } from "node:fs";
import { repoPath } from "./repo.mjs";
import { createD1Fake, createKvFake } from "./d1-fake.mjs";

let cached;

export async function loadWorker(relPath = "counter/worker.js") {
  if (relPath === "counter/worker.js" && cached) return cached;
  const src = readFileSync(repoPath(relPath), "utf8");
  const url = "data:text/javascript;charset=utf-8," + encodeURIComponent(src) +
    "#" + encodeURIComponent(relPath) + "-" + src.length;
  const mod = await import(url);
  if (relPath === "counter/worker.js") cached = mod.default;
  return mod.default;
}

export function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function last30Keys(now = new Date()) {
  const keys = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i));
    keys.push(d.toISOString().slice(0, 10));
  }
  return keys;
}

export function makeEnv(overrides = {}) {
  return {
    DB: overrides.DB || createD1Fake(),
    COUNTS: overrides.COUNTS || createKvFake(),
    COUNTS_KEY: overrides.COUNTS_KEY === undefined ? "test-key" : overrides.COUNTS_KEY
  };
}

export async function countBeacon(worker, env, event, method = "POST") {
  const url = "https://sixways.app/api/count?e=" + encodeURIComponent(event);
  return worker.fetch(new Request(url, { method }), env, {});
}

export async function readCounts(worker, env, key = "test-key") {
  const url = "https://sixways.app/api/counts?k=" + encodeURIComponent(key);
  return worker.fetch(new Request(url, { method: "GET" }), env, {});
}
