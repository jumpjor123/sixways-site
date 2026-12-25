import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadCountJs } from "./helpers/browser.mjs";
import { repoPath } from "./helpers/repo.mjs";
import { documentedEvents, SRC_BUCKETS } from "./helpers/events.mjs";

const ALLOWED = new Set(documentedEvents());
const COUNT_SRC = readFileSync(repoPath("assets/count.js"), "utf8");

function bucketOf(options) {
  return loadCountJs(options).bucket;
}

function assertPrivacy(page) {
  assert.ok(page.fetches.length > 0, "expected at least one beacon");
  for (const call of page.fetches) {
    const url = new URL(call.url, "https://sixways.app/");
    assert.equal(url.pathname, "/api/count");
    const params = [...url.searchParams.keys()];
    assert.deepEqual(params, ["e"], "beacon must carry only the event name, got " + call.url);
    const event = url.searchParams.get("e");
    assert.ok(ALLOWED.has(event), "beacon event not on the allowlist: " + event);
    assert.equal(call.init.method, "POST");
    assert.equal(call.init.referrerPolicy, "no-referrer");
    assert.equal(call.init.body, undefined);
    const blob = JSON.stringify(call);
    assert.equal(blob.includes("reddit.com"), false);
    assert.equal(/[?&]b=/.test(call.url), false);
    assert.equal(/\d{4}-\d{2}-\d{2}/.test(call.url), false);
  }
}

describe("count.js source buckets from ?src=", () => {
  for (const bucket of SRC_BUCKETS) {
    it("accepts the documented tag " + bucket, () => {
      assert.equal(bucketOf({ href: "https://sixways.app/?src=" + bucket }), bucket);
    });
  }

  it("ignores an invalid tag and does not invent a bucket", () => {
    assert.equal(bucketOf({ href: "https://sixways.app/?src=tiktok" }), "direct");
    assert.equal(bucketOf({ href: "https://sixways.app/?src=Reddit" }), "reddit");
    assert.equal(bucketOf({ href: "https://sixways.app/?src=campaign-42" }), "direct");
    assert.equal(bucketOf({ href: "https://sixways.app/play/?src=board-17&b=44xdwt5hm" }), "share");
  });
});

describe("count.js source buckets from referrer hostnames", () => {
  const cases = [
    ["https://www.reddit.com/r/puzzles", "reddit"],
    ["https://old.reddit.com/r/foo", "reddit"],
    ["https://redd.it/abc", "reddit"],
    ["https://www.youtube.com/watch?v=1", "youtube"],
    ["https://youtu.be/xyz", "youtube"],
    ["https://m.youtube.com/watch?v=1", "youtube"],
    ["https://www.instagram.com/p/abc", "instagram"],
    ["https://l.instagram.com/", "instagram"],
    ["https://x.com/sixways", "x"],
    ["https://twitter.com/sixways", "x"],
    ["https://t.co/abc", "x"],
    ["https://www.google.com/search?q=sixways", "search"],
    ["https://www.google.fr/", "search"],
    ["https://www.google.co.uk/", "search"],
    ["https://www.bing.com/", "search"],
    ["https://duckduckgo.com/", "search"],
    ["https://search.brave.com/", "search"],
    ["https://example.net/article", "other"],
    ["https://news.ycombinator.com/", "other"]
  ];
  for (const [referrer, bucket] of cases) {
    it(referrer + " -> " + bucket, () => {
      assert.equal(bucketOf({ href: "https://sixways.app/", referrer }), bucket);
    });
  }

  it("treats a missing referrer as direct", () => {
    assert.equal(bucketOf({ href: "https://sixways.app/" }), "direct");
  });

  it("does not treat mail.google.com as search", () => {
    assert.equal(bucketOf({ href: "https://sixways.app/", referrer: "https://mail.google.com/" }), "other");
  });
});

describe("count.js session inheritance and share inference", () => {
  it("inherits the session bucket only on internal navigation", () => {
    assert.equal(bucketOf({
      href: "https://sixways.app/play/",
      referrer: "https://sixways.app/",
      session: { "sixways.src": "reddit" }
    }), "reddit");
    assert.equal(bucketOf({
      href: "https://sixways.app/play/",
      referrer: "",
      session: { "sixways.src": "reddit" }
    }), "direct");
    assert.equal(bucketOf({
      href: "https://sixways.app/test/",
      referrer: "https://sixways.app/play/",
      session: { "sixways.src": "youtube" }
    }), "youtube");
  });

  it("reads an untagged board link as share unless a known site sent it", () => {
    assert.equal(bucketOf({ href: "https://sixways.app/play/?b=44xdwt5hm" }), "share");
    assert.equal(bucketOf({
      href: "https://sixways.app/play/?b=44xdwt5hm",
      referrer: "https://www.reddit.com/r/puzzles"
    }), "reddit");
    assert.equal(bucketOf({
      href: "https://sixways.app/play/?b=44xdwt5hm",
      referrer: "https://example.net/thread"
    }), "share");
    assert.equal(bucketOf({
      href: "https://sixways.app/play/?b=44xdwt5hm",
      referrer: "https://sixways.app/",
      session: { "sixways.src": "instagram" }
    }), "instagram");
  });

  it("lets an explicit tag win over referrer and board inference", () => {
    assert.equal(bucketOf({
      href: "https://sixways.app/play/?b=44xdwt5hm&src=reddit",
      referrer: "https://www.youtube.com/"
    }), "reddit");
  });
});

describe("count.js privacy: only a one-word event name leaves the device", () => {
  it("sends visit and src_visit_<bucket> with no-referrer and no extra fields", () => {
    const page = loadCountJs({
      href: "https://sixways.app/?src=reddit",
      referrer: "https://www.reddit.com/r/puzzles/comments/secret",
      dataEvent: "visit"
    });
    assert.deepEqual(page.events(), ["visit", "src_visit_reddit"]);
    assertPrivacy(page);
  });

  it("sends playpage, src_playpage_<bucket>, and player_new without a date or board", () => {
    const page = loadCountJs({
      href: "https://sixways.app/play/?b=44xdwt5hm&src=share",
      dataEvent: "playpage"
    });
    assert.ok(page.events().includes("playpage"));
    assert.ok(page.events().includes("src_playpage_share"));
    assert.ok(page.events().includes("player_new"));
    assertPrivacy(page);
    const storedDate = page.localStorage.getItem("sixways.lastPlayDay");
    assert.match(storedDate, /^\d{4}-\d{2}-\d{2}$/);
    for (const call of page.fetches) {
      assert.equal(call.url.includes(storedDate), false);
      assert.equal(call.url.includes("44xdwt5hm"), false);
    }
  });

  it("SixwaysCount and SixwaysCountSrc still send only the event name", () => {
    const page = loadCountJs({
      href: "https://sixways.app/play/?b=SECRETBOARD",
      referrer: "https://www.instagram.com/p/xyz",
      dataEvent: "playpage"
    });
    page.fetches.length = 0;
    page.window.SixwaysCount("complete");
    page.window.SixwaysCount("play_36_easy");
    page.window.SixwaysCount("play_daily");
    page.window.SixwaysCountSrc("shared");
    assert.deepEqual(page.events(), ["complete", "play_36_easy", "play_daily", "src_shared_instagram"]);
    assertPrivacy(page);
  });

  it("does not use sendBeacon, which cannot suppress the Referer header", () => {
    assert.equal(/\bsendBeacon\s*\(/.test(COUNT_SRC), false);
    assert.match(COUNT_SRC, /referrerPolicy:\s*"no-referrer"/);
  });
});
