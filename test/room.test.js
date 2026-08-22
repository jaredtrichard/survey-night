"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Room = require("../survey-night/js/room.js");
const Keys = require("../survey-night/js/keys.js");

test("everyone joins the same house with no room code", () => {
  assert.equal(Room.HOUSE, "house");
  assert.equal(Room.isHouse("house"), true);
  assert.equal(Room.isHouse("HOUSE"), true);
  assert.equal(Room.isHouse("K7MQ"), false);
  assert.deepEqual(Room.parseJoin("?room=k7mq&team=left"), {
    room: "house",
    role: "",
    team: null,
  });
  assert.deepEqual(Room.parseJoin(""), { room: "house", role: "", team: null });
  assert.equal(Room.joinPath("tv.html"), "tv.html");
  assert.equal(Room.joinPath("host.html"), "host.html");
  assert.equal(Room.joinPath("buzzer.html"), "buzzer.html");
  const topics = Room.topics();
  assert.match(topics.state, /\/house\/state$/);
  assert.match(topics.action, /\/house\/action$/);
  assert.equal(topics.state.includes("K7MQ"), false);
});

test("TV share links are one host URL and one team-login URL", () => {
  assert.deepEqual(Room.sharePages(), { host: "host.html", team: "buzzer.html" });
  assert.equal(Object.keys(Room.sharePages()).length, 2);
  const lan = Room.shareUrlsForDisplay("http://localhost:8787/tv.html", {
    origin: "http://192.168.1.20:8787",
  });
  assert.equal(lan.host, "http://192.168.1.20:8787/host.html");
  assert.equal(lan.team, "http://192.168.1.20:8787/buzzer.html");
  const pages = Room.absoluteShareUrls(
    "https://jaredtrichard.github.io/survey-night/survey-night/tv.html"
  );
  assert.match(pages.host, /host\.html$/);
  const hidden = Room.shareUrlsForDisplay(
    "https://jaredtrichard.github.io/survey-night/survey-night/tv.html",
    null
  );
  assert.equal(hidden.host, "");
  assert.equal(hidden.team, "");
  assert.equal(/team=left|team=right|\?room=/i.test(lan.host + lan.team), false);
});

test("LAN picker prefers a private Wi-Fi address over localhost", () => {
  const ip = Room.pickLanAddress({
    lo: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    eth0: [{ family: "IPv4", address: "192.168.4.12", internal: false }],
  });
  assert.equal(ip, "192.168.4.12");
  assert.equal(Room.lanOrigin(ip, 8787), "http://192.168.4.12:8787");
  assert.equal(Room.isLanIPv4("10.0.0.8"), true);
  assert.equal(Room.isLanIPv4("8.8.8.8"), false);
});

test("first team phone sits as team 1, second as team 2", () => {
  const empty = Room.emptySeats();
  const first = Room.assignSeat(empty, "phone-a", 1000, Room.HOST_TTL_MS);
  assert.equal(first.team, "left");
  assert.equal(first.seats.left.id, "phone-a");
  const second = Room.assignSeat(first.seats, "phone-b", 1100, Room.HOST_TTL_MS);
  assert.equal(second.team, "right");
  assert.equal(second.seats.right.id, "phone-b");
  const third = Room.assignSeat(second.seats, "phone-c", 1200, Room.HOST_TTL_MS);
  assert.equal(third.team, null);
  assert.match(third.reason, /already seated/i);
  assert.equal(Room.seatForClient(second.seats, "phone-a", 1200, Room.HOST_TTL_MS), "left");
  assert.equal(Room.teamLabel("left"), "Team 1");
  assert.equal(Room.teamLabel("right"), "Team 2");
});

test("the same team phone keeps its seat after a refresh", () => {
  const first = Room.assignSeat(Room.emptySeats(), "phone-a", 1000, Room.HOST_TTL_MS);
  const second = Room.assignSeat(first.seats, "phone-b", 1100, Room.HOST_TTL_MS);
  const again = Room.assignSeat(second.seats, "phone-a", 2000, Room.HOST_TTL_MS, "left");
  assert.equal(again.team, "left");
  assert.equal(again.seats.left.id, "phone-a");
  assert.equal(again.seats.left.at, 2000);
  assert.equal(again.seats.right.id, "phone-b");
});

