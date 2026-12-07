'use strict';
// The Firefox build (node scripts/pack.js --firefox) rewrites manifest.json. These check the
// rewrite against the real manifest and background worker, so they fail if either drifts.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { firefoxManifest, workerImports, zipName, GECKO_ID } = require('../scripts/pack.js');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const ff = firefoxManifest(manifest, read);

test('background becomes an event page: the worker\'s importScripts files, then the worker', () => {
  const sw = manifest.background.service_worker;
  assert.equal(ff.background.service_worker, undefined);
  assert.deepEqual(ff.background.scripts, [...workerImports(sw, read(sw)), sw]);
  assert.ok(ff.background.scripts.length > 1, 'expected importScripts files');
  for (const f of ff.background.scripts) assert.ok(fs.existsSync(path.join(root, f)), `${f} exists`);
});

test('the worker only calls importScripts where it exists', () => {
  assert.match(read(manifest.background.service_worker), /typeof importScripts === 'function'\) importScripts\(/);
});

test('gecko settings are present and the rest of the manifest is unchanged', () => {
  assert.equal(ff.browser_specific_settings.gecko.id, GECKO_ID);
  // Compare online's data types are optional: Firefox asks first (src/compare/consent.html).
  const W = require('../src/wrapped-stats.js');
  assert.deepEqual(ff.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'], optional: W.COMPARE_DATA });
  assert.equal(ff.browser_specific_settings.gecko_android.strict_min_version, '142.0');
  // the consent page asks for exactly the manifest's optional types
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src/compare/consent.js'), 'utf8');
  assert.deepEqual(JSON.parse(/const DATA = (\[[^\]]*\])/.exec(page)[1].replace(/'/g, '"')), W.COMPARE_DATA);
  const { background: _a, browser_specific_settings: _b, ...rest } = ff;
  const { background: _c, ...orig } = manifest;
  assert.deepEqual(rest, orig);
  assert.equal(manifest.browser_specific_settings, undefined, 'the source manifest is not modified');
});

test('zip names', () => {
  assert.equal(zipName('1.2.3'), 'abettermygcc-1.2.3.zip');
  assert.equal(zipName('1.2.3', 'firefox'), 'abettermygcc-1.2.3-firefox.zip');
});
