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
