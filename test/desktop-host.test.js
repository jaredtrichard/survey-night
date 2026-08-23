"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const http = require("http");
const {
  gameRoot,
  tvBoardUrl,
  openBrowserCommand,
  keepRunningMessage,
  startDesktopHost,
} = require("../scripts/desktop-host.js");
const {
  pack,
  wrapMacApp,
  zipAppBundle,
  isMachO,
  EXE,
  TARGET,
  MAC_ARM_TARGET,
  MAC_X64_TARGET,
  MAC_APP_NAME,
  MAC_ZIP,
  EXECUTABLE_NAME,
  HOUSE_BINARY_NAME,
} = require("../scripts/pack-desktop.js");

test("desktop host opens the local TV board on Mac and Windows", () => {
  assert.equal(tvBoardUrl(8787), "http://127.0.0.1:8787/tv.html");
  const win = openBrowserCommand("win32", "http://127.0.0.1:8787/tv.html");
  assert.equal(win.command, "cmd.exe");
  assert.deepEqual(win.args, ["/c", "start", "", "http://127.0.0.1:8787/tv.html"]);
  const mac = openBrowserCommand("darwin", "http://127.0.0.1:8787/tv.html");
  assert.equal(mac.command, "open");
  assert.deepEqual(mac.args, ["http://127.0.0.1:8787/tv.html"]);
  assert.match(keepRunningMessage("darwin"), /HDMI computer/);
  assert.match(keepRunningMessage("win32"), /window open/);
});

test("packaged host prefers SURVEY_NIGHT_ROOT then unpacked Resources", () => {
  const fromSource = gameRoot({ env: {}, pkg: false });
  assert.equal(fromSource, path.resolve(__dirname, "..", "survey-night"));
  const fromPkg = gameRoot({ env: {}, pkg: {} });
  assert.match(fromPkg, /survey-night$/);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "survey-night-root-"));
  const explicit = path.join(tmp, "custom");
  fs.mkdirSync(explicit);
  fs.writeFileSync(path.join(explicit, "tv.html"), "<html></html>");
  assert.equal(
    gameRoot({ env: { SURVEY_NIGHT_ROOT: explicit }, pkg: {} }),
    path.resolve(explicit)
  );

  const macos = path.join(tmp, "Survey Night.app", "Contents", "MacOS");
  const resources = path.join(tmp, "Survey Night.app", "Contents", "Resources", "survey-night");
  fs.mkdirSync(macos, { recursive: true });
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(path.join(resources, "tv.html"), "<!doctype html>");
  const execPath = path.join(macos, HOUSE_BINARY_NAME);
  fs.writeFileSync(execPath, "x");
  assert.equal(gameRoot({ env: {}, pkg: {}, execPath: execPath }), path.resolve(resources));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("pack script targets a Mac arm64 app plus optional Windows and Intel extras", () => {
  assert.equal(TARGET, "node22-win-x64");
  assert.equal(MAC_ARM_TARGET, "node22-macos-arm64");
  assert.equal(MAC_X64_TARGET, "node22-macos-x64");
  assert.equal(path.basename(EXE), "SurveyNight.exe");
  assert.equal(path.basename(MAC_ZIP), "SurveyNight.app.zip");
  assert.equal(MAC_APP_NAME, "Survey Night.app");
  const calls = [];
  const planned = pack({
    spawnSync(cmd, args) {
      calls.push({ cmd: cmd, args: args });
      return { status: 0 };
    },
    stdio: "pipe",
    wrap: false,
  });
  assert.equal(planned.status, 0);
  assert.equal(planned.ok, true);
  const joined = calls
    .map(function (call) {
      return (call.args || []).join(" ");
    })
    .join("\n");
  assert.match(joined, /node22-macos-arm64/);
  assert.match(joined, /node22-win-x64/);
  assert.match(joined, /node22-macos-x64/);
  assert.match(joined, /SurveyNight\.exe/);
  assert.match(joined, /Survey Night\.app/);
});

