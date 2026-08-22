"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const sfx = require("../survey-night/js/sfx.js");

function FakeContext() {
  this.state = "suspended";
  this.currentTime = 0;
  this.sampleRate = 22050;
  this.destination = {};
  this.started = 0;
}
FakeContext.prototype.resume = function () {
  this.state = "running";
  return Promise.resolve();
};
FakeContext.prototype.createOscillator = function () {
  const self = this;
  return {
    type: "sine",
    frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {},
    start() {
      self.started += 1;
    },
    stop() {},
  };
};
FakeContext.prototype.createGain = function () {
  return {
    gain: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
    connect() {},
  };
};
FakeContext.prototype.createBuffer = function () {
  return {};
};
FakeContext.prototype.createBufferSource = function () {
  return { buffer: null, connect() {}, start() {} };
};
FakeContext.prototype.addEventListener = function () {};

test("only revealed fast-money hits and misses are audible events", () => {
  assert.equal(sfx.toneForEvent("FM_HIT"), null);
  assert.equal(sfx.toneForEvent("FM_MISS"), null);
  assert.equal(sfx.toneForEvent("FM_DUPLICATE"), null);
  assert.equal(sfx.toneForEvent("FM_P2_START"), null);
  assert.equal(sfx.toneForEvent("FM_REVEAL_HIT"), "ding");
  assert.equal(sfx.toneForEvent("FM_REVEAL_MISS"), "buzz");
});

test("tones queue while AudioContext is suspended and flush after unlock", async () => {
  sfx.resetForTests(FakeContext);
  assert.equal(sfx.isUnlocked(), false);
  const queued = sfx.playForEvent("REVEAL");
  assert.equal(queued, false);
  assert.equal(sfx.pendingCount(), 1);
  const ok = await sfx.unlock();
  assert.equal(ok, true);
  assert.equal(sfx.isUnlocked(), true);
  assert.equal(sfx.pendingCount(), 0);
  assert.equal(sfx.playForEvent("STRIKE"), true);
});
