#!/usr/bin/env node
/**
 * Packer for the HDMI double-click host.
 * Builds a Mac .app (Apple Silicon, plus Intel if requested) and the
 * optional Windows exe. No npm needed on play night.
 */
"use strict";

const { spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");
const EXE = path.join(DIST, "SurveyNight.exe");
const TARGET = "node22-win-x64";
const MAC_ARM_TARGET = "node22-macos-arm64";
const MAC_X64_TARGET = "node22-macos-x64";
const MAC_APP_NAME = "Survey Night.app";
const MAC_INTEL_APP_NAME = "Survey Night Intel.app";
const MAC_ZIP = path.join(DIST, "SurveyNight.app.zip");
const MAC_INTEL_ZIP = path.join(DIST, "SurveyNight-intel.app.zip");
const EXECUTABLE_NAME = "Survey Night";
const HOUSE_BINARY_NAME = "survey-night-house";
const ENTRY = path.join("scripts", "desktop-host.js");
const LDID_URL =
  "https://github.com/ProcursusTeam/ldid/releases/download/v2.1.5-procursus7/ldid_linux_x86_64";
const CS_MAGIC_EMBEDDED = Buffer.from([0xfa, 0xde, 0x0c, 0xc0]);

const MACHO_MAGICS = [
  Buffer.from([0xcf, 0xfa, 0xed, 0xfe]),
  Buffer.from([0xce, 0xfa, 0xed, 0xfe]),
  Buffer.from([0xfe, 0xed, 0xfa, 0xcf]),
  Buffer.from([0xfe, 0xed, 0xfa, 0xce]),
  Buffer.from([0xca, 0xfe, 0xba, 0xbe]),
  Buffer.from([0xbe, 0xba, 0xfe, 0xca]),
];

const SPECS = {
  win: {
    id: "win",
    target: TARGET,
    kind: "exe",
    output: EXE,
  },
  "macos-arm64": {
    id: "macos-arm64",
    target: MAC_ARM_TARGET,
    kind: "app",
    appName: MAC_APP_NAME,
    zip: MAC_ZIP,
    bundleId: "night.survey.host",
    displayName: "Survey Night",
  },
  "macos-x64": {
    id: "macos-x64",
    target: MAC_X64_TARGET,
    kind: "app",
    appName: MAC_INTEL_APP_NAME,
    zip: MAC_INTEL_ZIP,
    bundleId: "night.survey.host.intel",
    displayName: "Survey Night Intel",
  },
};

function infoPlist(options) {
  const name = options.displayName || "Survey Night";
  const bundleId = options.bundleId || "night.survey.host";
  const executable = options.executableName || EXECUTABLE_NAME;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>CFBundleDevelopmentRegion</key>",
    "  <string>en</string>",
    "  <key>CFBundleDisplayName</key>",
    "  <string>" + name + "</string>",
    "  <key>CFBundleExecutable</key>",
    "  <string>" + executable + "</string>",
    "  <key>CFBundleIdentifier</key>",
    "  <string>" + bundleId + "</string>",
    "  <key>CFBundleInfoDictionaryVersion</key>",
    "  <string>6.0</string>",
    "  <key>CFBundleName</key>",
    "  <string>" + name + "</string>",
    "  <key>CFBundlePackageType</key>",
    "  <string>APPL</string>",
    "  <key>CFBundleShortVersionString</key>",
    "  <string>1.0</string>",
    "  <key>CFBundleVersion</key>",
    "  <string>1.0</string>",
    "  <key>LSMinimumSystemVersion</key>",
    "  <string>11.0</string>",
    "  <key>LSUIElement</key>",
    "  <true/>",
    "  <key>NSAppSleepDisabled</key>",
    "  <true/>",
    "  <key>NSHighResolutionCapable</key>",
    "  <true/>",
    "  <key>NSSupportsAutomaticTermination</key>",
    "  <false/>",
    "  <key>NSSupportsSuddenTermination</key>",
    "  <false/>",
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

function appPaths(dist, appName) {
  const appDir = path.join(dist, appName || MAC_APP_NAME);
  const contents = path.join(appDir, "Contents");
  const macos = path.join(contents, "MacOS");
  const resources = path.join(contents, "Resources");
  const launcher = path.join(macos, EXECUTABLE_NAME);
  const binary = path.join(macos, HOUSE_BINARY_NAME);
  return { appDir, contents, macos, resources, launcher, binary };
}

function macLauncherScript() {
  return [
    "#!/bin/bash",
    "# Starts the local house without a native AppKit window.",
    "# The captain-visible UI is the browser TV board.",
    'HERE="$(cd "$(dirname "$0")" && pwd)"',
    'GAME="$HERE/../Resources/survey-night"',
    'export SURVEY_NIGHT_ROOT="$(cd "$GAME" && pwd)"',
    'exec "$HERE/' + HOUSE_BINARY_NAME + '" "$@"',
    "",
  ].join("\n");
}

function copyGameResources(destDir) {
  const src = path.join(ROOT, "survey-night");
  if (!fs.existsSync(path.join(src, "tv.html"))) {
    throw new Error("Game files are missing at " + src);
  }
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  if (fs.existsSync(destDir)) {
    fs.rmSync(destDir, { recursive: true, force: true });
  }
  fs.cpSync(src, destDir, { recursive: true });
  return destDir;
}

function readMagic(filePath, length) {
  const n = length || 4;
  const buf = Buffer.alloc(n);
  const fd = fs.openSync(filePath, "r");
  try {
    fs.readSync(fd, buf, 0, n, 0);
  } finally {
    fs.closeSync(fd);
  }
  return buf;
}

function isMachO(filePath) {
  if (!filePath || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return false;
  }
  const magic = readMagic(filePath, 4);
  return MACHO_MAGICS.some(function (needle) {
    return magic.equals(needle);
  });
}

function hasAdHocSignature(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  const data = fs.readFileSync(filePath);
  return data.includes(CS_MAGIC_EMBEDDED);
}

function defaultLdidPath() {
  return path.join(os.homedir(), ".cache", "survey-night", "ldid");
}

function ensureLdid(options) {
  const opts = options || {};
  const run = opts.spawnSync || spawnSync;
  const dest = opts.ldidPath || defaultLdidPath();
  if (fs.existsSync(dest)) {
    try {
      fs.accessSync(dest, fs.constants.X_OK);
      return dest;
    } catch (err) {
      /* re-download */
    }
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const result = run("curl", ["-fsSL", "-o", dest, LDID_URL], {
    cwd: ROOT,
    stdio: opts.stdio == null ? "inherit" : opts.stdio,
    env: process.env,
  });
  if (result.status !== 0 || !fs.existsSync(dest)) {
    const which = run("which", ["ldid"], { encoding: "utf8" });
    if (which.status === 0 && which.stdout) return which.stdout.trim();
    throw new Error("Could not install ldid to ad-hoc sign the Mac host.");
  }
  fs.chmodSync(dest, 0o755);
  return dest;
}

function adhocSign(filePath, options) {
  const opts = options || {};
  const ldid = opts.ldid || ensureLdid(opts);
  const run = opts.spawnSync || spawnSync;
  const result = run(ldid, ["-S", "-Cadhoc", filePath], {
    cwd: ROOT,
    stdio: opts.stdio == null ? "inherit" : opts.stdio,
    env: process.env,
  });
  return { status: result.status, ldid: ldid, file: filePath };
}

function pkgArgs(output, target) {
  return [
    "--yes",
    "@yao-pkg/pkg",
    ENTRY,
    "--targets",
    target,
    "--output",
    output,
    "--no-bytecode",
    "--public",
    "--public-packages",
    "*",
  ];
}

function packBinary(options) {
  const opts = options || {};
  const dist = opts.dist || DIST;
  const target = opts.target || TARGET;
  const output = opts.output || path.join(dist, "SurveyNight.exe");
  fs.mkdirSync(path.dirname(output), { recursive: true });
  const args = pkgArgs(output, target);
  const run = opts.spawnSync || spawnSync;
  const result = run("npx", args, {
    cwd: ROOT,
    stdio: opts.stdio == null ? "inherit" : opts.stdio,
    env: opts.env || process.env,
  });
  return {
    status: result.status,
    output: output,
    exe: output,
    target: target,
    args: args,
  };
}

function wrapMacApp(options) {
  const opts = options || {};
  const dist = opts.dist || DIST;
  const paths = appPaths(dist, opts.appName);
  fs.mkdirSync(paths.macos, { recursive: true });
  fs.mkdirSync(paths.resources, { recursive: true });
  if (opts.binary) {
    const from = path.resolve(opts.binary);
    if (from !== paths.binary) {
      fs.copyFileSync(from, paths.binary);
    }
  }
  if (!fs.existsSync(paths.binary)) {
    throw new Error("Mac host binary is missing at " + paths.binary);
  }
  fs.chmodSync(paths.binary, 0o755);
  fs.writeFileSync(paths.launcher, macLauncherScript());
  fs.chmodSync(paths.launcher, 0o755);
  copyGameResources(path.join(paths.resources, "survey-night"));
  fs.writeFileSync(
    path.join(paths.contents, "Info.plist"),
    infoPlist({
      displayName: opts.displayName,
      bundleId: opts.bundleId,
      executableName: EXECUTABLE_NAME,
    })
  );
  fs.writeFileSync(path.join(paths.contents, "PkgInfo"), "APPL????");
  return paths;
}

function zipAppBundle(appDir, zipPath, options) {
  const opts = options || {};
  const run = opts.spawnSync || spawnSync;
  const zipAbs = path.resolve(zipPath);
  const script = [
    "import os, sys, zipfile",
    "app_dir = os.path.abspath(sys.argv[1])",
    "zip_path = os.path.abspath(sys.argv[2])",
    "base = os.path.dirname(app_dir)",
    "if os.path.exists(zip_path):",
    "    os.remove(zip_path)",
    "with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED, allowZip64=True) as zf:",
    "    for root, dirs, files in os.walk(app_dir):",
    "        rel_dir = os.path.relpath(root, base).replace('\\\\', '/')",
    "        dir_info = zipfile.ZipInfo(rel_dir + '/')",
    "        dir_info.create_system = 3",
    "        dir_info.external_attr = (0o40755 << 16)",
    "        zf.writestr(dir_info, b'')",
    "        for name in files:",
    "            full = os.path.join(root, name)",
    "            rel = os.path.relpath(full, base).replace('\\\\', '/')",
    "            executable = os.access(full, os.X_OK) or '/MacOS/' in '/' + rel.replace('\\\\', '/')",
    "            unix = 0o100755 if executable else 0o100644",
    "            info = zipfile.ZipInfo(rel)",
    "            info.create_system = 3",
    "            info.external_attr = int(unix) << 16",
    "            info.compress_type = zipfile.ZIP_DEFLATED",
    "            with open(full, 'rb') as fh:",
    "                zf.writestr(info, fh.read())",
  ].join("\n");
  const result = run("python3", ["-c", script, appDir, zipAbs], {
    cwd: ROOT,
    stdio: opts.stdio == null ? "inherit" : opts.stdio,
    env: process.env,
  });
  return {
    status: result.status,
    zip: zipAbs,
    appDir: appDir,
  };
}

function parseOnly(argv) {
  const args = argv || process.argv.slice(2);
  let only = null;
  args.forEach(function (arg) {
    if (arg === "--only=win" || arg === "--win") only = ["win"];
    if (arg === "--only=macos" || arg === "--mac") only = ["macos-arm64", "macos-x64"];
    if (arg === "--only=macos-arm64") only = ["macos-arm64"];
    if (arg === "--only=macos-x64") only = ["macos-x64"];
  });
  return only;
}

function pack(options) {
  const opts = options || {};
  const dist = opts.dist || DIST;
  const ids = opts.only || ["win", "macos-arm64", "macos-x64"];
  const results = [];
  fs.mkdirSync(dist, { recursive: true });

  const wantsMac = ids.some(function (id) {
    return SPECS[id] && SPECS[id].kind === "app";
  });
  let ldid = opts.ldid;
  let env = opts.env || process.env;
  if (wantsMac && opts.wrap !== false && !opts.spawnSync) {
    ldid = ldid || ensureLdid(opts);
    env = Object.assign({}, process.env, {
      PATH: path.dirname(ldid) + path.delimiter + (process.env.PATH || ""),
    });
  }

  for (let i = 0; i < ids.length; i++) {
    const spec = SPECS[ids[i]];
    if (!spec) continue;
    let output = spec.output;
    let paths = null;
    if (spec.kind === "app") {
      paths = appPaths(dist, spec.appName);
      if (opts.wrap !== false && !opts.spawnSync && fs.existsSync(paths.appDir)) {
        fs.rmSync(paths.appDir, { recursive: true, force: true });
      }
      fs.mkdirSync(paths.macos, { recursive: true });
      output = paths.binary;
    }
    const packed = packBinary({
      dist: dist,
      target: spec.target,
      output: output,
      spawnSync: opts.spawnSync,
      stdio: opts.stdio,
      env: env,
    });
    packed.id = spec.id;
    packed.kind = spec.kind;
    packed.appDir = paths && paths.appDir;
    packed.zip = spec.zip;
    results.push(packed);
    if (packed.status !== 0) {
      return { ok: false, status: packed.status, results: results, args: packed.args, exe: packed.exe, target: packed.target };
    }
    if (spec.kind === "app" && opts.wrap !== false) {
      if (!fs.existsSync(output)) {
        if (opts.spawnSync) continue;
        return { ok: false, status: 1, results: results, missing: output };
      }
      wrapMacApp({
        dist: dist,
        appName: spec.appName,
        displayName: spec.displayName,
        bundleId: spec.bundleId,
        binary: output,
      });
      if (!isMachO(output)) {
        return { ok: false, status: 1, results: results, reason: "not-macho", output: output };
      }
      const signed = adhocSign(output, {
        ldid: ldid,
        spawnSync: opts.spawnSync,
        stdio: opts.stdio,
      });
      packed.signStatus = signed.status;
      if (signed.status !== 0 || !hasAdHocSignature(output)) {
        return { ok: false, status: signed.status || 1, results: results, reason: "not-signed", output: output };
      }
      const zipped = zipAppBundle(paths.appDir, spec.zip, {
        spawnSync: opts.spawnSync,
        stdio: opts.stdio,
      });
      packed.zipStatus = zipped.status;
      if (zipped.status !== 0) {
        return { ok: false, status: zipped.status || 1, results: results };
      }
    }
  }

  const first = results[0] || {};
  return {
    ok: true,
    status: 0,
    results: results,
    args: first.args,
    exe: first.exe,
    target: first.target,
  };
}

function printPacked(result) {
  (result.results || []).forEach(function (item) {
    if (item.kind === "app" && item.zip && fs.existsSync(item.zip)) {
      const bytes = fs.statSync(item.zip).size;
      process.stdout.write("Wrote " + item.zip + " (" + bytes + " bytes) for " + item.target + "\n");
      if (item.appDir) {
        const host = path.join(item.appDir, "Contents", "MacOS", HOUSE_BINARY_NAME);
        const launcher = path.join(item.appDir, "Contents", "MacOS", EXECUTABLE_NAME);
        if (fs.existsSync(launcher)) {
          process.stdout.write("  Launcher: " + launcher + "\n");
        }
        if (isMachO(host)) {
          process.stdout.write(
            "  Mach-O host: " + host + (hasAdHocSignature(host) ? " (ad-hoc signed)\n" : "\n")
          );
        }
      }
      return;
    }
    if (item.exe && fs.existsSync(item.exe)) {
      const bytes = fs.statSync(item.exe).size;
      process.stdout.write("Wrote " + item.exe + " (" + bytes + " bytes) for " + item.target + "\n");
    }
  });
}

if (require.main === module) {
  const result = pack({ only: parseOnly() });
  if (!result.ok) {
    process.stderr.write("Failed to pack Survey Night desktop hosts\n");
    if (result.reason === "not-macho") {
      process.stderr.write("Packed Mac file is not a Mach-O binary: " + result.output + "\n");
    }
    if (result.reason === "not-signed") {
      process.stderr.write("Packed Mac file is missing an ad-hoc signature: " + result.output + "\n");
    }
    process.exit(result.status || 1);
  }
  printPacked(result);
}

module.exports = {
  pack,
  packBinary,
  wrapMacApp,
  zipAppBundle,
  isMachO,
  hasAdHocSignature,
  ensureLdid,
  adhocSign,
  infoPlist,
  appPaths,
  macLauncherScript,
  copyGameResources,
  parseOnly,
  EXE,
  DIST,
  TARGET,
  MAC_ARM_TARGET,
  MAC_X64_TARGET,
  MAC_APP_NAME,
  MAC_INTEL_APP_NAME,
  MAC_ZIP,
  MAC_INTEL_ZIP,
  EXECUTABLE_NAME,
  HOUSE_BINARY_NAME,
  SPECS,
};
