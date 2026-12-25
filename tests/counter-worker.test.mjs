import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  documentedEvents,
  eventsFromSource,
  winEventsFromSource,
  startEventsFromSource,
  buildStartEvents
} from "./helpers/events.mjs";
import { repoPath } from "./helpers/repo.mjs";
import { createD1Fake, createKvFake, createThrowingD1, UPSERT_SQL, READ_SQL } from "./helpers/d1-fake.mjs";
import {
  loadWorker,
  makeEnv,
  countBeacon,
  readCounts,
  utcDay,
  last30Keys
} from "./helpers/worker.mjs";

const worker = await loadWorker();
const EVENTS = documentedEvents();

describe("counter worker validation", () => {
  it("rejects unknown event names with 400 and records nothing", async () => {
    const env = makeEnv();
    for (const name of ["", "nope", "win_36_easy", "src_visit_tiktok", "c1r_play", "c1v2_play", "c1v2_dismiss_c", "VISIT",
      "play_36_easy_extra", "play_48_hard", "play_36_insane", "play_daily_medium",
      "start_36_easy", "play_36_Easy"]) {
      const res = await countBeacon(worker, env, name);
      assert.equal(res.status, 400, "expected 400 for " + JSON.stringify(name));
    }
    const missing = await worker.fetch(new Request("https://sixways.app/api/count", { method: "POST" }), env, {});
    assert.equal(missing.status, 400);
    assert.deepEqual(env.DB.snapshot(), []);
  });

  it("accepts every documented event name with 204", async () => {
    const env = makeEnv();
    assert.equal(EVENTS.length, new Set(EVENTS).size);
    for (const name of EVENTS) {
      const res = await countBeacon(worker, env, name);
      assert.equal(res.status, 204, "expected 204 for " + name);
    }
    const day = utcDay();
    for (const name of EVENTS) {
      assert.equal(env.DB.count(day, name), 1, name + " should have been recorded once");
    }
  });

  it("refuses GET writes, so an image tag elsewhere can't count", async () => {
    const env = makeEnv();
    for (const method of ["GET", "PUT", "DELETE"]) {
      const res = await countBeacon(worker, env, "test_beacon", method);
      assert.equal(res.status, 405, method);
    }
    assert.deepEqual(env.DB.snapshot(), []);
  });

  it("refuses beacons a browser labels cross-site, and only those", async () => {
    const env = makeEnv();
    const beacon = (headers, url = "https://sixways.app/api/count?e=test_beacon") =>
      worker.fetch(new Request(url, { method: "POST", headers }), env, {});

    assert.equal((await beacon({ Origin: "https://elsewhere.example" })).status, 403);
    assert.equal((await beacon({ "Sec-Fetch-Site": "cross-site" })).status, 403);
    assert.equal((await beacon({
      Origin: "https://elsewhere.example", "Sec-Fetch-Site": "cross-site"
    })).status, 403);
    assert.deepEqual(env.DB.snapshot(), [], "a refused beacon records nothing");

    // What the shipped clients actually send, plus the shapes that
    // must keep working: no label at all (our verification beacons),
    // the www name, and the documented off-origin counter host.
    assert.equal((await beacon({
      Origin: "https://sixways.app", "Sec-Fetch-Site": "same-origin"
    })).status, 204);
    assert.equal((await beacon({})).status, 204);
    assert.equal((await beacon({ Origin: "https://www.sixways.app" })).status, 204);
    assert.equal((await beacon(
      { Origin: "https://sixways.app", "Sec-Fetch-Site": "same-site" },
      "https://counter.sixways.app/api/count?e=test_beacon"
    )).status, 204);
    // The other documented off-origin shape: workers.dev shares no
    // registrable domain with the site, so an honest beacon arrives
    // labelled cross-site. Origin has to outrank that label.
    assert.equal((await beacon(
      { Origin: "https://sixways.app", "Sec-Fetch-Site": "cross-site" },
      "https://sixways-counter.example.workers.dev/api/count?e=test_beacon"
    )).status, 204);
    assert.equal(env.DB.count(utcDay(), "test_beacon"), 5);
  });

  it("answers 500 when the D1 write fails, rather than a lying 204", async () => {
    const env = makeEnv({ DB: createThrowingD1() });
    const res = await countBeacon(worker, env, "visit");
    assert.equal(res.status, 500);
  });

  it("keeps worker.js and server.js win-event lists identical", () => {
    const fromWorker = winEventsFromSource("counter/worker.js");
    const fromServer = winEventsFromSource("counter/server.js");
    assert.equal(fromWorker.length, 65);
    assert.deepEqual(fromWorker, fromServer);
    assert.deepEqual(fromWorker, EVENTS.filter((e) => e.startsWith("win_")));
  });

  it("keeps worker.js and server.js full allowlists identical", () => {
    assert.deepEqual(eventsFromSource("counter/worker.js"), eventsFromSource("counter/server.js"));
    assert.deepEqual(eventsFromSource("counter/worker.js"), EVENTS);
  });

  it("keeps worker.js and server.js start-event lists identical", () => {
    const fromWorker = startEventsFromSource("counter/worker.js");
    const fromServer = startEventsFromSource("counter/server.js");
    assert.equal(fromWorker.length, 12);
    assert.deepEqual(fromWorker, fromServer);
    assert.deepEqual(fromWorker, buildStartEvents());
  });
});

