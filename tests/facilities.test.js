'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers.js');

const X = load('lib.js');

// src/facilities.js assigns window.GCCXFacilities; run it unchanged against a stand-in window.
const fakeWindow = {};
new Function('window', fs.readFileSync(path.join(__dirname, '..', 'src', 'facilities.js'), 'utf8'))(fakeWindow);
const BUILDINGS = fakeWindow.GCCXFacilities.buildings;
const byName = (n) => BUILDINGS.find((b) => b.name === n);

// December: Eastern Standard Time, UTC-5. Wednesday 2 December 2026.
const at = (iso) => new Date(iso);
const WED_NOON = at('2026-12-02T17:00:00Z'); // 12:00 PM
const WED_8PM = at('2026-12-03T01:00:00Z'); // 8:00 PM
const WED_1150PM = at('2026-12-03T04:50:00Z'); // 11:50 PM
const THU_1230AM = at('2026-12-03T05:30:00Z'); // 12:30 AM Thursday
const THU_3AM = at('2026-12-03T08:00:00Z'); // 3:00 AM Thursday

// Public 8 AM-5 PM, keycard 5 PM-11 PM, every day.
const every = (r) => Array(7).fill(r);
const SAMPLE = { name: 'Sample Hall', hours: every([480, 1020]), keycard: every([1020, 1380]) };

test('facilityStatus: regular hours are open with no keycard', () => {
  const f = X.facilityStatus(SAMPLE, WED_NOON);
  assert.equal(f.open, true);
  assert.equal(f.keycard, false);
  assert.equal(f.text, 'until 5 PM');
});

test('facilityStatus: a keycard-only period is open for students, with keycard: true', () => {
  const f = X.facilityStatus(SAMPLE, WED_8PM);
  assert.equal(f.open, true);
  assert.equal(f.keycard, true);
  assert.equal(f.text, 'until 11 PM');
  assert.deepEqual(f.pub, { open: false, text: 'opens tomorrow 8 AM' }); // public hours alone still read closed
});

test('facilityStatus: outside both public and keycard hours is closed', () => {
  const f = X.facilityStatus(SAMPLE, WED_1150PM);
  assert.equal(f.open, false);
  assert.equal(f.keycard, false);
  assert.equal(f.text, 'opens tomorrow 8 AM');
});

test('facilityStatus: no keycard schedule, always-open, and nothing to read', () => {
  const plain = { hours: every([480, 1020]) };
  assert.deepEqual(X.facilityStatus(plain, WED_NOON), { open: true, keycard: false, text: 'until 5 PM', pub: { open: true, text: 'until 5 PM' }, card: null });
  assert.equal(X.facilityStatus(plain, WED_8PM).open, false);
  assert.equal(X.facilityStatus({ always: true }, WED_1150PM).open, true);
  assert.equal(X.facilityStatus({ name: 'Harbison Chapel' }, WED_NOON), null);
});

test('buildingStatus keeps its shape for one schedule', () => {
  assert.deepEqual(X.buildingStatus(SAMPLE, WED_NOON), { open: true, text: 'until 5 PM' });
  assert.deepEqual(X.buildingStatus(SAMPLE, WED_8PM), { open: false, text: 'opens tomorrow 8 AM' });
});

test('published data: Buhl Library on a Wednesday', () => {
  const lib = byName('Buhl Library');
  assert.ok(lib && lib.keycard, 'Buhl Library has keycard hours');
  assert.deepEqual([X.facilityStatus(lib, WED_NOON).open, X.facilityStatus(lib, WED_NOON).keycard], [true, false]);
  assert.deepEqual([X.facilityStatus(lib, WED_8PM).open, X.facilityStatus(lib, WED_8PM).keycard], [true, true]);
  assert.deepEqual([X.facilityStatus(lib, THU_3AM).open, X.facilityStatus(lib, THU_3AM).keycard], [false, false]);
});

test('published data: SHAL keycard hours past midnight stay open (keycard) until 1 AM', () => {
  const f = X.facilityStatus(byName('Staley Hall of Arts and Letters (SHAL)'), THU_1230AM);
  assert.equal(f.open, true);
  assert.equal(f.keycard, true);
  assert.equal(f.text, 'until 1 AM');
});

test('published data: every facility gives a status or null without throwing', () => {
  assert.equal(BUILDINGS.length, 35);
  for (const b of BUILDINGS) for (const d of [WED_NOON, WED_8PM, THU_3AM]) {
    const f = X.facilityStatus(b, d);
    if (f) assert.equal(typeof f.open, 'boolean', b.name);
    if (f && f.keycard) assert.equal(f.open, true, `${b.name}: keycard implies open`);
  }
});
