"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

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
  assert.equal(/NEXT_GUESS|Next guess|next-guess/i.test(host), false);
  assert.equal(/next guess/i.test(hub), false);
  assert.equal(/next guess when the host continues/i.test(tv), false);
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
  assert.match(pkg, /node22-macos-arm64/);
  assert.match(pkg, /node22-win-x64/);
  assert.match(readme, /Survey Night/);
  assert.match(readme, /SurveyNight\.app\.zip/);
  assert.match(readme, /HDMI/);
  assert.match(readme, /Double-click \*\*Survey Night\*\*/);
  assert.match(readme, /phone links/);
  assert.equal(/npm start/i.test(readme), false);
  assert.equal(/SurveyNight\.exe/.test(readme), false);
  assert.equal(/github\.io|MQTT|Family Feud|developer start|Windows/i.test(readme), false);
  const zipPath = path.join(__dirname, "..", "dist", "SurveyNight.app.zip");
  assert.equal(fs.existsSync(zipPath), true, "dist/SurveyNight.app.zip must be shipped");
  const zipStat = fs.statSync(zipPath);
  assert.ok(zipStat.size > 10 * 1024 * 1024, "Mac host zip must be a real packed app, not a stub");
  const inspect = spawnSync(
    "python3",
    [
      "-c",
      [
        "import sys, zipfile",
        "z = zipfile.ZipFile(sys.argv[1])",
        "names = z.namelist()",
        "print('NAMES', len(names))",
        "print('HAS_APP', int(any(n.startswith('Survey Night.app/') for n in names)))",
        "plist = z.read('Survey Night.app/Contents/Info.plist').decode('utf-8')",
        "print('PLIST', plist.replace('\\n', ' | '))",
        "launcher = 'Survey Night.app/Contents/MacOS/Survey Night'",
        "ldata = z.read(launcher)",
        "lmode = (z.getinfo(launcher).external_attr >> 16) & 0o777",
        "print('LAUNCHER_SCRIPT', int(ldata.startswith(b'#!')))",
        "print('LAUNCHER_MODE', oct(lmode))",
        "host = 'Survey Night.app/Contents/MacOS/survey-night-house'",
        "info = z.getinfo(host)",
        "mode = (info.external_attr >> 16) & 0o777",
        "data = z.read(host)",
        "print('SIZE', len(data))",
        "print('MAGIC', data[:4].hex())",
        "print('MODE', oct(mode))",
        "print('SIGNED', int(bytes.fromhex('fade0cc0') in data))",
        "tv = 'Survey Night.app/Contents/Resources/survey-night/tv.html'",
        "css = 'Survey Night.app/Contents/Resources/survey-night/css/app.css'",
        "print('HAS_TV', int(tv in names))",
        "print('HAS_CSS', int(css in names))",
        "print('TV_MARK', int(b'SURVEY NIGHT' in z.read(tv)))",
        "host_js = z.read('Survey Night.app/Contents/Resources/survey-night/js/host.js')",
        "print('HOST_NEXT_GUESS', int(b'NEXT_GUESS' in host_js or b'Next guess' in host_js))",
      ].join("\n"),
      zipPath,
    ],
    { encoding: "utf8" }
  );
  assert.equal(inspect.status, 0, inspect.stderr || "zip inspect failed");
  assert.match(inspect.stdout, /HAS_APP 1/);
  assert.match(inspect.stdout, /CFBundleExecutable/);
  assert.match(inspect.stdout, /NSAppSleepDisabled/);
  assert.match(inspect.stdout, /LSUIElement/);
  assert.match(inspect.stdout, /Survey Night/);
  assert.match(inspect.stdout, /LAUNCHER_SCRIPT 1/);
  assert.match(inspect.stdout, /LAUNCHER_MODE 0o755/);
  assert.match(inspect.stdout, /MAGIC cffaedfe|MAGIC feedfacf|MAGIC cafebabe/);
  assert.match(inspect.stdout, /MODE 0o755/);
  assert.match(inspect.stdout, /SIGNED 1/);
  assert.match(inspect.stdout, /HAS_TV 1/);
  assert.match(inspect.stdout, /HAS_CSS 1/);
  assert.match(inspect.stdout, /TV_MARK 1/);
  assert.match(inspect.stdout, /HOST_NEXT_GUESS 0/);
  const sizeLine = inspect.stdout.split("\n").find(function (line) {
    return line.startsWith("SIZE ");
  });
  assert.ok(sizeLine);
  assert.ok(Number(sizeLine.slice(5)) > 10 * 1024 * 1024, "Mach-O inside the app must not be a stub");
  const intelZip = path.join(__dirname, "..", "dist", "SurveyNight-intel.app.zip");
  assert.equal(fs.existsSync(intelZip), true, "optional Intel Mac zip may remain");
  const exe = path.join(__dirname, "..", "dist", "SurveyNight.exe");
  assert.equal(fs.existsSync(exe), true, "optional dist/SurveyNight.exe may remain");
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
