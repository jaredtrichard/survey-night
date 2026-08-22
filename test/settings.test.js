"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  defaults,
  normalize,
  toggleSound,
  setSoundOn,
  canReset,
  readStore,
  writeStore,
  STORAGE_KEY,
} = require("../survey-night/js/settings.js");
const { tryClaim, TTL_MS } = require("../survey-night/js/host-lock.js");

test("sound setting can be toggled in the settings state", () => {
  const start = defaults();
  assert.equal(start.soundOn, true);
  const off = toggleSound(start);
  assert.equal(off.soundOn, false);
  assert.equal(start.soundOn, true);
  const on = toggleSound(off);
  assert.equal(on.soundOn, true);
  assert.equal(setSoundOn(off, true).soundOn, true);
  const store = {
    data: {},
    getItem(key) {
      return this.data[key] || null;
    },
    setItem(key, value) {
      this.data[key] = value;
    },
  };
  writeStore(store, off);
  assert.equal(JSON.parse(store.data[STORAGE_KEY]).soundOn, false);
  assert.equal(readStore(store).soundOn, false);
});

test("reset does not fire without confirm when confirm is on", () => {
  const settings = normalize({ confirmReset: true, soundOn: true });
  assert.equal(settings.confirmReset, true);
  assert.equal(canReset(settings, false), false);
  assert.equal(canReset(settings, undefined), false);
  assert.equal(canReset(settings, true), true);
  const skip = normalize({ confirmReset: false });
  assert.equal(canReset(skip, false), true);
});

test("host-claim still rejects a second host", () => {
  const first = tryClaim(null, "tab-a", 1000, TTL_MS);
  const second = tryClaim(first.lock, "tab-b", 1500, TTL_MS);
  assert.equal(first.claimed, true);
  assert.equal(second.claimed, false);
  assert.equal(second.lock.id, "tab-a");
});
