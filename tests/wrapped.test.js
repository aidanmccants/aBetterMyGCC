// GCC Wrapped stats (src/wrapped-stats.js): schedule math, buildings, walking, chapel, credits.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../src/wrapped-stats.js');

const term = { label: "FALL '26", start: '2026-08-31', end: '2026-09-11', breaks: [['2026-09-07', '2026-09-07']], asOf: '2026-09-11' };
const base = {
  student: { first: 'Sam' },
  term,
  classes: [
    { code: 'ECON 201 A', credits: 3, days: 'MWF', start: '08:00', end: '08:50', room: 'HAL 103' },
    { code: 'COMP 141 A', credits: 3, days: 'MWF', start: '09:00', end: '09:50', room: 'STEM 120' },
    { code: 'HUMA 202 C', credits: 3, days: 'TR', start: '13:00', end: '14:15', room: 'HAL 210' },
    { code: 'COMP 141 L', credits: 0, days: 'F', start: '13:00', end: '14:50', room: 'STEM 216' },
  ],
  chapel: { attended: 20, required: 16 },
  credits: { earned: 30, inProgress: 9, required: 128 },
};

test('counts meetings over teaching days, skipping weekends and breaks', () => {
  // Aug 31 - Sep 11 = 10 weekdays, minus Labor Day = 9 days: M W F x2 minus a Monday = 5 MWF days, 4 TR days.
  const s = W.compute(base);
  assert.equal(s.term.teachingDays, 9);
  assert.equal(s.hours.eightAMs, 5);
  assert.equal(s.hours.fridayPMs, 2);
  assert.equal(s.hours.meetings, 5 * 2 + 4 + 2);
  const mins = 5 * 100 + 4 * 75 + 2 * 110;
  assert.equal(s.hours.total, Math.round(mins / 60));
});

test('building shares add up to 100 and the top room is in the top building', () => {
  const s = W.compute(base);
  assert.equal(s.buildings.list.reduce((n, b) => n + b.pct, 0), 100);
  assert.ok(s.buildings.list[0].pct >= s.buildings.list[1].pct);
  assert.equal(W.building(s.buildings.topRoom), s.buildings.top);
  assert.equal(s.buildings.topRoom, 'HAL 210');                      // HUMA 202 meets there 4 x 75 min
  assert.deepEqual(s.buildings.topRoomClasses, ['HUMA 202']);
});

test('walking counts only back-to-back classes in different buildings', () => {
  const s = W.compute(base);
  // HAL -> STEM with a 10-minute gap on each of 5 MWF days.
  assert.equal(s.marathon.feet, 5 * W.distance('HAL', 'STEM'));
  assert.deepEqual(s.marathon.route.map((r) => r.code), ['HAL', 'STEM']);
  assert.equal(W.distance('STEM', 'HAL'), W.distance('HAL', 'STEM'));
});

test('a home hall adds walks to the first class, back from the last, and home for long gaps', () => {
  const d = W.distance;
  const day = { term, classes: [
    { code: 'ECON 201 A', credits: 3, days: 'M', start: '08:00', end: '08:50', room: 'HAL 103' },
    { code: 'COMP 141 A', credits: 3, days: 'M', start: '09:00', end: '09:50', room: 'STEM 120' },  // 10 min gap: straight there
    { code: 'HUMA 202 C', credits: 3, days: 'M', start: '13:00', end: '13:50', room: 'HOYT 120' },  // 190 min gap: home and back
  ] };
  const mondays = W.teachingDays(term).filter((x) => x.getDay() === 1).length;
  const plain = W.compute(day).marathon;
  assert.equal(plain.feet, mondays * d('HAL', 'STEM'));
  const home = W.compute({ ...day, home: 'HICKS' }).marathon;
  const perDay = d('HICKS', 'HAL') + d('HAL', 'STEM') + d('STEM', 'HICKS') + d('HICKS', 'HOYT') + d('HOYT', 'HICKS');
  assert.equal(home.feet, mondays * perDay);
  assert.deepEqual(home.route.map((r) => r.code), ['HICKS', 'HAL', 'STEM', 'HICKS', 'HOYT', 'HICKS']);
  assert.equal(home.homeName, 'Hicks Hall');
  assert.equal(W.compute({ ...day, home: 'NOWHERE' }).marathon.feet, plain.feet); // unknown hall: ignored
  assert.ok(W.homes().some((h) => h.code === 'HICKS'));
});

