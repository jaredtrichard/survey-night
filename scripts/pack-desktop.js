#!/usr/bin/env node
/**
 * One-file packer for the HDMI double-click host.
 * Cross-compiles a Windows exe from this repo (no npm needed on play night).
 */
"use strict";

const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const EXE = path.join(DIST, "SurveyNight.exe");
const TARGET = "node22-win-x64";

function pack(options) {
  const opts = options || {};
  const dist = opts.dist || DIST;
  const exe = opts.exe || path.join(dist, "SurveyNight.exe");
  fs.mkdirSync(dist, { recursive: true });
  const args = [
    "--yes",
    "@yao-pkg/pkg",
    path.join("scripts", "desktop-host.js"),
    "--targets",
    opts.target || TARGET,
    "--output",
    exe,
    "--no-bytecode",
    "--public",
    "--public-packages",
    "*",
  ];
  const run = opts.spawnSync || spawnSync;
  const result = run("npx", args, {
    cwd: ROOT,
    stdio: opts.stdio == null ? "inherit" : opts.stdio,
    env: process.env,
  });
  return {
    status: result.status,
    exe: exe,
    target: opts.target || TARGET,
    args: args,
  };
}

if (require.main === module) {
  const result = pack();
  if (result.status !== 0) {
    process.stderr.write("Failed to pack SurveyNight.exe\n");
    process.exit(result.status || 1);
  }
  if (!fs.existsSync(result.exe)) {
    process.stderr.write("Pack finished but " + result.exe + " is missing.\n");
    process.exit(1);
  }
  const bytes = fs.statSync(result.exe).size;
  process.stdout.write("Wrote " + result.exe + " (" + bytes + " bytes) for " + result.target + "\n");
}

module.exports = { pack, EXE, DIST, TARGET };
