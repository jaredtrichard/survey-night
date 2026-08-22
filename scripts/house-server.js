#!/usr/bin/env node
/**
 * HDMI-computer house for Survey Night.
 * Serves the game on the LAN and holds the live board + seats.
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const Room = require("../survey-night/js/room.js");
const House = require("../survey-night/js/house.js");

const DEFAULT_PORT = 8787;

function defaultGameRoot() {
  return path.resolve(__dirname, "..", "survey-night");
}

function isInsideRoot(root, full) {
  const rel = path.relative(root, full);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function advertisedLan(port, nics) {
  const address = Room.pickLanAddress(nics || os.networkInterfaces());
  const origin = Room.lanOrigin(address, port);
  const pages = Room.advertisedShare(origin);
  return {
    origin: origin,
    address: address,
    port: Number(port),
    tv: origin + "/tv.html",
    host: pages.host,
    team: pages.team,
  };
}

function safeFile(urlPath, rootDir) {
  const root = path.resolve(rootDir || defaultGameRoot());
  const raw = String(urlPath || "/").split("?")[0];
  let rel;
  try {
    rel = decodeURIComponent(raw);
  } catch (err) {
    return null;
  }
  if (rel === "/") rel = "/index.html";
  const full = path.normalize(path.join(root, rel));
  if (!isInsideRoot(root, full)) return null;
  return full;
}

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

function sendJson(res, status, data) {
  send(
    res,
    status,
    {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
    JSON.stringify(data)
  );
}

function readBody(req, limit) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > (limit || 2 * 1024 * 1024)) {
        reject(new Error("Body too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

function createHouseServer(options) {
  const opts = options || {};
  const house = opts.house || House.createHouse();
  const clients = new Set();
  const root = path.resolve(opts.root || defaultGameRoot());
  let listenPort = opts.port == null ? DEFAULT_PORT : opts.port;

  function broadcast(envelope) {
    const packed = JSON.stringify(envelope);
    clients.forEach(function (client) {
      try {
        client.write("data: " + packed + "\n\n");
      } catch (err) {
        clients.delete(client);
      }
    });
  }

  function serveStatic(req, res) {
    const file = safeFile(req.url, root);
    if (!file) {
      send(res, 403, { "Content-Type": "text/plain; charset=utf-8" }, "Forbidden\n");
      return;
    }
    fs.stat(file, function (err, stat) {
      if (err || !stat.isFile()) {
        send(res, 404, { "Content-Type": "text/plain; charset=utf-8" }, "Not found\n");
        return;
      }
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "Cache-Control": ext === ".html" ? "no-store" : "public, max-age=60",
      });
      fs.createReadStream(file).pipe(res);
    });
  }

  const server = http.createServer(function (req, res) {
    const url = req.url || "/";
    const pathname = url.split("?")[0];

    if (pathname === "/lan.json") {
      const addr = server.address();
      const port = addr && addr.port ? addr.port : listenPort;
      sendJson(res, 200, advertisedLan(port, opts.nics));
      return;
    }

    if (pathname === "/house/new-night" && req.method === "POST") {
      const snap = house.newNight();
      broadcast(snap);
      sendJson(res, 200, { ok: true, snapshot: snap });
      return;
    }

    if (pathname === "/house/snapshot") {
      sendJson(res, 200, house.snapshot());
      return;
    }

    if (pathname === "/house/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      });
      res.write(":\n\n");
      res.write("data: " + JSON.stringify(house.snapshot()) + "\n\n");
      clients.add(res);
      req.on("close", function () {
        clients.delete(res);
      });
      return;
    }

    if (pathname === "/house/action" && req.method === "POST") {
      readBody(req)
        .then(function (raw) {
          const envelope = Room.parseEnvelope(raw);
          if (!envelope) {
            sendJson(res, 400, { ok: false, reason: "Bad envelope." });
            return;
          }
          const result = house.applyAction(envelope);
          if (!result.ok) {
            sendJson(res, 200, result);
            return;
          }
          if (result.snapshot) broadcast(result.snapshot);
          if (result.relay) broadcast(Room.makeEnvelope(result.relay));
          sendJson(res, 200, result);
        })
        .catch(function (err) {
          sendJson(res, 400, { ok: false, reason: err.message || "Bad request." });
        });
      return;
    }

    if (pathname === "/house/state" && req.method === "POST") {
      readBody(req)
        .then(function (raw) {
          const envelope = Room.parseEnvelope(raw);
          if (!envelope) {
            sendJson(res, 400, { accepted: false, reason: "Bad envelope." });
            return;
          }
          const result = house.acceptHostPublish(envelope);
          if (result.accepted && result.snapshot) broadcast(result.snapshot);
          sendJson(res, 200, result);
        })
        .catch(function (err) {
          sendJson(res, 400, { accepted: false, reason: err.message || "Bad request." });
        });
      return;
    }

    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, { "Content-Type": "text/plain; charset=utf-8" }, "Method not allowed\n");
      return;
    }

    serveStatic(req, res);
  });

  server.house = house;
  server.advertisedLan = function () {
    const addr = server.address();
    return advertisedLan(addr && addr.port ? addr.port : listenPort, opts.nics);
  };

  return server;
}

function printBanner(lan) {
  const lines = [
    "",
    "Survey Night house is on this computer.",
    "",
    "  TV board:    " + lan.tv,
    "  Host phone:  " + lan.host,
    "  Team login:  " + lan.team,
    "",
    "Open the TV URL on this HDMI machine. Send the other two LAN links to the phones.",
    "Phones must be on the same Wi-Fi. Do not use github.io or a public MQTT broker.",
    "",
  ];
  process.stdout.write(lines.join("\n"));
}

function main() {
  const port = Number(process.env.PORT || DEFAULT_PORT);
  const server = createHouseServer({ port: port });
  server.listen(port, "0.0.0.0", function () {
    const addr = server.address();
    printBanner(advertisedLan(addr.port));
  });
  server.on("error", function (err) {
    process.stderr.write("Survey Night house failed to start: " + err.message + "\n");
    process.exit(1);
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  DEFAULT_PORT,
  advertisedLan,
  createHouseServer,
  safeFile,
  defaultGameRoot,
  isInsideRoot,
};
