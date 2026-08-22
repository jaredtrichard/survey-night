"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
require("../survey-night/js/room.js");
require("../survey-night/js/mqtt-lite.js");
const Room = require("../survey-night/js/room.js");
const Sync = require("../survey-night/js/sync.js");

test("living-room sync is a house, not localStorage-only", () => {
  assert.ok(Array.isArray(Sync.BROKERS));
  assert.ok(Sync.BROKERS.every((url) => /^wss:\/\//.test(url)));
  assert.equal(typeof Sync.createRoomSync, "function");
});

test("TV, host, and team phones join the default house with no code", () => {
  const tv = Sync.createRoomSync({ role: "tv", urls: [] });
  const host = Sync.createRoomSync({ role: "host", urls: [] });
  const team = Sync.createRoomSync({ role: "team", urls: [] });
  assert.equal(tv.room, Room.HOUSE);
  assert.equal(host.room, Room.HOUSE);
  assert.equal(team.room, Room.HOUSE);
  assert.equal(tv.role, "tv");
  assert.equal(host.role, "host");
  assert.equal(team.role, "team");
  tv.close();
  host.close();
  team.close();
});

test("host is the only role that can publish game state", () => {
  const tv = Sync.createRoomSync({ role: "tv", urls: [] });
  const host = Sync.createRoomSync({ role: "host", urls: [] });
  assert.equal(tv.publishState({ phase: "idle" }), false);
  assert.equal(typeof host.publishAction, "function");
  tv.close();
  host.close();
});

test("sync envelopes keep team-name actions on the sending side", () => {
  const left = Room.authorizeAction("left", { type: "RENAME", payload: { leftName: "Pines" } });
  const crossed = Room.authorizeAction("left", { type: "RENAME", payload: { rightName: "Oaks" } });
  assert.equal(left.ok, true);
  assert.equal(crossed.ok, false);
});

test("a public action cannot spoof the host seat", () => {
  const denied = Room.authorizeEnvelope(
    { role: "host", clientId: "random-phone", action: { type: "RESET" } },
    { host: { id: "host-1", at: 10, since: 10 } },
    20,
    Room.HOST_TTL_MS
  );
  assert.equal(denied.ok, false);
});
