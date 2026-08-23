"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("http");
const Room = require("../survey-night/js/room.js");
const House = require("../survey-night/js/house.js");
const { advertisedLan, createHouseServer } = require("../scripts/house-server.js");

function listen(server) {
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise(function (resolve) {
    server.close(resolve);
  });
}

function getText(port, urlPath) {
  return new Promise(function (resolve, reject) {
    http
      .get({ hostname: "127.0.0.1", port: port, path: urlPath }, function (res) {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", function (chunk) {
          raw += chunk;
        });
        res.on("end", function () {
          resolve({ status: res.statusCode, body: raw });
        });
      })
      .on("error", reject);
  });
}

function getJson(port, path) {
  return new Promise(function (resolve, reject) {
    http
      .get({ hostname: "127.0.0.1", port: port, path: path }, function (res) {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", function (chunk) {
          raw += chunk;
        });
        res.on("end", function () {
          resolve({ status: res.statusCode, body: JSON.parse(raw) });
        });
      })
      .on("error", reject);
  });
}

function postJson(port, path, body) {
  return new Promise(function (resolve, reject) {
    const data = JSON.stringify(body);
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: port,
        path: path,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(data),
        },
      },
      function (res) {
        let raw = "";
        res.setEncoding("utf8");
        res.on("data", function (chunk) {
          raw += chunk;
        });
        res.on("end", function () {
          resolve({ status: res.statusCode, body: JSON.parse(raw) });
        });
      }
    );
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

test("advertised LAN share links are host and one team login, never github.io", () => {
  const lan = advertisedLan(8787, {
    wlan0: [{ family: "IPv4", address: "192.168.1.42", internal: false }],
  });
  assert.equal(lan.origin, "http://192.168.1.42:8787");
  assert.equal(lan.host, "http://192.168.1.42:8787/host.html");
  assert.equal(lan.team, "http://192.168.1.42:8787/buzzer.html");
  assert.equal(lan.tv, "http://192.168.1.42:8787/tv.html");
  assert.equal(/github\.io/i.test(JSON.stringify(lan)), false);
  assert.equal(/team=left|team=right|\?room=/i.test(lan.host + lan.team), false);
});

test("house server seats two phones after stale claims and refuses idle wipe", async () => {
  const house = House.createHouse({
    seats: {
      left: { id: "ghost-left", at: 1, since: 1 },
      right: { id: "ghost-right", at: 1, since: 1 },
    },
    game: { phase: "playing", version: 6 },
    hostClaim: { id: "host-a", at: 1, since: 1 },
  });
  const server = createHouseServer({ house: house, nics: {} });
  const port = await listen(server);
  try {
    const lan = await getJson(port, "/lan.json");
    assert.equal(lan.status, 200);
    assert.match(lan.body.host, /host\.html$/);
    assert.match(lan.body.team, /buzzer\.html$/);

    const now = Date.now();
    const first = await postJson(
      port,
      "/house/action",
      Room.makeEnvelope({
        kind: "action",
        role: "team",
        clientId: "phone-a",
        at: now,
        action: { type: "CLAIM_SEAT" },
      })
    );
    assert.equal(first.body.ok, true);
    assert.equal(first.body.assigned.team, "left");

    const second = await postJson(
      port,
      "/house/action",
      Room.makeEnvelope({
        kind: "action",
        role: "team",
        clientId: "phone-b",
        at: now,
        action: { type: "CLAIM_SEAT" },
      })
    );
    assert.equal(second.body.assigned.team, "right");

    const idle = await postJson(
      port,
      "/house/state",
      Room.makeEnvelope({
        kind: "state",
        role: "host",
        clientId: "host-reload",
        hostClaim: { id: "host-reload", at: now, since: now },
        game: { phase: "idle", version: 0 },
        nightId: 1,
      })
    );
    assert.equal(idle.body.accepted, false);
    const snap = await getJson(port, "/house/snapshot");
    assert.equal(snap.body.game.phase, "playing");
    assert.equal(snap.body.seats.left.id, "phone-a");
    assert.equal(snap.body.seats.right.id, "phone-b");
  } finally {
    await close(server);
  }
});

test("POST /house/new-night wipes leftover live state", async () => {
  const house = House.createHouse({
    nightId: 2,
    game: { phase: "playing", version: 8 },
    seats: { left: { id: "old", at: Date.now(), since: Date.now() }, right: null },
  });
  const server = createHouseServer({ house: house, nics: {} });
  const port = await listen(server);
  try {
    const reset = await postJson(port, "/house/new-night", {});
    assert.equal(reset.body.ok, true);
    assert.equal(reset.body.snapshot.game, null);
    assert.equal(reset.body.snapshot.seats.left, null);
    assert.ok(reset.body.snapshot.nightId > 2);
    const snap = await getJson(port, "/house/snapshot");
    assert.equal(snap.body.game, null);
  } finally {
    await close(server);
  }
});

test("house serves the painted TV board and share-link assets", async () => {
  const server = createHouseServer({ nics: {} });
  const port = await listen(server);
  try {
    const page = await getText(port, "/tv.html");
    assert.equal(page.status, 200);
    assert.match(page.body, /SURVEY NIGHT/);
    assert.match(page.body, /shareHost/);
    assert.match(page.body, /shareTeam/);
    assert.match(page.body, /css\/app\.css/);
    const css = await getText(port, "/css/app.css");
    assert.equal(css.status, 200);
    assert.match(css.body, /--night/);
    const js = await getText(port, "/js/tv.js");
    assert.equal(js.status, 200);
    assert.match(js.body, /shareUrlsForDisplay/);
    const missing = await getText(port, "/nope.html");
    assert.equal(missing.status, 404);
  } finally {
    await close(server);
  }
});
