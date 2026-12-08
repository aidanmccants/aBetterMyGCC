'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.js');

const X = load('lib.js', 'machines.js');
const M = X.machines;
const EVENTS = ['START', 'DONE', 'PAUSE'];
const EXPECT = {
  none: { START: 'running' },
  running: { DONE: 'built', PAUSE: 'paused' },
  paused: { START: 'running' },
  built: { START: 'running' },
};

test('page index table is exactly the expected one', () => {
  assert.deepEqual(M.pageIndex, EXPECT);
});

test('every page index state takes its allowed moves and refuses every other event', () => {
  for (const [state, moves] of Object.entries(M.pageIndex)) for (const ev of EVENTS) {
    const m = X.machine('page index', { initial: state, states: M.pageIndex });
    assert.equal(m.send(ev), !!moves[ev], `${state} + ${ev}`);
    assert.equal(m.state, moves[ev] || state);
  }
});

test('slowPage: My Info and course pages are slow, everything else is not', () => {
  const O = 'https://my.gcc.edu';
  for (const u of ['/ICS/My_Info/', '/ICS/My_Info/Student.jnz?portlet=Universal_Portlet', O + '/ics/my_info', '/ICS/Academics/COMP/COMP_222/2026_10-COMP_222-B/']) {
    assert.equal(X.slowPage(u), true, u);
  }
  for (const u of ['/ICS/', '/ICS/Academics/', '/ICS/Academics/Home.jnz?portlet=Student_Schedule', '/ICS/Campus_Life/', '/ICS/My_Information/', 'not a url %%']) {
    assert.equal(X.slowPage(u), false, u);
  }
});

// myGCC answers one request per student at a time, so a read the student did not ask for makes
// their next page wait. Every read goes through GCCX.readPage, which logs it with the reason.
test('no extension script fetches myGCC except through readPage', () => {
  const dir = path.join(__dirname, '..', 'src');
  const offenders = [];
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    src.split('\n').forEach((line, i) => {
      if (!/\bfetch\(/.test(line)) return;
      if (f === 'lib.js' && /async function readPage|await fetch\(url, \{ credentials/.test(line)) return; // readPage itself
      // the service worker (background.js, ai.js) talks to Nutrislice and AI services, devreload.js to the
      // extension's own files; neither carries myGCC cookies
      if (['background.js', 'ai.js', 'devreload.js'].includes(f)) return;
      if (/credentials: 'omit'/.test(line)) return; // no cookies: not a myGCC request (Wrapped's font files)
      offenders.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(offenders, []);
});
