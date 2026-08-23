#!/usr/bin/env node
/**
 * Double-click house for the HDMI/TV computer.
 * Starts the local house and opens the TV board. No npm on play night.
 */
"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const {
  DEFAULT_PORT,
  advertisedLan,
  createHouseServer,
  defaultGameRoot,
} = require("./house-server.js");

function unpackedResourceRoot(execPath) {
  return path.resolve(path.dirname(execPath || process.execPath), "..", "Resources", "survey-night");
}

function gameRoot(env) {
  const e = env || process;
  const environ = e.env || {};
  if (environ.SURVEY_NIGHT_ROOT) return path.resolve(environ.SURVEY_NIGHT_ROOT);
  if (e.pkg) {
    const unpacked = unpackedResourceRoot(e.execPath || process.execPath);
    if (fs.existsSync(path.join(unpacked, "tv.html"))) return unpacked;
    return path.join(__dirname, "..", "survey-night");
  }
  return defaultGameRoot();
}

function tvBoardUrl(port) {
  return "http://127.0.0.1:" + Number(port || DEFAULT_PORT) + "/tv.html";
}

function openBrowserCommand(platform, url) {
  if (platform === "win32") {
    return { command: "cmd.exe", args: ["/c", "start", "", url] };
  }
  if (platform === "darwin") {
    return { command: "open", args: [url] };
  }
  return { command: "xdg-open", args: [url] };
}

function openUrl(url, platform, spawnFn) {
  const spec = openBrowserCommand(platform || process.platform, url);
  const run = spawnFn || spawn;
  try {
    const child = run(spec.command, spec.args, {
      detached: true,
      stdio: "ignore",
    });
    if (child && child.unref) child.unref();
    return true;
  } catch (err) {
    return false;
  }
}

function keepRunningMessage(platform) {
  if ((platform || process.platform) === "darwin") {
    return "Leave this HDMI computer on until the night is over. Quitting Survey Night stops the house.";
  }
  return "Leave this window open. Closing it stops the house.";
}

function printBanner(lan, platform) {
  const lines = [
    "",
    "Survey Night is running on this HDMI computer.",
    "",
    "  TV board (this machine):  " + tvBoardUrl(lan.port),
    "  Host phone:               " + lan.host,
    "  Team login:               " + lan.team,
    "",
    "Send the two phone links from the TV screen. Phones stay on this Wi-Fi.",
    keepRunningMessage(platform),
    "",
  ];
  process.stdout.write(lines.join("\n"));
}

function startDesktopHost(options) {
  const opts = options || {};
  const port =
    opts.port != null && opts.port !== ""
      ? Number(opts.port)
      : Number(process.env.PORT || DEFAULT_PORT);
  const root = opts.root || gameRoot();
  const platform = opts.platform || process.platform;
  const opener = opts.openUrl || function (url) {
    return openUrl(url, platform, opts.spawn);
  };
  const server = createHouseServer({
    port: port,
    root: root,
    house: opts.house,
    nics: opts.nics,
  });

  function boundPort() {
    const addr = server.address();
    if (addr && addr.port) return addr.port;
    return port || DEFAULT_PORT;
  }

  function openTv() {
    return opener(tvBoardUrl(boundPort()));
  }

  server.listen(port, "0.0.0.0", function () {
    const addr = server.address();
    const lan = advertisedLan(addr.port, opts.nics);
    if (!fs.existsSync(path.join(root, "tv.html"))) {
      process.stderr.write("Survey Night could not find the TV board files at " + root + "\n");
    }
    printBanner(lan, platform);
    openTv();
    if (opts.onListen) opts.onListen(lan);
  });

  server.on("error", function (err) {
    if (err && err.code === "EADDRINUSE") {
      process.stdout.write("Survey Night is already running. Opening the TV board.\n");
      openTv();
      if (opts.onBusy) opts.onBusy();
      else if (require.main === module) process.exit(0);
      return;
    }
    process.stderr.write("Survey Night house failed to start: " + err.message + "\n");
    if (require.main === module) process.exit(1);
    if (opts.onError) opts.onError(err);
  });

  return server;
}

if (require.main === module) {
  startDesktopHost();
}

module.exports = {
  gameRoot,
  unpackedResourceRoot,
  tvBoardUrl,
  openBrowserCommand,
  openUrl,
  startDesktopHost,
  keepRunningMessage,
};
