"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { toneForEvent } = require("../survey-night/js/sfx.js");

test("only revealed fast-money hits and misses are audible events", () => {
  assert.equal(toneForEvent("FM_HIT"), null);
  assert.equal(toneForEvent("FM_MISS"), null);
  assert.equal(toneForEvent("FM_DUPLICATE"), null);
  assert.equal(toneForEvent("FM_P2_START"), null);
  assert.equal(toneForEvent("FM_REVEAL_HIT"), "ding");
  assert.equal(toneForEvent("FM_REVEAL_MISS"), "buzz");
});
