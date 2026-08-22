"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
require("../survey-night/js/room.js");
const Room = require("../survey-night/js/room.js");
const Sync = require("../survey-night/js/sync.js");

test("living-room sync is the local house, not a public MQTT broker", () => {
  assert.equal(Sync.BROKERS, undefined);
  assert.equal(typeof Sync.createRoomSync, "function");
  const paths = Sync.housePaths();
  assert.equal(paths.events, "/house/events");
  assert.equal(paths.snapshot, "/house/snapshot");
  assert.equal(paths.lan, "/lan.json");
  assert.equal(paths.newNight, "/house/new-night");
});

test("TV, host, and team phones join the default house with no code", () => {
  const tv = Sync.createRoomSync({ role: "tv" });
  const host = Sync.createRoomSync({ role: "host" });
  const team = Sync.createRoomSync({ role: "team" });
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
  const tv = Sync.createRoomSync({ role: "tv" });
  const host = Sync.createRoomSync({ role: "host" });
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
