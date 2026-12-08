'use strict';
// A :has() on an ancestor in a content-script stylesheet (`A:has(x) B`) makes Chrome recheck large
// parts of every myGCC page whenever an element is inserted; on My Info it added about a second
// of style work while the page loaded. The stylesheets use gxh- classes set by GCCX.mark()
// (src/lib.js) instead. A :has() on the element being styled itself is fine.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const cssFiles = [...new Set(manifest.content_scripts.flatMap((c) => c.css || []))];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// every selector of every rule, at-rule wrappers ignored
function selectors(css) {
  const out = [];
  const re = /([^{}@;]+)\{/g;
  let m;
  while ((m = re.exec(css))) {
    const sel = m[1].trim();
    if (!sel || /^(from|to|\d+%)/.test(sel)) continue;
    out.push(...sel.split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean));
  }
  return out;
}

// Split a selector into its compounds (combinators at parenthesis depth 0) and report whether any
// compound but the last (the element being styled) contains :has(), even inside :not() or :is().
function hasOnAncestor(sel) {
  const compounds = [];
  let depth = 0, cur = '';
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    if (depth === 0 && /[\s>+~]/.test(c)) { if (cur) compounds.push(cur); cur = ''; continue; }
    cur += c;
  }
  if (cur) compounds.push(cur);
  return compounds.slice(0, -1).some((c) => c.includes(':has('));
}

test('no content-script stylesheet puts :has() on an ancestor', () => {
  const found = [];
  for (const f of cssFiles) for (const s of selectors(read(f))) if (hasOnAncestor(s)) found.push(`${f}: ${s}`);
  assert.deepEqual(found, []);
});

test('the check catches an ancestor :has() and allows one on the styled element', () => {
  assert.equal(hasOnAncestor('html.gccx div:has(> .row) .x'), true);
  assert.equal(hasOnAncestor('html.gccx .a:has(.b) > span'), true);
  assert.equal(hasOnAncestor('html.gccx .a:has(.b) + .c'), true);
  assert.equal(hasOnAncestor('html.gccx .row:has(> .x)'), false);
  assert.equal(hasOnAncestor('html.gccx .row:has(> .x)::before'), false);
  assert.equal(hasOnAncestor('html.gccx td:has(span:not(:empty)):has(+ td:not(:empty))::after'), false);
  assert.equal(hasOnAncestor('html.gccx .a:not(:has(b)) .c'), true); // inside :not() still counts
  assert.equal(hasOnAncestor('html.gccx .a > .b:not(:has(b, c))'), false);
});

test('every gxh- class in the stylesheets is set by GCCX.mark()', () => {
  const lib = fs.readFileSync(path.join(ROOT, 'src', 'lib.js'), 'utf8');
  const marked = new Set([...lib.matchAll(/\['(gxh-[\w-]+)',/g)].map((m) => m[1]));
  const used = new Set();
  for (const f of cssFiles) for (const m of read(f).matchAll(/\.(gxh-[\w-]+)/g)) used.add(m[1]);
  assert.ok(used.size > 0);
  for (const c of used) assert.ok(marked.has(c), `${c} is used in CSS but not set by GCCX.mark()`);
});