describe("counter worker atomic writes", () => {
  it("issues one atomic upsert per beacon and never reads the row to increment it", async () => {
    const env = makeEnv();
    const res = await countBeacon(worker, env, "visit");
    assert.equal(res.status, 204);
    const writes = env.DB.sqlLog.filter((e) => e.kind === "run");
    assert.equal(writes.length, 1);
    assert.equal(writes[0].sql, UPSERT_SQL);
    assert.equal(writes[0].args[1], "visit");
    assert.equal(env.DB.sqlLog.filter((e) => e.kind === "all").length, 0);
    assert.ok(!writes[0].sql.toUpperCase().includes("SELECT"));
  });

  it("records exactly N counts for N simultaneous beacons of the same event", async () => {
    const env = makeEnv();
    const N = 210;
    const results = await Promise.all(
      Array.from({ length: N }, () => countBeacon(worker, env, "play"))
    );
    assert.ok(results.every((r) => r.status === 204));
    assert.equal(env.DB.count(utcDay(), "play"), N);
    const writes = env.DB.sqlLog.filter((e) => e.kind === "run");
    assert.equal(writes.length, N);
    assert.ok(writes.every((w) => w.sql === UPSERT_SQL));
  });

  it("records a mixed parallel burst exactly, per event", async () => {
    const env = makeEnv();
    const burst = [];
    const expected = { play: 40, complete: 40, c1r_play_c: 20, c1r_play_t: 20, share: 15, visit: 25 };
    for (const [event, n] of Object.entries(expected)) {
      for (let i = 0; i < n; i++) burst.push(countBeacon(worker, env, event));
    }
    const results = await Promise.all(burst);
    assert.ok(results.every((r) => r.status === 204));
    const day = utcDay();
    for (const [event, n] of Object.entries(expected)) {
      assert.equal(env.DB.count(day, event), n, event);
    }
    assert.equal(env.DB.snapshot().reduce((s, r) => s + r.n, 0), burst.length);
  });

  it("records a mixed start-twin burst exactly, including play_<size>_<tier>", async () => {
    const env = makeEnv();
    const burst = [];
    const expected = {
      play: 30,
      play_36_easy: 10,
      play_60_hard: 8,
      play_90_expert: 6,
      play_daily: 6,
      c1r_play_c: 15,
      c1r_play_t: 15
    };
    for (const [event, n] of Object.entries(expected)) {
      for (let i = 0; i < n; i++) burst.push(countBeacon(worker, env, event));
    }
    const results = await Promise.all(burst);
    assert.ok(results.every((r) => r.status === 204));
    const day = utcDay();
    for (const [event, n] of Object.entries(expected)) {
      assert.equal(env.DB.count(day, event), n, event);
    }
    assert.equal(env.DB.snapshot().reduce((s, r) => s + r.n, 0), burst.length);
  });
});