test('most frequented room keeps ties', () => {
  const s = W.compute({ term, classes: [
    { code: 'ECON 201 A', credits: 3, days: 'MWF', start: '08:00', end: '08:50', room: 'HAL 103' },
    { code: 'SPAN 201 B', credits: 3, days: 'MWF', start: '09:00', end: '09:50', room: 'HAL 306' },
  ] }).buildings;
  assert.equal(s.tie, true);
  assert.deepEqual(s.topRooms, [{ room: 'HAL 103', classes: ['ECON 201'] }, { room: 'HAL 306', classes: ['SPAN 201'] }]);
});

test('semester estimate on an 8-semester plan', () => {
  const sem = (earned) => W.compute({ ...base, credits: { earned, inProgress: 15, required: 128 } }).build.semester;
  assert.equal(sem(0), 1);
  assert.equal(sem(61), 5);   // about four semesters done, this is the fifth
  assert.equal(sem(112), 8);
  assert.equal(sem(140), 8);
});

test('chapel rank comes from the count alone (myGCC has no completion dates)', () => {
  const at = (attended, asOf = term.asOf) => W.compute({ ...base, term: { ...term, asOf }, chapel: { attended, required: 16 } }).chapel;
  assert.equal(at(20).tier, 'GRANDMASTER');
  assert.equal(at(20).archetype, 'THE SPEEDRUNNER');
  assert.equal(at(17).tier, 'DIAMOND');
  assert.equal(at(16).line, 'Status: Mathematically eligible. Margin of error: 0.');
  assert.equal(at(4).archetype, 'LIVING ON A PRAYER');           // last day of term, 12 short
  assert.equal(at(4, '2026-09-02').archetype, 'STEADY EDDIE');   // same count, early in term: on pace
  assert.equal(at(4).done, false);
});

test('degree progress and course mix leave out zero-credit sections', () => {
  const b = W.compute(base).build;
  assert.equal(b.percentDone, Math.round((39 / 128) * 100));
  assert.equal(b.mix.reduce((n, m) => n + m.pct, 0), 100);
  assert.deepEqual(b.mix.map((m) => m.prefix).sort(), ['COMP', 'ECON', 'HUMA']);
});

test('pain index is a fixed rubric', () => {
  const p = W.compute(base).pain;
  const by = Object.fromEntries(p.parts.map((x) => [x.key, x.points]));
  assert.equal(by.eightAMs, 18);   // ECON 201 at 8:00 on M, W, F: 3 x 6
  assert.equal(by.fridayPMs, 5);   // the Friday 1 PM lab: 1 x 5
  assert.equal(p.score, p.parts.reduce((n, x) => n + x.points, 0));
  assert.ok(p.score >= 0 && p.score <= 100);
  assert.ok(p.parts.every((x) => x.rule && x.points <= x.cap));
  assert.equal(W.compute(base).pain.score, p.score); // same schedule, same score
});

