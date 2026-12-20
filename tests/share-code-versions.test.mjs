import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { core, fingerprint } from "./helpers/puzzle.mjs";
import { repoPath } from "./helpers/repo.mjs";

const DIFFS = ["easy", "medium", "hard", "expert"];

describe("share-code versions v1–v4", () => {
  it("exports BOARD_CODE_VERSION 4 as the known ceiling", () => {
    assert.equal(core.BOARD_CODE_VERSION, 4);
  });

  it("round-trips free v1 (default version) seed codes", () => {
    const code = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 987654321 });
    assert.equal(code, "44xdwt5hm");
    const dec = core.decodeBoardCode(code);
    assert.equal(dec.ok, true);
    assert.equal(dec.version, 1);
    assert.equal(dec.seed32, 987654321);
  });

  it("round-trips free v2 with version preserved on the wire", () => {
    const code = core.encodeBoardCode({
      mode: "free", side: 4, diffKey: "medium", seed32: 987654321, version: 2
    });
    assert.equal(code, "84xdwt5hc");
    const dec = core.decodeBoardCode(code);
    assert.equal(dec.ok, true);
    assert.equal(dec.version, 2);
    assert.equal(dec.code, code);
  });

  it("rejects free v3 as future-version on decode", () => {
    const minted = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 1, version: 3 });
    assert.equal(typeof minted, "string");
    const dec = core.decodeBoardCode(minted);
    assert.equal(dec.ok, false);
    assert.equal(dec.reason, "future-version");
  });

  it("round-trips free v4 pool-index codes after the pool loads", () => {
    const pool = JSON.parse(fs.readFileSync(repoPath("play/freeplay-pool-v1.json"), "utf8"));
    assert.equal(core.setFreePool(pool), true);
    const sample = pool.boards.filter((b) => b.version === 4).slice(0, 12);
    assert.ok(sample.length >= 4);
    for (const rec of sample) {
      const code = core.encodeBoardCode({
        mode: "free", side: rec.side, diffKey: rec.diff, poolIndex: rec.index, version: 4
      });
      const dec = core.decodeBoardCode(core.formatBoardCode(code));
      assert.equal(dec.ok, true, rec.cell + "/" + rec.index);
      assert.equal(dec.version, 4);
      assert.equal(dec.poolIndex, rec.index);
      assert.equal(dec.seed32, null);
      assert.equal(dec.code, code);
    }
  });

  it("assigns daily canonical versions across v1, v2, and v3 pool days", () => {
    const cases = [
      { day: 1, version: 1 },
      { day: 4, version: 1 },
      { day: 5, version: 2 },
      { day: 61, version: 2 },
      { day: 62, version: 3 },
      { day: 200, version: 3 },
      { day: core.DAILY_POOL_LAST_DAY, version: 3 },
      { day: core.DAILY_POOL_LAST_DAY + 1, version: 2 }
    ];
    for (const { day, version } of cases) {
      assert.equal(core.dailyVersionForDay(day), version, "day " + day);
      const code = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day, version });
      const dec = core.decodeBoardCode(code);
      assert.equal(dec.ok, true);
      assert.equal(dec.day, day);
      assert.equal(dec.version, version);
    }
  });

  it("rejects daily v4 stamps as future-version", () => {
    const code = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 30, version: 4 });
    assert.equal(code, null);
    const P = (((4 * 2 + 1) * 4 + 0) * 4 + 1) * 4294967296 + (30 + 4096);
    let x = P;
    const digits = [];
    for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
    const forged = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") +
      core.BOARD_CODE_ALPHABET[core.boardCodeChecksum(digits)];
    const dec = core.decodeBoardCode(forged);
    assert.equal(dec.ok, false);
    assert.equal(dec.reason, "future-version");
  });

  it("re-encodes decoded boards for every side, difficulty, and version lane", () => {
    const pool = JSON.parse(fs.readFileSync(repoPath("play/freeplay-pool-v1.json"), "utf8"));
    core.setFreePool(pool);
    for (const side of [4, 5, 6]) {
      for (const diffKey of DIFFS) {
        const v2 = core.encodeBoardCode({ mode: "free", side, diffKey, seed32: 424242, version: 2 });
        assert.equal(core.decodeBoardCode(v2).code, v2);
      }
    }
    const v4rec = pool.boards.find((b) => b.version === 4 && b.side === 5);
    const v4 = core.encodeBoardCode({
      mode: "free", side: v4rec.side, diffKey: v4rec.diff, poolIndex: v4rec.index, version: 4
    });
    const opened = core.decodeBoardCode(v4);
    assert.equal(opened.poolIndex, v4rec.index);
    const fromPool = core.boardFromFreePoolRecord(core.freePoolRecord(v4rec.cell, v4rec.index));
    assert.equal(opened.version, 4);
    assert.equal(fingerprint(fromPool), fingerprint(core.boardFromFreePoolRecord(
      core.freePoolRecord(v4rec.cell, opened.poolIndex)
    )));
  });
});