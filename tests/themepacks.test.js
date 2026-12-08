'use strict';
// src/theme-engine/loader.js, the background worker's side of the theme engine, run unchanged in a
// vm with fetch reading the repository's own files. A load without errors is kept for the worker's
// life; a load with errors is read again on the next request (see the comment in loader.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const LOADER = fs.readFileSync(path.join(ROOT, 'src', 'theme-engine', 'loader.js'), 'utf8');

function worker(override = {}) {
  let reads = 0;
  const fetch = async (url) => {
    const rel = url.replace('chrome-extension://test/', '');
    if (rel === 'themes/index.json') reads++;
    if (rel in override) {
      const v = override[rel];
      if (v instanceof Error) throw v;
      if (v === null) return { ok: false };
    }
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) return { ok: false };
    const buf = fs.readFileSync(file);
    return {
      ok: true,
      json: async () => JSON.parse(buf.toString('utf8')),
      text: async () => buf.toString('utf8'),
      arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    };
  };
  const ctx = {
    fetch, btoa, console: { warn() {}, log: console.log },
    chrome: { runtime: { getURL: (p) => 'chrome-extension://test/' + p, onMessage: { addListener() {} } } },
  };
  vm.createContext(ctx);
  vm.runInContext(LOADER, ctx);
  return { load: () => ctx.gccxLoadThemes(), reads: () => reads, override };
}

test('every pack in themes/index.json loads without errors', async () => {
  const w = worker();
  const { packs, errors } = await w.load();
  assert.equal(errors.length, 0, [...errors].join('; '));
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'themes', 'index.json'), 'utf8'));
  assert.deepEqual([...packs.map((p) => p.id)].sort(), [...index.themes].sort());
  // assets are inlined, so no pack still points at a file
  for (const p of packs) for (const mode of ['light', 'dark']) {
    for (const v of Object.values(p[mode] || {})) assert.ok(!String(v).startsWith('asset:'), `${p.id} ${mode} still has ${v}`);
  }
});

test('a load without errors is kept: later requests do not read the files again', async () => {
  const w = worker();
  await w.load(); // the load the worker starts when it wakes
  await w.load();
  await w.load();
  assert.equal(w.reads(), 1);
});

test('a load with errors is not kept: the next request reads the files again and can succeed', async () => {
  const w = worker({ 'themes/christmas-pixels/christmas-header.gif': new Error('Failed to fetch') });
  const first = await w.load();
  assert.equal(first.errors.length, 1);
  assert.ok(!first.packs.some((p) => p.id === 'christmas-pixels'));
  delete w.override['themes/christmas-pixels/christmas-header.gif']; // the file is readable again
  const second = await w.load();
  assert.equal(second.errors.length, 0, [...second.errors].join('; '));
  assert.ok(second.packs.some((p) => p.id === 'christmas-pixels'));
  assert.equal(w.reads(), 2);
});

test('an unreadable themes/index.json counts as an error, so it is read again', async () => {
  const w = worker({ 'themes/index.json': new Error('Failed to fetch') });
  const first = await w.load();
  assert.equal(first.errors.length, 1);
  assert.equal(first.packs.length, 0);
  delete w.override['themes/index.json'];
  const second = await w.load();
  assert.equal(second.errors.length, 0, [...second.errors].join('; '));
  assert.ok(second.packs.length > 0);
});
