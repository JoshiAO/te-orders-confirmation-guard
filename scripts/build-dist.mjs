import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import * as esbuild from "esbuild";
import JavaScriptObfuscator from "javascript-obfuscator";

const ROOT = path.resolve(import.meta.dirname, "..");
const LOCAL_CONFIG_PATH = path.join(ROOT, "config.local.json");
const DIST_DIR = path.join(ROOT, "dist");

const OBFUSCATE = process.argv.includes("--obfuscate");
const UNPACKED_DIR = path.join(DIST_DIR, OBFUSCATE ? "unpacked-private" : "unpacked");

function fail(msg) {
  console.error(`\n[BUILD ERROR] ${msg}\n`);
  process.exit(1);
}

if (!fs.existsSync(LOCAL_CONFIG_PATH)) {
  fail(
    "Missing config.local.json. Copy config.example.json to config.local.json and fill in your Firebase credentials."
  );
}

const localCfg = JSON.parse(fs.readFileSync(LOCAL_CONFIG_PATH, "utf8"));
const requiredKeys = ["projectId", "apiKey", "projectName", "collection", "contactUrl"];
for (const k of requiredKeys) {
  const val = String(localCfg[k] ?? "").trim();
  if (!val || val.startsWith("your-firebase-")) {
    fail(`Invalid or placeholder value for "${k}" in config.local.json.`);
  }
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
const version = manifest.version || "1.0.0";

// Encode minimal runtime config with a fresh per-build salt
const minimalRuntime = {
  projectId: localCfg.projectId.trim(),
  apiKey: localCfg.apiKey.trim(),
  projectName: localCfg.projectName.trim(),
  collection: localCfg.collection.trim(),
  contactUrl: localCfg.contactUrl.trim()
};

const salt = crypto.randomBytes(24).toString("hex");
const plainBytes = Buffer.from(JSON.stringify(minimalRuntime), "utf8");
const encodedBytes = Buffer.alloc(plainBytes.length);
for (let i = 0; i < plainBytes.length; i++) {
  encodedBytes[i] = plainBytes[i] ^ salt.charCodeAt(i % salt.length);
}
const payloadB64 = encodedBytes.toString("base64");

// esbuild plugin: injects encoded runtime config into src/config.js in memory
const injectRuntimeConfigPlugin = {
  name: "inject-runtime-config",
  setup(build) {
    const configAbsPath = path.join(ROOT, "src", "config.js");
    build.onLoad({ filter: /config\.js$/ }, (args) => {
      if (path.resolve(args.path) !== configAbsPath) return null;
      let src = fs.readFileSync(configAbsPath, "utf8");
      if (
        !src.includes("__TEOCG_RUNTIME_PAYLOAD__") ||
        !src.includes("__TEOCG_RUNTIME_SALT__")
      ) {
        fail("src/config.js is missing build placeholders.");
      }
      src = src
        .replace("__TEOCG_RUNTIME_PAYLOAD__", payloadB64)
        .replace("__TEOCG_RUNTIME_SALT__", salt);
      return { contents: src, loader: "js" };
    });
  }
};

// Clean output directory
fs.rmSync(UNPACKED_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(UNPACKED_DIR, "icons"), { recursive: true });
fs.mkdirSync(path.join(UNPACKED_DIR, "lib"), { recursive: true });
fs.mkdirSync(path.join(UNPACKED_DIR, "src"), { recursive: true });

// Copy static runtime assets only
const staticFiles = [
  "manifest.json",
  "icons/icon16.png",
  "icons/icon48.png",
  "icons/icon128.png",
  "lib/xlsx.full.min.js",
  "src/popup.html"
];

for (const rel of staticFiles) {
  const src = path.join(ROOT, rel);
  const dst = path.join(UNPACKED_DIR, rel);
  if (!fs.existsSync(src)) fail(`Missing required file: ${rel}`);
  fs.copyFileSync(src, dst);
}

// Bundle & minify JS + CSS via esbuild
const buildTargets = [
  {
    entry: "src/background.js",
    out: "src/background.js",
    format: "esm",
    flattenControlFlow: true
  },
  {
    entry: "src/popup.js",
    out: "src/popup.js",
    format: "esm",
    flattenControlFlow: true
  },
  {
    entry: "src/content.js",
    out: "src/content.js",
    format: "iife",
    flattenControlFlow: true
  }
];

for (const target of buildTargets) {
  const outPath = path.join(UNPACKED_DIR, target.out);
  await esbuild.build({
    entryPoints: [path.join(ROOT, target.entry)],
    outfile: outPath,
    bundle: true,
    minify: true,
    legalComments: "none",
    format: target.format,
    target: ["chrome102"],
    plugins: [injectRuntimeConfigPlugin]
  });

  if (OBFUSCATE) {
    const bundledCode = fs.readFileSync(outPath, "utf8");
    const obfuscated = JavaScriptObfuscator.obfuscate(bundledCode, {
      target: "browser",
      compact: true,
      controlFlowFlattening: target.flattenControlFlow,
      controlFlowFlatteningThreshold: 0.35,
      deadCodeInjection: false,
      debugProtection: false,
      disableConsoleOutput: false,
      identifierNamesGenerator: "hexadecimal",
      ignoreImports: true,
      renameGlobals: false,
      renameProperties: false,
      selfDefending: false,
      simplify: true,
      splitStrings: true,
      splitStringsChunkLength: 10,
      stringArray: true,
      stringArrayCallsTransform: true,
      stringArrayEncoding: ["rc4"],
      stringArrayRotate: true,
      stringArrayShuffle: true,
      stringArrayThreshold: 0.85,
      transformObjectKeys: false,
      unicodeEscapeSequence: false
    }).getObfuscatedCode();

    // Strict MV3 CSP sanity check: reject if obfuscator ever emitted eval/Function
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(obfuscated)) {
      fail(`Obfuscated ${target.out} contains forbidden eval/Function call (MV3 CSP violation).`);
    }

    fs.writeFileSync(outPath, obfuscated, "utf8");
  }
}

// Minify popup.css via esbuild
await esbuild.build({
  entryPoints: [path.join(ROOT, "src/popup.css")],
  outfile: path.join(UNPACKED_DIR, "src/popup.css"),
  bundle: true,
  minify: true,
  target: ["chrome102"]
});

// Zip archive
const zipName = OBFUSCATE
  ? `TE-Orders-Confirmation-Guard-v${version}-private.zip`
  : `TE-Orders-Confirmation-Guard-v${version}.zip`;
const zipPath = path.join(DIST_DIR, zipName);
if (fs.existsSync(zipPath)) {
  fs.rmSync(zipPath, { force: true });
}

if (process.platform === "win32") {
  execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `Compress-Archive -Path '${UNPACKED_DIR}\\*' -DestinationPath '${zipPath}' -CompressionLevel Optimal -Force`
    ],
    { stdio: "inherit" }
  );
} else {
  execFileSync("zip", ["-rq", zipPath, "."], { cwd: UNPACKED_DIR, stdio: "inherit" });
}

const zipSizeKb = (fs.statSync(zipPath).size / 1024).toFixed(1);
console.log(`\n[BUILD OK] ${OBFUSCATE ? "Private (obfuscated)" : "Standard (bundled + minified)"} package ready:`);
console.log(`  Unpacked folder : ${UNPACKED_DIR}`);
console.log(`  Zip archive     : ${zipPath} (${zipSizeKb} KB)`);
