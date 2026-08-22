"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  gameRoot,
  tvBoardUrl,
  openBrowserCommand,
  keepRunningMessage,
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
} = require("../scripts/pack-desktop.js");

test("desktop host opens the local TV board on Mac and Windows", () => {
  assert.equal(tvBoardUrl(8787), "http://127.0.0.1:8787/tv.html");
  const win = openBrowserCommand("win32", "http://127.0.0.1:8787/tv.html");
  assert.equal(win.command, "cmd.exe");
  assert.deepEqual(win.args, ["/c", "start", "", "http://127.0.0.1:8787/tv.html"]);
  const mac = openBrowserCommand("darwin", "http://127.0.0.1:8787/tv.html");
  assert.equal(mac.command, "open");
  assert.deepEqual(mac.args, ["http://127.0.0.1:8787/tv.html"]);
  assert.match(keepRunningMessage("darwin"), /Dock/);
  assert.match(keepRunningMessage("win32"), /window open/);
});

test("packaged and source hosts both serve the survey-night game root", () => {
  const fromSource = gameRoot({ env: {}, pkg: false });
  assert.equal(fromSource, path.resolve(__dirname, "..", "survey-night"));
  const fromPkg = gameRoot({ env: {}, pkg: {} });
  assert.match(fromPkg, /survey-night$/);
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

test("wrapMacApp writes a double-clickable bundle around a Mach-O host", () => {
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
  assert.equal(fs.existsSync(path.join(paths.contents, "Info.plist")), true);
  assert.equal(fs.existsSync(path.join(paths.contents, "PkgInfo")), true);
  assert.equal(isMachO(paths.binary), true);
  const mode = fs.statSync(paths.binary).mode & 0o111;
  assert.ok(mode, "Mac host binary must be executable");
  const plist = fs.readFileSync(path.join(paths.contents, "Info.plist"), "utf8");
  assert.match(plist, /<string>Survey Night<\/string>/);
  assert.match(plist, /<string>night\.survey\.host<\/string>/);
  assert.match(plist, new RegExp("<string>" + EXECUTABLE_NAME + "</string>"));
  assert.match(plist, /NSAppSleepDisabled/);
  const zipPath = path.join(tmp, "SurveyNight.app.zip");
  const zipped = zipAppBundle(paths.appDir, zipPath);
  assert.equal(zipped.status, 0);
  assert.equal(fs.existsSync(zipPath), true);
  fs.rmSync(tmp, { recursive: true, force: true });
});
