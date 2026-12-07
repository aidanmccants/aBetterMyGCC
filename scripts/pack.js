#!/usr/bin/env node
// Builds the extension zip: dist/abettermygcc-<version>.zip, with only the files the
// extension loads. Node built-ins plus the system `zip` command.
//
//   node scripts/pack.js            build the zip for the version in manifest.json
//   node scripts/pack.js --list     print the files that would go in, write nothing
//   node scripts/pack.js --firefox  build dist/abettermygcc-<version>-firefox.zip instead
//
// The Firefox build is the same files with a rewritten manifest.json (firefoxManifest()):
// Firefox runs MV3 backgrounds as event pages from background.scripts, not as a service
// worker, and AMO needs browser_specific_settings.gecko. Nothing else changes.
//
// Used by scripts/release.js and .github/workflows/release.yml.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

// What the extension needs at runtime. demo/ is included because Settings > Help opens
// demo/index.html; themes/ is read by src/theme-engine/loader.js.
const INCLUDE = ['manifest.json', 'src', 'options', 'popup', 'logs', 'icons', 'themes', 'demo'];
// Notes for developers inside those folders (e.g. demo/HANDOFF.md) stay out.
const EXCLUDE = [/\.md$/i];
const LINK_KEY = 'link-key.json';

// The add-on's permanent ID on addons.mozilla.org. Never change it after the first
// signed upload: Firefox treats a new ID as a different add-on.
const GECKO_ID = 'dev@aidanmccants.com';
// 140 is the ESR that first understands data_collection_permissions on desktop; Firefox for
// Android first understands it in 142.
const GECKO_MIN_VERSION = '140.0';
const GECKO_ANDROID_MIN_VERSION = '142.0';
const { COMPARE_DATA } = require('../src/wrapped-stats.js');

function zipName(version, target) { return `abettermygcc-${version}${target === 'firefox' ? '-firefox' : ''}.zip`; }

// Files a background service worker pulls in with importScripts(), as paths from the root.
function workerImports(workerPath, src) {
  const dir = path.posix.dirname(workerPath);
  const out = [];
  for (const m of src.matchAll(/importScripts\(([^)]*)\)/g)) {
    for (const s of m[1].matchAll(/['"]([^'"]+)['"]/g)) out.push(path.posix.join(dir, s[1]));
  }
  return out;
}

// manifest.json for Firefox, from the Chrome one. readFile(path) returns a file's text.
function firefoxManifest(manifest, readFile) {
  const m = JSON.parse(JSON.stringify(manifest));
  const sw = m.background && m.background.service_worker;
  if (sw) {
    // Event page: load the worker's importScripts() files first, in order, then the worker
    // (which skips importScripts when it isn't defined).
    m.background = { scripts: [...workerImports(sw, readFile(sw)), sw] };
  }
  m.browser_specific_settings = {
    gecko: {
      id: GECKO_ID,
      strict_min_version: GECKO_MIN_VERSION,
      // Nothing is required. AI requests go only to the provider the user picks, with the
      // user's own key. Compare online sends the Wrapped record to the developer's site
      // (gccwrapped.mccants.link), so its data types are optional: Firefox asks first
      // (src/compare/consent.html).
      data_collection_permissions: { required: ['none'], optional: COMPARE_DATA },
    },
    gecko_android: { strict_min_version: GECKO_ANDROID_MIN_VERSION },
  };
  return m;
}

// Tracked files only, so stray local files never ship.
function packFiles() {
  const r = spawnSync('git', ['ls-files', '-z', '--', ...INCLUDE], { cwd: ROOT, encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    throw new Error(`git ls-files failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  const files = r.stdout.split('\0').filter(Boolean).filter((f) => !EXCLUDE.some((re) => re.test(f))).sort();
  if (!files.includes('manifest.json')) throw new Error('manifest.json is not tracked by git');
  // The Compare online signing key: never committed (.gitignore), added to the zip when present.
  if (fs.existsSync(path.join(ROOT, LINK_KEY))) files.push(LINK_KEY);
  else console.warn(`pack: ${LINK_KEY} not found, so Compare online will say "Not available in this build". See docs/WRAPPED_RECORD.md.`);
  const gone = files.filter((f) => !fs.existsSync(path.join(ROOT, f)));
  if (gone.length) throw new Error(`tracked files missing from the working tree: ${gone.join(', ')}`);
  return files;
}

function hasZip() {
  const r = spawnSync('zip', ['-v'], { stdio: 'ignore' });
  return !r.error && r.status === 0;
}

// Writes dist/abettermygcc-<version>[-firefox].zip and returns its path.
function pack(version, target = 'chrome') {
  if (!hasZip()) {
    throw new Error('the `zip` command was not found. Install it (e.g. `apt-get install zip`, `brew install zip`) and try again.');
  }
  const files = packFiles();
  const dist = path.join(ROOT, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  const out = path.join(dist, zipName(version, target));
  fs.rmSync(out, { force: true }); // zip adds to an existing archive otherwise
  const zip = (args, input) => {
    const r = spawnSync('zip', args, { cwd: ROOT, input, encoding: 'utf8' });
    if (r.error || r.status !== 0) throw new Error(`zip failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  };
  const names = target === 'firefox' ? files.filter((f) => f !== 'manifest.json') : files;
  // -X: no extra file attributes; -D: no directory entries; -@: names from stdin.
  zip(['-q', '-X', '-D', out, '-@'], names.join('\n') + '\n');
  if (target === 'firefox') {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
    const ff = firefoxManifest(manifest, (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'));
    const tmp = fs.mkdtempSync(path.join(dist, '.firefox-'));
    try {
      fs.writeFileSync(path.join(tmp, 'manifest.json'), JSON.stringify(ff, null, 2) + '\n');
      zip(['-q', '-X', '-j', out, path.join(tmp, 'manifest.json')]); // -j: store it at the root
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  return { out, files };
}

function manifestVersion() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version;
}

module.exports = { pack, packFiles, zipName, hasZip, manifestVersion, firefoxManifest, workerImports, GECKO_ID };

if (require.main === module) {
  try {
    const unknown = process.argv.slice(2).filter((a) => !['--list', '--firefox'].includes(a));
    if (unknown.length) throw new Error(`unknown option ${unknown.join(', ')} (use --list and/or --firefox)`);
    const version = manifestVersion();
    const target = process.argv.includes('--firefox') ? 'firefox' : 'chrome';
    if (process.argv.includes('--list')) {
      const files = packFiles();
      for (const f of files) console.log(f);
      console.log(`\n${files.length} files would go in dist/${zipName(version, target)}`);
    } else {
      const { out, files } = pack(version, target);
      console.log(`Packed ${files.length} files into ${path.relative(ROOT, out)} (${fs.statSync(out).size} bytes)`);
    }
  } catch (e) {
    console.error(`pack: ${e.message}`);
    process.exit(1);
  }
}
