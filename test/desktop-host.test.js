"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const {
  gameRoot,
  tvBoardUrl,
  openBrowserCommand,
} = require("../scripts/desktop-host.js");
const { pack, EXE, TARGET } = require("../scripts/pack-desktop.js");

test("desktop host opens the local TV board with Windows start", () => {
  assert.equal(tvBoardUrl(8787), "http://127.0.0.1:8787/tv.html");
  const win = openBrowserCommand("win32", "http://127.0.0.1:8787/tv.html");
  assert.equal(win.command, "cmd.exe");
  assert.deepEqual(win.args, ["/c", "start", "", "http://127.0.0.1:8787/tv.html"]);
  const mac = openBrowserCommand("darwin", "http://127.0.0.1:8787/tv.html");
  assert.equal(mac.command, "open");
});

test("packaged and source hosts both serve the survey-night game root", () => {
  const fromSource = gameRoot({ env: {}, pkg: false });
  assert.equal(fromSource, path.resolve(__dirname, "..", "survey-night"));
  const fromPkg = gameRoot({ env: {}, pkg: {} });
  assert.match(fromPkg, /survey-night$/);
});

test("pack script targets a Windows exe at dist/SurveyNight.exe", () => {
  assert.equal(TARGET, "node22-win-x64");
  assert.equal(path.basename(EXE), "SurveyNight.exe");
  const planned = pack({
    spawnSync() {
      return { status: 0 };
    },
    stdio: "pipe",
  });
  assert.equal(planned.status, 0);
  assert.ok(planned.args.includes("node22-win-x64"));
  assert.ok(planned.args.includes(EXE) || planned.args.some((a) => String(a).endsWith("SurveyNight.exe")));
});
