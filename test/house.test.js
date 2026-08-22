"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Room = require("../survey-night/js/room.js");
const House = require("../survey-night/js/house.js");

test("a stale expired team claim does not block the next two phones from seating as team 1 then 2", () => {
  const house = House.createHouse({
    seats: {
      left: { id: "ghost-left", at: 1000, since: 1000 },
      right: { id: "ghost-right", at: 1000, since: 1000 },
    },
  });
  const now = 1000 + Room.HOST_TTL_MS + 25;
  const first = house.applyAction(
    Room.makeEnvelope({
      kind: "action",
      role: "team",
      clientId: "phone-a",
      action: { type: "CLAIM_SEAT" },
    }),
    now
  );
  assert.equal(first.ok, true);
  assert.equal(first.assigned.team, "left");
  const second = house.applyAction(
    Room.makeEnvelope({
      kind: "action",
      role: "team",
      clientId: "phone-b",
      action: { type: "CLAIM_SEAT" },
    }),
    now + 1
  );
  assert.equal(second.ok, true);
  assert.equal(second.assigned.team, "right");
  const snap = house.snapshot(now + 2);
  assert.equal(snap.seats.left.id, "phone-a");
  assert.equal(snap.seats.right.id, "phone-b");
});

test("host reload adopt prefers live in-progress state over idle start", () => {
  const live = { phase: "faceoff", version: 14, roundIndex: 0 };
  const idle = { phase: "idle", version: 0 };
  const house = House.createHouse();
  const published = house.acceptHostPublish(
    Room.makeEnvelope({
      kind: "state",
      role: "host",
      clientId: "host-a",
      hostClaim: { id: "host-a", at: 1000, since: 1000 },
      game: live,
      nightId: 1,
    }),
    1000
  );
  assert.equal(published.accepted, true);
  assert.equal(house.snapshot(1000).game.phase, "faceoff");

  const wiped = house.acceptHostPublish(
    Room.makeEnvelope({
      kind: "state",
      role: "host",
      clientId: "host-reload",
      hostClaim: { id: "host-reload", at: 1000 + Room.HOST_TTL_MS + 10, since: 9000 },
      game: idle,
      nightId: 1,
    }),
    1000 + Room.HOST_TTL_MS + 10
  );
  assert.equal(wiped.accepted, false);
  assert.match(wiped.reason, /idle wipe/i);
  assert.equal(house.snapshot(1000 + Room.HOST_TTL_MS + 10).game.phase, "faceoff");
  assert.equal(Room.preferLiveGame(idle, live).phase, "faceoff");
});

test("TV new night wipes leftover board and seats so the next two phones sit cleanly", () => {
  const house = House.createHouse({
    nightId: 4,
    game: { phase: "playing", version: 20 },
    hostClaim: { id: "old-host", at: 5000, since: 5000 },
    seats: {
      left: { id: "old-a", at: 5000, since: 5000 },
      right: { id: "old-b", at: 5000, since: 5000 },
    },
  });
  const denied = Room.authorizeAction("host", { type: "NEW_NIGHT" });
  const allowed = Room.authorizeAction("tv", { type: "NEW_NIGHT" });
  assert.equal(denied.ok, false);
  assert.equal(allowed.ok, true);

  const wiped = house.applyAction(
    Room.makeEnvelope({
      kind: "action",
      role: "tv",
      clientId: "tv-1",
      action: { type: "NEW_NIGHT" },
    }),
    5000
  );
  assert.equal(wiped.ok, true);
  assert.equal(wiped.newNight, true);
  const snap = house.snapshot(5000);
  assert.equal(snap.game, null);
  assert.equal(snap.seats.left, null);
  assert.equal(snap.seats.right, null);
  assert.equal(snap.hostClaim, null);
  assert.equal(snap.nightId, 5);

  const leftover = house.acceptHostPublish(
    Room.makeEnvelope({
      kind: "state",
      role: "host",
      clientId: "old-host",
      hostClaim: { id: "old-host", at: 5000, since: 5000 },
      game: { phase: "playing", version: 20 },
      nightId: 4,
    }),
    5100
  );
  assert.equal(leftover.accepted, false);
  assert.match(leftover.reason, /stale night/i);

  const first = house.applyAction(
    Room.makeEnvelope({
      kind: "action",
      role: "team",
      clientId: "phone-a",
      action: { type: "CLAIM_SEAT" },
    }),
    5200
  );
  const second = house.applyAction(
    Room.makeEnvelope({
      kind: "action",
      role: "team",
      clientId: "phone-b",
      action: { type: "CLAIM_SEAT" },
    }),
    5201
  );
  assert.equal(first.assigned.team, "left");
  assert.equal(second.assigned.team, "right");
  assert.equal(Room.adoptForNight({ phase: "idle", version: 0 }, { phase: "playing", version: 20 }, 5, 4).phase, "idle");
});
