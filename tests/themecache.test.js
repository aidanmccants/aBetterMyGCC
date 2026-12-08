'use strict';
// src/theme-engine/runtime.js on a portal page: the theme saved on the last visit is painted
// at once, so the page is never hidden while the theme packs load. Only a first visit (nothing
// saved), or a saved theme that no longer fits (another light/dark mode or design), holds the first paint. Runs the scripts unchanged in a vm with a stand-in page.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = (f) => fs.readFileSync(path.join(__dirname, '..', 'src', 'theme-engine', f), 'utf8');
const BAKED = src('default-theme.js');
const RUNTIME = src('runtime.js');

function page(storage = {}, systemDark = false) {
  const props = new Map(), attrs = new Set(), head = [];
  let packsReply = null;
  const root = {
    dataset: {},
    style: {
      setProperty: (k, v) => props.set(k, v),
      removeProperty: (k) => props.delete(k),
      set colorScheme(v) { props.set('color-scheme', v); },
    },
    toggleAttribute: (a, on) => (on ? attrs.add(a) : attrs.delete(a)),
    removeAttribute: (a) => attrs.delete(a),
  };
  const document = {
    documentElement: root,
    hidden: false,
    head: { appendChild: (el) => { head.push(el); el.remove = () => head.splice(head.indexOf(el), 1); } },
    createElement: () => ({ textContent: '' }),
    addEventListener() {},
  };
  const localStorage = {
    getItem: (k) => (k in storage ? storage[k] : null),
    setItem: (k, v) => { storage[k] = String(v); },
  };
  const chrome = {
    runtime: {
      lastError: null,
      getManifest: () => ({ version: '9.9.9' }),
      sendMessage: (msg, cb) => { packsReply = cb; },
    },
    // chrome.storage holds the same settings as the page's copy (content.js keeps them in step)
    storage: { local: { get: (k, cb) => cb({ settings: JSON.parse(storage['gccx-settings'] || '{}') }) }, onChanged: { addListener() {} } },
  };
  const ctx = {
    document, localStorage, chrome, location: new URL('https://my.gcc.edu/ICS/'),
    matchMedia: (q) => ({ matches: /dark/.test(q) && systemDark, addEventListener() {} }),
    setTimeout: () => 0, setInterval: () => 0,
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    dispatchEvent() {}, Intl, JSON, console, atob,
    CSS: { supports: () => true },
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(BAKED, ctx);
  vm.runInContext(RUNTIME, ctx);
  return {
    props, attrs, head, root, storage,
    hidden: () => head.some((el) => /visibility:hidden/.test(el.textContent)),
    packsLoad: (packs = []) => packsReply({ packs }),
    apply: (settings) => ctx.GCCXThemes.apply(settings),
  };
}

test('first visit: the page is held until the packs load, then the theme is saved', () => {
  const p = page({ 'gccx-settings': '{}' });
  assert.equal(p.hidden(), true);
  p.packsLoad();
  assert.equal(p.hidden(), false);
  assert.equal(p.root.dataset.gccxTheme, 'gcc');
  const saved = JSON.parse(p.storage['gccx-theme-last']);
  assert.equal(saved.id, 'gcc');
  assert.equal(saved.values['--x-accent'], p.props.get('--x-accent'));
  assert.equal(p.storage['gccx-theme-last-key'], 'gcc|light|true||9.9.9');
});

test('later visits paint the saved theme at once and never hide the page', () => {
  const saved = { id: 'winter', mode: 'dark', allowMotion: true, values: { '--x-accent': '#123456' } };
  const p = page({ 'gccx-settings': '{"theme":"dark"}', 'gccx-theme-last': JSON.stringify(saved) });
  assert.equal(p.hidden(), false);
  assert.equal(p.root.dataset.gccxTheme, 'winter');
  assert.equal(p.root.dataset.gccxThemeMode, 'dark');
  // the stored settings (read before the packs) must not repaint the default theme over it
  assert.equal(p.props.get('--x-accent'), '#123456');
  p.packsLoad();
  assert.equal(p.root.dataset.gccxTheme, 'gcc');
  assert.notEqual(p.props.get('--x-accent'), '#123456');
  assert.equal(JSON.parse(p.storage['gccx-theme-last']).id, 'gcc');
});

test('the saved theme is rewritten only when the theme, mode, motion, design or version changes', () => {
  const p = page({ 'gccx-settings': '{}', 'gccx-theme-last-key': 'gcc|light|true||9.9.9', 'gccx-theme-last': JSON.stringify({ id: 'gcc', mode: 'light', allowMotion: true, values: { '--x-accent': '#a60000' } }) });
  p.storage['gccx-theme-last'] = 'unchanged';
  p.packsLoad();
  assert.equal(p.storage['gccx-theme-last'], 'unchanged');
});

test('a broken saved theme falls back to holding the page', () => {
  const p = page({ 'gccx-settings': '{}', 'gccx-theme-last': '{not json' });
  assert.equal(p.hidden(), true);
});

test('nothing is painted or held when the extension is off', () => {
  const p = page({ 'gccx-settings': '{"enabled":false}', 'gccx-theme-last': JSON.stringify({ id: 'winter', mode: 'dark', values: {} }) });
  assert.equal(p.hidden(), false);
  assert.notEqual(p.root.dataset.gccxTheme, 'winter');
});

test('a pack whose artwork fails its check is dropped when it would be shown', () => {
  const bad = 'url("data:image/gif;base64,AAAA")'; // not a GIF
  const pack = { schemaVersion: 1, id: 'broken', name: 'Broken', type: 'holiday', holiday: { start: '01-01', end: '12-31' },
    light: { '--x-header-art': bad }, dark: { '--x-header-art': bad } };
  const p = page({ 'gccx-settings': '{}' });
  const warn = console.warn; console.warn = () => {};
  try { p.packsLoad([pack]); } finally { console.warn = warn; }
  assert.equal(p.root.dataset.gccxTheme, 'gcc');
  assert.notEqual(p.props.get('--x-header-art'), bad);
});

test('a saved theme in the other light/dark mode is not painted: the page is held instead', () => {
  const saved = { id: 'winter', mode: 'dark', allowMotion: true, values: { '--x-accent': '#123456' } };
  const light = page({ 'gccx-settings': '{"theme":"light"}', 'gccx-theme-last': JSON.stringify(saved) });
  assert.equal(light.hidden(), true);
  assert.notEqual(light.root.dataset.gccxTheme, 'winter');
  // auto follows the system: dark now, so the dark copy fits
  const auto = page({ 'gccx-settings': '{}', 'gccx-theme-last': JSON.stringify(saved) }, true);
  assert.equal(auto.hidden(), false);
  assert.equal(auto.root.dataset.gccxTheme, 'winter');
});

test('a saved theme for another chosen design is not painted', () => {
  const saved = { id: 'gcc', mode: 'light', allowMotion: true, design: 'gcc', values: { '--x-accent': '#a60000' } };
  const p = page({ 'gccx-settings': '{"designTheme":"girlypop"}', 'gccx-theme-last': JSON.stringify(saved) });
  assert.equal(p.hidden(), true);
});

test('the mode changes before the packs load: GCC colours in the new mode, not the saved theme', () => {
  const saved = { id: 'winter', mode: 'light', allowMotion: true, values: { '--x-accent': '#123456' } };
  const p = page({ 'gccx-settings': '{}', 'gccx-theme-last': JSON.stringify(saved) });
  assert.equal(p.root.dataset.gccxTheme, 'winter');
  p.apply({ theme: 'light' }); // same mode: the saved theme stays
  assert.equal(p.props.get('--x-accent'), '#123456');
  p.apply({ theme: 'dark' });
  assert.equal(p.root.dataset.gccxTheme, 'gcc');
  assert.equal(p.root.dataset.gccxThemeMode, 'dark');
  assert.notEqual(p.props.get('--x-accent'), '#123456');
});