test("room roles: only the matching team phone can buzz or name that side", () => {
  const leftBuzz = Room.authorizeAction("left", { type: "BUZZ", payload: { team: "left" } });
  const leftWrong = Room.authorizeAction("left", { type: "BUZZ", payload: { team: "right" } });
  const rightName = Room.authorizeAction("right", { type: "RENAME", payload: { rightName: "Oaks" } });
  const rightStealName = Room.authorizeAction("right", {
    type: "RENAME",
    payload: { leftName: "Stolen" },
  });
  const tvBuzz = Room.authorizeAction("tv", { type: "BUZZ", payload: { team: "left" } });
  const tvReveal = Room.authorizeAction("tv", { type: "REVEAL", payload: { index: 0 } });
  const hostReveal = Room.authorizeAction("host", { type: "REVEAL", payload: { index: 1 } });
  const teamClaim = Room.authorizeAction("team", { type: "CLAIM_SEAT" });
  assert.equal(leftBuzz.ok, true);
  assert.equal(leftWrong.ok, false);
  assert.equal(rightName.ok, true);
  assert.equal(rightStealName.ok, false);
  assert.equal(tvBuzz.ok, true);
  assert.equal(tvReveal.ok, false);
  assert.equal(hostReveal.ok, true);
  assert.equal(teamClaim.ok, true);
});

