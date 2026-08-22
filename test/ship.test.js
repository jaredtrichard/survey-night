"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "survey-night");
const FORBIDDEN = /family\s*feud|family\s*beach\s*feud|\.mp3/i;

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

test("shipped Survey Night UI has no Family Feud branding or mp3 references", () => {
  const files = walk(ROOT);
  assert.ok(files.some((f) => f.endsWith("tv.html")));
  assert.ok(files.some((f) => f.endsWith("host.html")));
  assert.ok(files.some((f) => f.endsWith("buzzer.html")));
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    const match = text.match(FORBIDDEN);
    assert.equal(
      match,
      null,
      path.relative(ROOT, file) + " contains forbidden branding or audio: " + (match && match[0])
    );
  }
});

test("shipped game directory contains no audio files", () => {
  const audio = walk(ROOT).filter((f) => /\.(mp3|wav|ogg|m4a)$/i.test(f));
  assert.deepEqual(audio, []);
});

test("join UI has one team login and no room codes or family-side links", () => {
  const hub = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const host = fs.readFileSync(path.join(ROOT, "js/host.js"), "utf8");
  const tv = fs.readFileSync(path.join(ROOT, "js/tv.js"), "utf8");
  const buzzer = fs.readFileSync(path.join(ROOT, "js/buzzer.js"), "utf8");
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  const ui = [hub, host, tv, buzzer, readme].join("\n");
  assert.equal(/room code/i.test(ui), false);
  assert.equal(/left family|right family/i.test(ui), false);
  assert.equal(/team=left|team=right|\?room=/i.test(ui), false);
  assert.match(hub, /team login/i);
  assert.equal((hub.match(/buzzer\.html/g) || []).length, 1);
  assert.match(hub, /open the hub/i);
  assert.match(hub, /tv on the computer/i);
  assert.match(hub, /host on a phone/i);
  assert.match(hub, /team login on two phones/i);
  assert.match(hub, /host and team-login links/i);
  const tvHtml = fs.readFileSync(path.join(ROOT, "tv.html"), "utf8");
  const tvJs = fs.readFileSync(path.join(ROOT, "js/tv.js"), "utf8");
  assert.match(tvHtml, /shareHost/);
  assert.match(tvHtml, /shareTeam/);
  assert.match(tvHtml, /Team login/);
  assert.equal(/left family|right family|team=left|team=right/i.test(tvHtml + tvJs), false);
  assert.match(tvJs, /shareUrlsForDisplay/);
  assert.ok(!fs.existsSync(path.join(ROOT, "js/hub.js")));
});

test("live play is the HDMI computer, not github.io MQTT", () => {
  const sync = fs.readFileSync(path.join(ROOT, "js/sync.js"), "utf8");
  const tv = fs.readFileSync(path.join(ROOT, "js/tv.js"), "utf8");
  const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
  const pkg = fs.readFileSync(path.join(__dirname, "..", "package.json"), "utf8");
  const server = fs.readFileSync(path.join(__dirname, "..", "scripts/house-server.js"), "utf8");
  const shipped = [sync, tv, readme, pkg, server].join("\n");
  assert.equal(/broker\.emqx|broker\.hivemq|wss:\/\//i.test(shipped), false);
  assert.match(pkg, /"start": "node scripts\/house-server\.js"/);
  assert.match(pkg, /node22-win-x64/);
  assert.match(readme, /npm start/);
  assert.match(readme, /SurveyNight\.exe/);
  assert.match(readme, /No npm required/);
  assert.match(readme, /192\.168/);
  assert.match(readme, /HDMI/);
  const exe = path.join(__dirname, "..", "dist", "SurveyNight.exe");
  assert.equal(fs.existsSync(exe), true, "dist/SurveyNight.exe must be shipped");
  const magic = Buffer.alloc(2);
  const fd = fs.openSync(exe, "r");
  fs.readSync(fd, magic, 0, 2, 0);
  fs.closeSync(fd);
  assert.equal(magic.toString("utf8"), "MZ");
  assert.match(tv, /\/lan\.json/);
  assert.match(tv, /\/house\/new-night/);
  assert.match(tv, /startNewNight/);
  assert.match(tv, /pageshow/);
  assert.match(sync, /\/house\/events/);
  assert.ok(!fs.existsSync(path.join(ROOT, "js/mqtt-lite.js")));
});

test("TV has no tap-to-enable sound overlay, banner, or copy", () => {
  const tvHtml = fs.readFileSync(path.join(ROOT, "tv.html"), "utf8");
  const tvJs = fs.readFileSync(path.join(ROOT, "js/tv.js"), "utf8");
  const tvCss = fs.readFileSync(path.join(ROOT, "css/app.css"), "utf8");
  const hub = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const host = fs.readFileSync(path.join(ROOT, "js/host.js"), "utf8");
  const shipped = [tvHtml, tvJs, tvCss, hub, host].join("\n");
  assert.equal(/sound-gate|soundGate|soundGateBtn/i.test(shipped), false);
  assert.equal(/tap to enable|tap for sound|tap the board once|tap once so/i.test(shipped), false);
  assert.match(tvHtml, /Sound is on by default/);
  assert.match(tvJs, /attachGestureUnlock/);
  assert.match(tvJs, /enableTvSound/);
});