describe("counter worker rate and abuse sanity", () => {
  it("ignores extra query parameters and still records only the event name", async () => {
    const env = makeEnv();
    const res = await worker.fetch(new Request(
      "https://sixways.app/api/count?e=play_36_easy&ip=203.0.113.9&board=SECRET&t=12",
      { method: "POST" }
    ), env, {});
    assert.equal(res.status, 204);
    assert.equal(env.DB.count(utcDay(), "play_36_easy"), 1);
    assert.deepEqual(env.DB.snapshot().map((r) => r.event), ["play_36_easy"]);
  });

  it("never reads connecting IPs, user agents, cookies, or referrers", async () => {
    const src = readFileSync(repoPath("counter/worker.js"), "utf8");
    for (const needle of [
      "CF-Connecting-IP", "cf-connecting-ip", "X-Forwarded-For",
      "x-forwarded-for", "user-agent", "User-Agent",
      "cookie", "Cookie", "Referer", "referer"
    ]) {
      assert.equal(src.includes(needle), false, "worker.js must not mention " + needle);
    }
    assert.match(src, /request\.headers\.get\("Origin"\)/);
    assert.match(src, /request\.headers\.get\("Sec-Fetch-Site"\)/);
    const env = makeEnv();
    const res = await worker.fetch(new Request(
      "https://sixways.app/api/count?e=play_daily",
      {
        method: "POST",
        headers: {
          "CF-Connecting-IP": "203.0.113.9",
          "User-Agent": "abuse-probe",
          Cookie: "sid=secret",
          Referer: "https://sixways.app/play/?b=SECRETBOARD"
        }
      }
    ), env, {});
    assert.equal(res.status, 204);
    assert.equal(env.DB.count(utcDay(), "play_daily"), 1);
    const dumped = JSON.stringify(env.DB.snapshot());
    assert.equal(dumped.includes("203.0.113.9"), false);
    assert.equal(dumped.includes("SECRETBOARD"), false);
    assert.equal(dumped.includes("abuse-probe"), false);
  });
});

describe("counter worker history read path", () => {
  it("reads a pre-fix KV-only day exactly as stored, and keeps the response shape", async () => {
    const keys = last30Keys();
    const preFix = keys[keys.length - 3];
    const kv = createKvFake({
      [preFix]: { visit: 47, play: 51, store: 9, c1_play_t: 9 }
    });
    const env = makeEnv({ COUNTS: kv, DB: createD1Fake() });
    const res = await readCounts(worker, env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://sixways.app");
    const body = await res.json();
    assert.deepEqual(Object.keys(body).sort(), ["days", "totals"]);
    assert.equal(body.days.length, 30);
    assert.deepEqual(body.days.map((d) => d.date), keys);
    for (const row of body.days) {
      assert.equal(row.date.length, 10);
      for (const e of EVENTS) {
        assert.equal(typeof row[e], "number", row.date + " missing " + e);
      }
      assert.deepEqual(Object.keys(row).sort(), ["date"].concat(EVENTS).sort());
    }
    for (const e of EVENTS) assert.equal(typeof body.totals[e], "number");
    const row = body.days.find((d) => d.date === preFix);
    assert.equal(row.visit, 47);
    assert.equal(row.play, 51);
    assert.equal(row.store, 9);
    assert.equal(row.c1_play_t, 9);
    assert.equal(row.complete, 0);
    assert.equal(body.totals.visit, 47);
    assert.equal(body.totals.play, 51);
  });

  it("sums frozen KV history and D1 rows on a mixed day", async () => {
    const keys = last30Keys();
    const mixed = keys[keys.length - 1];
    const kv = createKvFake({
      [mixed]: { visit: 59, play: 20 }
    });
    const db = createD1Fake();
    db.prepare(UPSERT_SQL); // schema already created
    // Seed D1 through the same upsert the worker uses.
    for (let i = 0; i < 10; i++) {
      await db.prepare(UPSERT_SQL).bind(mixed, "visit").run();
    }
    for (let i = 0; i < 4; i++) {
      await db.prepare(UPSERT_SQL).bind(mixed, "play").run();
    }
    await db.prepare(UPSERT_SQL).bind(mixed, "playpage").run();
    const env = makeEnv({ COUNTS: kv, DB: db });
    const res = await readCounts(worker, env);
    const body = await res.json();
    const row = body.days.find((d) => d.date === mixed);
    assert.equal(row.visit, 69);
    assert.equal(row.play, 24);
    assert.equal(row.playpage, 1);
    assert.equal(body.totals.visit, 69);
    const reads = db.sqlLog.filter((e) => e.kind === "all");
    assert.equal(reads.length, 1);
    assert.equal(reads[0].sql, READ_SQL);
  });

  it("hides the read route without the key, matching the worker", async () => {
    const env = makeEnv();
    const noKey = await worker.fetch(new Request("https://sixways.app/api/counts"), env, {});
    assert.equal(noKey.status, 404);
    const wrong = await readCounts(worker, env, "wrong");
    assert.equal(wrong.status, 404);
  });
});