test("wrapMacApp writes a windowless launcher around a Mach-O host", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "survey-night-app-"));
  const fake = Buffer.alloc(64);
  fake[0] = 0xcf;
  fake[1] = 0xfa;
  fake[2] = 0xed;
  fake[3] = 0xfe;
  fake.write("SURVEY-NIGHT-HOST", 16);
  const binary = path.join(tmp, "host.bin");
  fs.writeFileSync(binary, fake);
  fs.chmodSync(binary, 0o644);
  const paths = wrapMacApp({
    dist: tmp,
    appName: MAC_APP_NAME,
    displayName: "Survey Night",
    bundleId: "night.survey.host",
    binary: binary,
  });
  assert.equal(path.basename(paths.appDir), "Survey Night.app");
  assert.equal(path.basename(paths.launcher), EXECUTABLE_NAME);
  assert.equal(path.basename(paths.binary), HOUSE_BINARY_NAME);
  assert.equal(fs.existsSync(path.join(paths.contents, "Info.plist")), true);
  assert.equal(fs.existsSync(path.join(paths.contents, "PkgInfo")), true);
  const launcher = fs.readFileSync(paths.launcher, "utf8");
  assert.match(launcher, /^#!/);
  assert.match(launcher, /survey-night-house/);
  assert.match(launcher, /SURVEY_NIGHT_ROOT/);
  assert.equal(isMachO(paths.launcher), false);
  assert.equal(isMachO(paths.binary), true);
  const helperMode = fs.statSync(paths.binary).mode & 0o111;
  const launcherMode = fs.statSync(paths.launcher).mode & 0o111;
  assert.ok(helperMode, "Mac host binary must be executable");
  assert.ok(launcherMode, "Mac launcher must be executable");
  const plist = fs.readFileSync(path.join(paths.contents, "Info.plist"), "utf8");
  assert.match(plist, /<string>Survey Night<\/string>/);
  assert.match(plist, /<string>night\.survey\.host<\/string>/);
  assert.match(plist, new RegExp("<string>" + EXECUTABLE_NAME + "</string>"));
  assert.match(plist, /NSAppSleepDisabled/);
  assert.match(plist, /LSUIElement/);
  const tv = path.join(paths.resources, "survey-night", "tv.html");
  const css = path.join(paths.resources, "survey-night", "css", "app.css");
  assert.equal(fs.existsSync(tv), true, "TV board HTML must be unpacked beside the host");
  assert.equal(fs.existsSync(css), true, "TV board CSS must be unpacked beside the host");
  assert.match(fs.readFileSync(tv, "utf8"), /SURVEY NIGHT/);
  const zipPath = path.join(tmp, "SurveyNight.app.zip");
  const zipped = zipAppBundle(paths.appDir, zipPath);
  assert.equal(zipped.status, 0);
  assert.equal(fs.existsSync(zipPath), true);
  const listed = spawnSync(
    "python3",
    [
      "-c",
      "import sys, zipfile\nprint('\\n'.join(zipfile.ZipFile(sys.argv[1]).namelist()))",
      zipPath,
    ],
    { encoding: "utf8" }
  );
  assert.equal(listed.status, 0, listed.stderr);
  assert.match(listed.stdout, /Contents\/MacOS\/Survey Night/);
  assert.match(listed.stdout, /Contents\/MacOS\/survey-night-house/);
  assert.match(listed.stdout, /Resources\/survey-night\/tv\.html/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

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

function closeServer(server) {
  return new Promise(function (resolve) {
    server.close(resolve);
  });
}

test("desktop host starts the house and opens a painted TV board", async () => {
  const opened = [];
  let server;
  const lan = await new Promise(function (resolve, reject) {
    server = startDesktopHost({
      port: 0,
      platform: "darwin",
      nics: {
        lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
      },
      openUrl(url) {
        opened.push(url);
        return true;
      },
      onListen: resolve,
      onError: reject,
    });
  });
  try {
    assert.equal(opened.length, 1);
    assert.equal(opened[0], "http://127.0.0.1:" + lan.port + "/tv.html");
    const page = await getText(lan.port, "/tv.html");
    assert.equal(page.status, 200);
    assert.match(page.body, /SURVEY NIGHT/);
    assert.match(page.body, /shareHost/);
    assert.match(page.body, /shareTeam/);
    const css = await getText(lan.port, "/css/app.css");
    assert.equal(css.status, 200);
    assert.match(css.body, /--night/);
    const js = await getText(lan.port, "/js/tv.js");
    assert.equal(js.status, 200);
    const lanJson = await getText(lan.port, "/lan.json");
    assert.equal(lanJson.status, 200);
    assert.match(lanJson.body, /host\.html/);
    assert.match(lanJson.body, /buzzer\.html/);
  } finally {
    await closeServer(server);
  }
});

test("second launch reopens the TV board when the house is already running", async () => {
  const firstOpened = [];
  const secondOpened = [];
  let first;
  const lan = await new Promise(function (resolve, reject) {
    first = startDesktopHost({
      port: 0,
      openUrl(url) {
        firstOpened.push(url);
        return true;
      },
      onListen: resolve,
      onError: reject,
    });
  });
  try {
    await new Promise(function (resolve, reject) {
      startDesktopHost({
        port: lan.port,
        openUrl(url) {
          secondOpened.push(url);
          return true;
        },
        onBusy: resolve,
        onError: reject,
      });
    });
    assert.equal(firstOpened[0], "http://127.0.0.1:" + lan.port + "/tv.html");
    assert.equal(secondOpened[0], "http://127.0.0.1:" + lan.port + "/tv.html");
  } finally {
    await closeServer(first);
  }
});
