"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  tryClaim,
  holdsLock,
  release,
  isExpired,
  BLOCKED_MESSAGE,
  TTL_MS,
} = require("../survey-night/js/host-lock.js");

test("the first host claimant holds the lock", () => {
  const first = tryClaim(null, "tab-a", 1000, TTL_MS);
  assert.equal(first.claimed, true);
  assert.equal(first.lock.id, "tab-a");
  assert.equal(first.lock.at, 1000);
  assert.equal(holdsLock(first.lock, "tab-a", 1000, TTL_MS), true);
});

test("a second host claimant is rejected while the first lock is live", () => {
  const first = tryClaim(null, "tab-a", 1000, TTL_MS);
  const second = tryClaim(first.lock, "tab-b", 1500, TTL_MS);
  assert.equal(second.claimed, false);
  assert.equal(second.lock.id, "tab-a");
  assert.equal(holdsLock(second.lock, "tab-b", 1500, TTL_MS), false);
  assert.equal(BLOCKED_MESSAGE, "Another host is already running.");
});

test("the holding host can refresh the lock without losing it", () => {
  const first = tryClaim(null, "tab-a", 1000, TTL_MS);
  const refresh = tryClaim(first.lock, "tab-a", 4000, TTL_MS);
  assert.equal(refresh.claimed, true);
  assert.equal(refresh.lock.id, "tab-a");
  assert.equal(refresh.lock.at, 4000);
});

test("an expired lock can be claimed by a later tab", () => {
  const first = tryClaim(null, "tab-a", 1000, 500);
  assert.equal(isExpired(first.lock, 1600, 500), true);
  const later = tryClaim(first.lock, "tab-b", 1600, 500);
  assert.equal(later.claimed, true);
  assert.equal(later.lock.id, "tab-b");
});

test("only the holding host can release the lock", () => {
  const first = tryClaim(null, "tab-a", 1000, TTL_MS);
  const outsider = release(first.lock, "tab-b", 1200, TTL_MS);
  assert.equal(outsider.id, "tab-a");
  const cleared = release(first.lock, "tab-a", 1200, TTL_MS);
  assert.equal(cleared, null);
});