test("spoofed host role is rejected unless the clientId holds the host claim", () => {
  const seats = {
    host: { id: "host-real", at: 1000, since: 1000 },
    left: { id: "left-1", at: 1000, since: 1000 },
    right: null,
  };
  const spoof = Room.authorizeEnvelope(
    {
      role: "host",
      clientId: "intruder",
      action: { type: "RESET" },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  const real = Room.authorizeEnvelope(
    {
      role: "host",
      clientId: "host-real",
      action: { type: "REVEAL", payload: { index: 0 } },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  const stolenLeft = Room.authorizeEnvelope(
    {
      role: "left",
      clientId: "left-2",
      action: { type: "BUZZ", payload: { team: "left" } },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  const realLeft = Room.authorizeEnvelope(
    {
      role: "left",
      clientId: "left-1",
      action: { type: "RENAME", payload: { leftName: "Pines" } },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  const seatedTeam = Room.authorizeEnvelope(
    {
      role: "team",
      clientId: "left-1",
      action: { type: "RENAME", payload: { leftName: "Pines" } },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  const unseatedTeam = Room.authorizeEnvelope(
    {
      role: "team",
      clientId: "walk-in",
      action: { type: "BUZZ", payload: { team: "left" } },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  const firstRight = Room.authorizeEnvelope(
    {
      role: "right",
      clientId: "right-1",
      action: { type: "RENAME", payload: { rightName: "Oaks" } },
    },
    seats,
    1200,
    Room.HOST_TTL_MS
  );
  assert.equal(spoof.ok, false);
  assert.match(spoof.reason, /spoofed host/i);
  assert.equal(real.ok, true);
  assert.equal(stolenLeft.ok, false);
  assert.equal(realLeft.ok, true);
  assert.equal(seatedTeam.ok, true);
  assert.equal(unseatedTeam.ok, false);
  assert.equal(firstRight.ok, true);
});

test("a stale expired team claim does not block the next two phones from seating as team 1 then 2", () => {
  const stale = {
    left: { id: "ghost-left", at: 1000, since: 1000 },
    right: { id: "ghost-right", at: 1100, since: 1100 },
  };
  const now = 1100 + Room.HOST_TTL_MS + 50;
  const pruned = Room.reclaimSeats(stale, now, Room.HOST_TTL_MS);
  assert.equal(pruned.left, null);
  assert.equal(pruned.right, null);
  const first = Room.assignSeat(stale, "phone-a", now, Room.HOST_TTL_MS);
  assert.equal(first.team, "left");
  assert.equal(first.seats.left.id, "phone-a");
  const second = Room.assignSeat(first.seats, "phone-b", now + 1, Room.HOST_TTL_MS);
  assert.equal(second.team, "right");
  assert.equal(second.seats.right.id, "phone-b");
  assert.equal(second.seats.left.id, "phone-a");
});

test("an expired family seat can be claimed by a later phone", () => {
  const stale = {
    host: { id: "host-real", at: 1000, since: 1000 },
    left: { id: "left-old", at: 1000, since: 1000 },
    right: null,
  };
  const later = Room.authorizeEnvelope(
    {
      role: "left",
      clientId: "left-new",
      action: { type: "BUZZ", payload: { team: "left" } },
    },
    stale,
    1000 + Room.HOST_TTL_MS + 1,
    Room.HOST_TTL_MS
  );
  assert.equal(later.ok, true);
  const bound = Room.bindSeat(stale, "left", "left-new", 1000 + Room.HOST_TTL_MS + 1, Room.HOST_TTL_MS);
  assert.equal(bound.left.id, "left-new");
  const reused = Room.assignSeat(stale, "left-new", 1000 + Room.HOST_TTL_MS + 1, Room.HOST_TTL_MS);
  assert.equal(reused.team, "left");
  assert.equal(reused.seats.left.id, "left-new");
});

test("a later TV night drops leftover live state instead of resuming it", () => {
  const leftover = { phase: "playing", version: 9, roundIndex: 1 };
  const idle = { phase: "idle", version: 0 };
  assert.equal(Room.adoptForNight(idle, leftover, 5, 4).phase, "idle");
  assert.equal(Room.adoptForNight(leftover, idle, 5, 5).phase, "playing");
  assert.equal(Room.authorizeAction("tv", { type: "NEW_NIGHT" }).ok, true);
  assert.equal(Room.authorizeAction("host", { type: "NEW_NIGHT" }).ok, false);
});

test("host reload adopt prefers live in-progress state over idle start", () => {
  const live = { phase: "playing", version: 9, roundIndex: 1 };
  const idle = { phase: "idle", version: 0 };
  assert.equal(Room.preferLiveGame(idle, live).phase, "playing");
  assert.equal(Room.preferLiveGame(idle, live).version, 9);
  assert.equal(Room.shouldRetainPublish(idle, live), false);
  const reload = Room.decideHostClaim({
    receivedSnapshot: true,
    seenGame: live,
    clientId: "host-reload",
    now: 8000,
  });
  assert.equal(reload.action, "claim");
  assert.equal(reload.adoptGame, true);
});

test("host claim waits for a snapshot and never retain-publishes idle over a live board", () => {
  const live = { phase: "playing", version: 12 };
  assert.equal(Room.isLiveGame(live), true);
  assert.equal(Room.isLiveGame({ phase: "idle", version: 0 }), false);
  assert.equal(Room.shouldRetainPublish({ phase: "idle", version: 0 }, live), false);
  assert.equal(Room.shouldRetainPublish({ phase: "idle", version: 13 }, live), true);
  assert.equal(Room.shouldRetainPublish(live, live), true);

  assert.equal(
    Room.decideHostClaim({
      receivedSnapshot: false,
      waitElapsed: false,
      clientId: "host-b",
      now: 2000,
    }).action,
    "wait"
  );
  assert.equal(
    Room.decideHostClaim({
      receivedSnapshot: true,
      seenClaim: { id: "host-a", at: 1800, since: 1000 },
      seenGame: live,
      clientId: "host-b",
      now: 2000,
    }).action,
    "yield"
  );
  const reclaim = Room.decideHostClaim({
    receivedSnapshot: true,
    seenClaim: { id: "host-a", at: 1000, since: 1000 },
    seenGame: live,
    clientId: "host-b",
    now: 1000 + Room.HOST_TTL_MS + 1,
  });
  assert.equal(reclaim.action, "claim");
  assert.equal(reclaim.adoptGame, true);
  const emptyRoom = Room.decideHostClaim({
    receivedSnapshot: false,
    waitElapsed: true,
    clientId: "host-b",
    now: 4000,
  });
  assert.equal(emptyRoom.action, "claim");
  assert.equal(emptyRoom.adoptGame, false);
});

test("an incumbent who wins the claim stays host when a later hostClaim appears", () => {
  const live = { phase: "playing", version: 20 };
  const idle = { phase: "idle", version: 0 };
  const incumbent = { id: "host-a", at: 5000, since: 1000 };
  const later = { id: "host-b", at: 5100, since: 4800 };

  const kept = Room.decideHostClaim({
    receivedSnapshot: true,
    waitElapsed: true,
    holdingHost: true,
    ourClaim: incumbent,
    seenClaim: later,
    seenGame: idle,
    clientId: "host-a",
    now: 5200,
  });
  assert.equal(kept.action, "keep");
  assert.equal(Room.preferLiveGame(idle, live).phase, "playing");
  assert.equal(Room.preferLiveGame(idle, live).version, 20);
  assert.equal(Room.shouldRetainPublish(idle, live), false);

  const challenger = Room.decideHostClaim({
    receivedSnapshot: true,
    waitElapsed: true,
    holdingHost: false,
    ourClaim: later,
    seenClaim: incumbent,
    seenGame: live,
    clientId: "host-b",
    now: 5200,
  });
  assert.equal(challenger.action, "yield");
  assert.equal(Room.preferLiveGame(idle, live).phase, "playing");
});

test("first live host claim wins the room", () => {
  const first = Room.tryClaimHost(null, "host-a", 1000, Room.HOST_TTL_MS);
  const second = Room.tryClaimHost(first.claim, "host-b", 1200, Room.HOST_TTL_MS);
  assert.equal(first.claimed, true);
  assert.equal(first.claim.since, 1000);
  assert.equal(second.claimed, false);
  assert.equal(second.claim.id, "host-a");
  const refresh = Room.tryClaimHost(first.claim, "host-a", 4000, Room.HOST_TTL_MS);
  assert.equal(refresh.claimed, true);
  assert.equal(refresh.claim.at, 4000);
  assert.equal(refresh.claim.since, 1000);
  const later = Room.tryClaimHost(first.claim, "host-b", 1000 + Room.HOST_TTL_MS + 1, Room.HOST_TTL_MS);
  assert.equal(later.claimed, true);
  assert.equal(
    Room.winsHostClaim(
      { id: "host-a", at: 4000, since: 1000 },
      { id: "host-b", at: 4100, since: 1200 },
      4200,
      Room.HOST_TTL_MS
    ),
    true
  );
  assert.equal(
    Room.winsHostClaim(
      { id: "host-b", at: 4100, since: 1200 },
      { id: "host-a", at: 4000, since: 1000 },
      4200,
      Room.HOST_TTL_MS
    ),
    false
  );
});

test("envelopes require the house and a known kind", () => {
  const good = Room.parseEnvelope(
    Room.makeEnvelope({
      kind: "action",
      role: "team",
      clientId: "team-1",
      action: { type: "CLAIM_SEAT" },
    })
  );
  assert.equal(good.kind, "action");
  assert.equal(good.room, "house");
  assert.equal(Room.parseEnvelope({ v: 1, kind: "nope", room: "house" }), null);
  assert.equal(Room.parseEnvelope('{"v":1,"kind":"state","room":"K7MQ"}'), null);
  assert.equal(Room.sameRoom(good), true);
});

test("left Control/Shift buzz team 1; right Control/Shift buzz team 2", () => {
  assert.equal(Keys.teamForKeyEvent({ code: "ControlLeft" }), "left");
  assert.equal(Keys.teamForKeyEvent({ code: "ShiftLeft" }), "left");
  assert.equal(Keys.teamForKeyEvent({ code: "ControlRight" }), "right");
  assert.equal(Keys.teamForKeyEvent({ code: "ShiftRight" }), "right");
  assert.equal(Keys.teamForKeyEvent({ key: "Control", location: 1 }), "left");
  assert.equal(Keys.teamForKeyEvent({ key: "Shift", location: 2 }), "right");
  assert.equal(Keys.teamForKeyEvent({ code: "ControlLeft", repeat: true }), null);
  assert.equal(Keys.teamForKeyEvent({ key: "a" }), null);
});