test('GPA change is shown only once final grades are posted', () => {
  const R = (h, standing, now) => W.gpaReading(h, standing, { now, termEnd: '2026-12-11' });
  const hist = (first, firstEarned, firstTs = new Date('2026-09-15').getTime()) => ({ terms: { '2026-fall': { first, firstEarned, firstTs, last: first, lastTs: firstTs, lastEarned: firstEarned } } });
  // before the term ends, today's GPA is still last term's: pending, never a change
  assert.equal(R(hist(3.41, 61), { gpa: 3.41, earned: 61 }, '2026-12-05T12:00').status, 'pending');
  // term over, nothing moved yet: still pending
  assert.equal(R(hist(3.41, 61), { gpa: 3.41, earned: 61 }, '2026-12-16T12:00').status, 'pending');
  // credits earned went up: posted, even though the GPA came out identical
  const same = R(hist(3.41, 61), { gpa: 3.41, earned: 76 }, '2026-12-20T12:00');
  assert.deepEqual([same.status, same.previous, same.current], ['posted', 3.41, 3.41]);
  // GPA moved: posted
  const up = R(hist(3.41, 61), { gpa: 3.53, earned: 76 }, '2026-12-20T12:00');
  assert.deepEqual([up.status, up.previous, up.current], ['posted', 3.41, 3.53]);
  assert.equal(W.compute({ ...base, gpa: up }).gpa.change, 0.12);
  // first seen after the term ended: no baseline, so no guess
  assert.equal(R(hist(3.53, 76, new Date('2026-12-18').getTime()), { gpa: 3.53, earned: 76 }, '2026-12-20T12:00').status, 'unknown');
  // no GPA at all
  assert.equal(R(null, null, '2026-12-20T12:00').status, 'missing');
  // pending and unknown never produce a change
  assert.equal(W.compute({ ...base, gpa: { current: 3.41, previous: 3.41, status: 'pending' } }).gpa.change, null);
  assert.equal(W.gpaTermKey('2027-01-05T12:00:00'), '2026-fall');
  assert.equal(W.gpaTermKey('2027-03-01T12:00:00'), '2027-spring');
});

test('on/off windows recur every year and can cross New Year', () => {
  const win = [{ from: '12-01', until: '01-09' }];
  assert.equal(W.isAvailable(win, '2026-12-02T12:00:00'), true);
  assert.equal(W.isAvailable(win, '2027-01-09T23:00:00'), true);
  assert.equal(W.isAvailable(win, '2027-01-10T00:30:00'), false);
  assert.equal(W.isAvailable(win, '2031-12-15T12:00:00'), true);
  assert.equal(W.isAvailable(win, '2027-06-01T12:00:00'), false);
  assert.equal(W.isAvailable([{ from: '04-20', until: '05-15' }], '2027-05-01T12:00:00'), true);
  assert.equal(W.isAvailable([], '2026-12-02T12:00:00'), false);
});

test('fromCache reads the dashboard records (lib.js parseSchedule / parseChapel shapes)', () => {
  const raw = W.fromCache({
    schedule: {
      term: 'Fall 2026 Semester',
      courses: [
        { code: 'ECON 201 A', credits: 3, status: 'Registered', start: '2026-08-26T04:00:00.000Z', end: '2026-12-11T05:00:00.000Z',
          meetings: [{ days: [1, 3, 5], start: 480, end: 530, room: 'HAL 103' }, { days: [2], start: 600, end: 650, room: 'HAL 104' }] },
        { code: 'SPAN 101 B', credits: 3, status: 'Dropped', meetings: [{ days: [1], start: 600, end: 650, room: 'HAL 1' }] },
      ],
    },
    chapel: { required: 16, attended: 10, special: 1, rollover: 0, remaining: 5 },
    standing: { earned: 61, needed: 128, inProgress: 15 },
  }, { first: 'Sam', today: '2026-12-02T12:00:00' });
  assert.equal(raw.term.label, "FALL '26");
  assert.equal(raw.classes.length, 2);                // dropped course left out; two meeting patterns kept
  assert.equal(raw.classes[1].credits, 0);            // credits counted once per course
  assert.deepEqual(raw.chapel, { required: 16, attended: 11 });
  assert.equal(raw.credits.required, 128);
  assert.deepEqual(raw.term.breaks, [['2026-11-25', '2026-11-29']]); // Thanksgiving
  const s = W.compute(raw);
  assert.ok(s.hours.total > 0);
  assert.equal(s.buildings.top, 'HAL');
});

test('times and days parse in the formats myGCC uses', () => {
  assert.equal(W.minutes('08:00'), 480);
  assert.equal(W.minutes('1:30 PM'), 810);
  assert.equal(W.minutes('12:15 pm'), 735);
  assert.deepEqual([...W.daysOf('TTh')], [2, 4]);
  assert.deepEqual([...W.daysOf([1, 3, 5])], [1, 3, 5]);
  assert.equal(W.building('MAIN STEM 376'), 'MAIN'); // prettyRoom already strips MAIN in practice
  assert.equal(W.building('RH 211'), 'ROCK');
});
