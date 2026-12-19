import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { core, assertPuzzleInvariants } from "./helpers/puzzle.mjs";

const DIFFS = ["easy", "medium", "hard", "expert"];

describe("board-code round trip", () => {
  it("round-trips free codes for every size and difficulty", () => {
    for (const side of [4, 5, 6]) {
      for (const diff of DIFFS) {
        for (const seed32 of [0, 1, 987654321, 4294967295]) {
          const code = core.encodeBoardCode({ mode: "free", side, diffKey: diff, seed32, version: 2 });
          assert.equal(typeof code, "string");
          const dec = core.decodeBoardCode(code);
          assert.equal(dec.ok, true);
          assert.equal(dec.mode, "free");
          assert.equal(dec.side, side);
          assert.equal(dec.diffKey, diff);
          assert.equal(dec.seed32, seed32 >>> 0);
        }
      }
    }
  });

  it("round-trips daily codes", () => {
    for (const day of [-1, 0, 18, 62, 792, 793]) {
      const version = core.dailyVersionForDay(day);
      const code = core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day, version });
      const dec = core.decodeBoardCode(core.formatBoardCode(code));
      assert.equal(dec.ok, true);
      assert.equal(dec.mode, "daily");
      assert.equal(dec.day, day);
      assert.equal(dec.side, 4);
      assert.equal(dec.diffKey, "medium");
    }
  });

  it("opens a decoded 36-cell code into a board that satisfies the invariants", () => {
    const code = core.encodeBoardCode({ mode: "free", side: 4, diffKey: "medium", seed32: 987654321, version: 2 });
    const dec = core.decodeBoardCode(code);
    assert.equal(dec.ok, true);
    const board = core.generateSeededV2(dec.side, dec.diffKey, dec.seed32);
    assertPuzzleInvariants(board);
  });
});

describe("malformed board codes", () => {
  const bad = [
    null,
    12,
    "",
    "44xdwt5h",
    "44xdwt5hmx",
    "44xdwt5hu",
    "44xdwt5h9",
    "!!!!!!!!!",
    "zzzzzzzzz"
  ];
  for (const input of bad) {
    it("rejects " + JSON.stringify(input) + " without throwing or returning a board", () => {
      const dec = core.decodeBoardCode(input);
      assert.equal(dec.ok, false);
      assert.equal(dec.cells, undefined);
      assert.equal(dec.givens, undefined);
      assert.ok(dec.reason === "invalid" || dec.reason === "future-version");
    });
  }

  it("rejects an unknown future version cleanly", () => {
    const P = (((4 * 2 + 0) * 4 + 0) * 4 + 1) * 4294967296 + 42;
    let x = P;
    const digits = [];
    for (let i = 7; i >= 0; i--) { digits[i] = x % 32; x = Math.floor(x / 32); }
    const code = digits.map((d) => core.BOARD_CODE_ALPHABET[d]).join("") +
      core.BOARD_CODE_ALPHABET[core.boardCodeChecksum(digits)];
    const dec = core.decodeBoardCode(code);
    assert.equal(dec.ok, false);
    assert.equal(dec.reason, "future-version");
  });

  it("returns null from encode for impossible fields rather than a corrupt code", () => {
    assert.equal(core.encodeBoardCode({ mode: "free", side: 3, diffKey: "easy", seed32: 1 }), null);
    assert.equal(core.encodeBoardCode({ mode: "free", side: 4, diffKey: "nightmare", seed32: 1 }), null);
    assert.equal(core.encodeBoardCode({ mode: "daily", side: 4, diffKey: "medium", day: 1.5 }), null);
  });
});
