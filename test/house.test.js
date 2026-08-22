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
    }),
    1000 + Room.HOST_TTL_MS + 10
  );
  assert.equal(wiped.accepted, false);
  assert.match(wiped.reason, /idle wipe/i);
  assert.equal(house.snapshot(1000 + Room.HOST_TTL_MS + 10).game.phase, "faceoff");
  assert.equal(Room.preferLiveGame(idle, live).phase, "faceoff");
});
