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
  // most visits a week: ECON 201 (HAL 103) and COMP 141 (STEM 120) three times each; HUMA 202 twice
  assert.deepEqual(s.buildings.topRooms.map((r) => r.room), ['HAL 103', 'STEM 120']);
  assert.equal(s.buildings.topRoomVisits, 3);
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
    { code: 'HUMA 202 C', credits: 3, days: 'M', start: '13:00', end: '13:50', room: 'HH 120' },  // 190 min gap: home and back
  ] };
  const mondays = W.teachingDays(term).filter((x) => x.getDay() === 1).length;
  const plain = W.compute(day).marathon;
  assert.equal(plain.feet, mondays * d('HAL', 'STEM'));
  const home = W.compute({ ...day, home: 'HI' }).marathon;
  const perDay = d('HI', 'HAL') + d('HAL', 'STEM') + d('STEM', 'HI') + d('HI', 'HH') + d('HH', 'HI');
  assert.equal(home.feet, mondays * perDay);
  assert.deepEqual(home.route.map((r) => r.code), ['HI', 'HAL', 'STEM', 'HI', 'HH', 'HI']);
  assert.equal(home.homeName, 'Hicks Hall');
  assert.equal(W.compute({ ...day, home: 'NOWHERE' }).marathon.feet, plain.feet); // unknown hall: ignored
  assert.ok(W.homes().some((h) => h.code === 'HI'));
  // a home saved under the old map codes still counts, as its registrar code
  assert.equal(W.compute({ ...day, home: 'HICKS' }).marathon.feet, home.feet);
  assert.equal(W.record({ ...day, home: 'MAP' }).home, 'NO');
  assert.deepEqual(['NO', 'SO', 'WE'].map((h) => d(h, 'HAL')), Array(3).fill(d('NO', 'HAL'))); // one building, three halls
});

test('most frequented room keeps ties', () => {
  const s = W.compute({ term, classes: [
    { code: 'ECON 201 A', credits: 3, days: 'MWF', start: '08:00', end: '08:50', room: 'HAL 103' },
    { code: 'SPAN 201 B', credits: 3, days: 'MWF', start: '09:00', end: '09:50', room: 'HAL 306' },
  ] }).buildings;
  assert.equal(s.tie, true);
  assert.deepEqual(s.topRooms, [{ room: 'HAL 103', classes: ['ECON 201'] }, { room: 'HAL 306', classes: ['SPAN 201'] }]);
});

test('time through school: estimate from credits, or the year the student picks', () => {
  // base term is FALL '26: only first semesters of a year (1, 3, 5, 7) fit
  const t = (earned, semester) => W.compute({ ...base, credits: { earned, inProgress: 15, required: 128 }, semester }).build.time;
  assert.equal(t(0).semester, 1);
  assert.equal(t(52).semester, 5);    // 3.25 semesters done: nearest fall semester is the fifth
  assert.equal(t(30).semester, 3);
  assert.equal(t(140).semester, 7);   // a fall term can be at most the seventh
  const junior = t(40, 5);            // student says: junior, first semester
  assert.deepEqual([junior.semester, junior.estimated, junior.percent, junior.left, junior.year], [5, false, 62.5, 3, 'Junior']);
  assert.equal(junior.finalTerm, "Spring '28"); // Fall '26 + 3 semesters
  assert.equal(t(40, 4).estimated, true); // a second semester does not fit a fall term
  assert.deepEqual(t(0).options, [1, 3, 5, 7]);
  const spring = W.compute({ ...base, term: { ...base.term, label: "SPRING '27" }, semester: 8 }).build.time;
  assert.deepEqual([spring.semester, spring.percent, spring.finalTerm], [8, 100, "Spring '27"]);
});

test('chapel rank comes from the count alone (myGCC has no completion dates)', () => {
  const at = (attended, asOf = term.asOf) => W.compute({ ...base, term: { ...term, asOf }, chapel: { attended, required: 16 } }).chapel;
  assert.equal(at(20).tier, 'GRANDMASTER');
  assert.equal(at(20).archetype, 'Well ahead');
  assert.equal(at(20).line, '4 more than required.');
  assert.equal(at(17).tier, 'DIAMOND');
  assert.equal(at(16).line, '16 of 16. No spare.');
  assert.equal(at(4).archetype, 'Behind');                        // last day of term, 12 short
  assert.equal(at(4).line, '12 remaining, few dates left.');
  assert.equal(at(4, '2026-09-02').archetype, 'On pace');        // same count, early in term: on pace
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
  assert.ok(p.parts.every((x) => x.raw && x.points <= x.cap));
  assert.equal(by.busiestDay, 3);  // Friday: ECON, COMP and the lab, one class past two (2.5, rounded)
  // credit load comes from this term's schedule: make the first course carry the difference
  const load = (c) => W.compute({ ...base, classes: base.classes.map((x, i) => (i ? x : { ...x, credits: c - 6 })) }).pain.parts.find((x) => x.key === 'load').points;
  assert.deepEqual([load(9), load(12), load(15), load(18), load(21)], [0, 1, 11, 20, 20]);
  const busy = (n) => W.compute({ term, classes: Array.from({ length: n }, (_, i) => ({ code: `X 10${i}`, credits: 3, days: 'M', start: `${String(8 + i).padStart(2, '0')}:00`, end: `${String(8 + i).padStart(2, '0')}:50`, room: 'HAL 1' })) }).pain.parts.find((x) => x.key === 'busiestDay').points;
  assert.deepEqual([busy(2), busy(3), busy(4), busy(5), busy(6), busy(7)], [0, 3, 5, 8, 10, 10]); // six classes: the maximum
  assert.equal(W.compute(base).pain.score, p.score); // same schedule, same score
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
    standing: { earned: 61, needed: 128, inProgress: 35 }, // degree page: this term plus next term's registration
  }, { first: 'Sam', today: '2026-12-02T12:00:00' });
  assert.equal(raw.term.label, "FALL '26");
  assert.equal(raw.classes.length, 2);                // dropped course left out; two meeting patterns kept
  assert.equal(raw.classes[1].credits, 0);            // credits counted once per course
  assert.deepEqual(raw.chapel, { required: 16, attended: 11 });
  assert.equal(raw.credits.required, 128);
  assert.equal(raw.credits.inProgress, 3);            // this term's schedule (one 3-credit course), not the degree page's 35
  // Fall '26 is in the registrar's calendar: classes Aug 24 to Dec 9 (finals left out),
  // Labor Day, fall break, and the whole Thanksgiving week off.
  assert.equal(raw.term.calendar, 'registrar');
  assert.equal(raw.term.start, '2026-08-24');
  assert.equal(raw.term.end, '2026-12-09');
  assert.deepEqual(raw.term.breaks, [['2026-09-07', '2026-09-07'], ['2026-10-15', '2026-10-18'], ['2026-11-21', '2026-11-29']]);
  const s = W.compute(raw);
  assert.ok(s.hours.total > 0);
  assert.equal(s.buildings.top, 'HAL');
});

test('fromCache adds next term\'s courses, and only a real next term', () => {
  const schedule = { term: 'Fall 2026 Semester', courses: [{ code: 'ECON 201 A', credits: 3, meetings: [{ days: [1, 3, 5], start: 480, end: 530, room: 'HAL 103' }] }] };
  const next = { term: 'Spring 2027 Semester', asked: 'Spring 2027 Semester', courses: [
    { code: 'COMP 220 A', title: 'Data Structures', credits: 3, status: 'Registered', instructor: 'Underhill, Dr. Grace', meetings: [{ days: [2, 4], start: 600, end: 675, room: 'STEM 216' }] },
    { code: 'WRIT 101 Z', title: 'Writing Online', credits: 3, meetings: [] },
    { code: 'SPAN 101 B', title: 'Spanish', credits: 3, status: 'Dropped', meetings: [] },
  ] };
  const opts = { first: 'Sam', today: '2026-12-02T12:00:00' };
  const raw = W.fromCache({ schedule, next }, opts);
  assert.equal(raw.next.label, "SPRING '27");
  assert.equal(raw.next.start, '2027-01-11');
  assert.equal(raw.next.end, '2027-04-28');
  assert.deepEqual(raw.next.courses.map((c) => c.code), ['COMP 220 A', 'WRIT 101 Z']); // dropped left out
  assert.equal(raw.next.courses[0].title, 'Data Structures');
  assert.deepEqual(raw.next.courses[0].meetings, [{ days: [2, 4], start: 600, end: 675, room: 'STEM 216' }]);
  assert.equal(raw.next.courses[1].online, true);
  const rec = W.record(raw, opts);
  assert.equal(rec.next.courses.length, 2);
  assert.deepEqual(W.compute(rec).hours, W.compute(W.record(W.fromCache({ schedule }, opts), opts)).hours); // next term changes no number
  // Not a next term: the page fell back to another term, the same term, or nothing registered.
  assert.equal(W.fromCache({ schedule, next: { ...next, term: 'Fall 2026 Semester' } }, opts).next, undefined);
  assert.equal(W.fromCache({ schedule, next: { ...next, term: 'Fall 2026 Semester', asked: 'Fall 2026 Semester' } }, opts).next, undefined);
  assert.equal(W.fromCache({ schedule, next: { term: 'Spring 2027 Semester', asked: 'Spring 2027 Semester', courses: [] } }, opts).next, undefined);
  assert.equal(W.record(W.fromCache({ schedule }, opts), opts).next, undefined);
});

test('a term not in the calendar table gets the usual shape from its name alone', () => {
  const raw = W.fromCache({ schedule: { term: 'Fall 2031 Semester', courses: [
    { code: 'ECON 201 A', credits: 3, meetings: [{ days: [1], start: 480, end: 530, room: 'HAL 103' }] }, // no course dates at all
  ] } }, { today: '2031-12-02T12:00:00' });
  assert.equal(raw.term.calendar, 'usual shape');
  assert.equal(raw.term.start, '2031-08-25');  // 4th Monday of August
  assert.equal(raw.term.end, '2031-12-10');    // + 107 days, finals left out
  assert.deepEqual(raw.term.breaks, [['2031-09-01', '2031-09-01'], ['2031-10-16', '2031-10-19'], ['2031-11-22', '2031-11-30']]);
  const t = W.gccTerm('FALL', 2031);
  assert.deepEqual(t.finals, ['2031-12-11', '2031-12-16']);
  assert.deepEqual(t.named.find((r) => r.name === 'Winter break'), { name: 'Winter break', from: '2031-12-17', to: '2032-01-11', inTerm: false });
  // no term name: fitted to the course dates instead
  const fit = W.fromCache({ schedule: { term: '', courses: [
    { code: 'X 1', credits: 3, start: '2031-08-25T04:00:00.000Z', end: '2031-12-16T05:00:00.000Z', meetings: [{ days: [1], start: 480, end: 530, room: 'HAL 103' }] },
  ] } }, { today: '2031-12-02T12:00:00' });
  assert.equal(fit.term.calendar, 'usual shape, from course dates');
  assert.equal(fit.term.end, '2031-12-10');
});

test('the usual shape matches every term the registrar published', () => {
  const perWeekday = (t) => { const n = [0, 0, 0, 0, 0, 0, 0]; W.teachingDays(t).forEach((d) => n[d.getDay()]++); return n.join(' '); };
  for (const [label, cal] of Object.entries(W.GCC_CALENDAR)) {
    const [, season, yy] = /^(FALL|SPRING) '(\d\d)$/.exec(label);
    const t = W.gccTerm(season, 2000 + Number(yy));
    assert.equal(t.start, cal.start, `${label} first day`);
    assert.equal(t.lastClass, cal.lastClass, `${label} last day of classes`);
    // exact dates for every break, except Spring '27 whose spring break came a week early
    if (label !== "SPRING '27") assert.deepEqual(t.off, cal.off, `${label} breaks`);
    assert.equal(perWeekday({ start: t.start, end: t.lastClass, breaks: t.off }),
      perWeekday({ start: cal.start, end: cal.lastClass, breaks: cal.off }), `${label} class days per weekday`);
  }
  // winter break runs from the day after fall finals to the day before spring classes
  assert.deepEqual(W.gccTerm('FALL', 2026).named.find((r) => r.name === 'Winter break'), { name: 'Winter break', from: '2026-12-16', to: '2027-01-10', inTerm: false });
  assert.equal(W.teachingDays({ start: '2026-08-24', end: '2026-12-09', breaks: W.GCC_CALENDAR["FALL '26"].off }).length, 70); // counted separately
});

test('chapel count: remaining stops at 0, so it only counts while above 0', () => {
  const ch = (chapel) => W.fromCache({ schedule: { term: 'Fall 2026', courses: [] }, chapel }).chapel;
  assert.equal(ch({ required: 16, attended: 18, special: 2, rollover: 0, remaining: 0 }).attended, 20); // over: the parts
  assert.equal(ch({ required: 16, attended: null, special: null, rollover: null, remaining: 0 }).attended, 16); // at least met
  assert.equal(ch({ required: 16, attended: 9, special: 0, rollover: 0, remaining: 7 }).attended, 9); // short
  assert.equal(ch({ required: 16, attended: 9, special: 1, rollover: 1, remaining: 5 }).attended, 11);
  assert.equal(ch({ required: 16, attended: 9, special: 1, rollover: null, remaining: null }).attended, 10); // no remaining column
});

test('with a home hall, a gap long enough to go home is not an awkward gap', () => {
  const day = { term, classes: [
    { code: 'A 1', credits: 3, days: 'M', start: '08:00', end: '08:50', room: 'HAL 103' },
    { code: 'B 1', credits: 3, days: 'M', start: '09:50', end: '10:40', room: 'STEM 120' },  // 60 min gap
    { code: 'C 1', credits: 3, days: 'M', start: '12:40', end: '13:30', room: 'HH 120' },  // 120 min gap
  ] };
  const plain = W.compute(day).pain;
  const home = W.compute({ ...day, home: 'HI' }).pain;
  assert.equal(plain.week.awkwardGaps, 2);
  assert.equal(home.week.awkwardGaps, 1); // the 120 minute gap is a trip home
  assert.match(plain.parts.find((p) => p.key === 'awkwardGaps').raw, /50 to 180 min/);
  assert.match(home.parts.find((p) => p.key === 'awkwardGaps').raw, /50 to 89 min/);
});

test('program total: the degree page total, never what is left mistaken for it', () => {
  const req = (standing) => W.fromCache({ schedule: { term: 'Fall 2026', courses: [] }, standing }).credits.required;
  assert.equal(req({ earned: 15, needed: 128, inProgress: 15, totalCredits: 128 }), 128);
  assert.equal(req({ earned: 15, needed: 128, inProgress: 15 }), 128);      // older cache: Hours Needed is the total
  assert.equal(req({ earned: 15, needed: 113, inProgress: 15, totalCredits: 128 }), 128); // the label wins
  assert.equal(req({ earned: 120, needed: 8, inProgress: 8 }), 128);        // below earned: what is left
  assert.equal(req({}), 128);
});

test('times and days parse in the formats myGCC uses', () => {
  assert.equal(W.minutes('08:00'), 480);
  assert.equal(W.minutes('1:30 PM'), 810);
  assert.equal(W.minutes('12:15 pm'), 735);
  assert.deepEqual([...W.daysOf('TTh')], [2, 4]);
  assert.deepEqual([...W.daysOf([1, 3, 5])], [1, 3, 5]);
  assert.equal(W.building('MAIN STEM 376'), 'MAIN'); // prettyRoom already strips MAIN in practice
  // buildings are the registrar's codes (Add/Drop > Advanced Course Search > Building)
  assert.equal(W.building('HH 215'), 'HH');
  assert.equal(W.building('RH 2nd Floor'), 'RH');
  assert.equal(W.building('BL Library Pod'), 'BL');
  assert.equal(W.building('RO 211'), 'SH'); // Rockwell Hall, renamed Smith Hall in 2025
  // every class building and hall on the campus map is a registrar code
  assert.deepEqual(Object.keys(require('../src/campus-map.js').places).sort(),
    ['BL', 'CH', 'CR', 'HA', 'HAL', 'HC', 'HH', 'HI', 'HO', 'KE', 'LI', 'ME', 'MP', 'NO', 'PFAC', 'PLC', 'RH', 'SH', 'SO', 'STEM', 'TLC', 'WE']);
  // a code not on the map stays its own building rather than being guessed into another
  assert.equal(W.building('ZE 1'), 'ZE');
  assert.equal(W.building('HOYT 120'), 'HOYT');
  // off-campus, by-appointment and hybrid are not buildings: no unmapped room, no walk
  assert.deepEqual(W.compute({ ...base, classes: [...base.classes, { code: 'XYZ 2', credits: 1, days: 'R', start: '08:00', end: '08:50', room: 'OFFCP' }] }).trace.unmappedRooms, []);
  assert.equal(W.distance('OFFCP', 'HAL'), 0);
  assert.deepEqual(W.compute({ ...base, classes: [...base.classes, { code: 'XYZ 1', credits: 1, days: 'R', start: '08:00', end: '08:50', room: 'QQ 9' }] }).trace.unmappedRooms, ['QQ 9']);
});

test('most-seen professor: class time per instructor, names as myGCC lists them', () => {
  const withProfs = { ...base, classes: [
    { ...base.classes[0], instructor: 'Halvorsen, Dr. Mark' },                  // MWF 50 min
    { ...base.classes[1], instructor: 'PENWRIGHT, TOMAS' },                     // MWF 50 min, caps, no title
    { ...base.classes[2], instructor: 'Halvorsen, Dr. Mark; Underhill, Dr. Rosa' }, // TR 75 min, co-taught
    { ...base.classes[3], instructor: 'Staff' },                                // placeholder: not counted
  ] };
  const f = W.compute(withProfs).faculty;
  assert.equal(f.missing, false);
  assert.deepEqual(f.list.map((x) => x.name), ['Dr. Halvorsen', 'Dr. Underhill', 'Prof. Penwright']);
  assert.equal(f.top.full, 'Mark Halvorsen');
  assert.equal(f.list[2].full, 'Tomas Penwright');
  // 5 MWF days x 50 min + 4 TR days x 75 min = 550 min
  assert.equal(f.top.hours, Math.round(550 / 60));
  assert.deepEqual(f.top.courses, ['ECON 201', 'HUMA 202']);
  assert.equal(f.top.perWeek, 3 + 2);
  assert.equal(f.list.reduce((n, x) => n + x.pct, 0), 100);
  assert.equal(f.tie, false);
  // no instructors on file: the card stays off
  assert.equal(W.compute(base).faculty.missing, true);
});

test('fromCache carries instructors through to the faculty count', () => {
  const raw = W.fromCache({ schedule: { term: 'Fall 2026', courses: [
    { code: 'COMP 205 A', credits: 3, instructor: 'Penwright, Dr. Tomas', meetings: [{ days: [1, 3, 5], start: 540, end: 590, room: 'STEM 214' }] },
  ] } }, { today: '2026-12-02T12:00:00' });
  assert.equal(raw.classes[0].instructor, 'Penwright, Dr. Tomas');
  assert.equal(W.compute(raw).faculty.top.name, 'Dr. Penwright');
});

test('professors level on hours are a tie, listed A to Z (a Fall 26 schedule shaped like a real one)', () => {
  // Three credits meet 150 minutes a week, MWF or TR alike, so four professors end level.
  const raw = W.fromCache({ schedule: { term: 'Fall 2026', courses: [
    { code: 'SPAN 201 A', credits: 3, instructor: 'Ashcombe, Dr. Jonah S', meetings: [{ days: [1, 3, 5], start: 540, end: 590, room: 'HAL 103' }] },
    { code: 'COMP 222 B', credits: 3, instructor: 'Brandt, Dr. Bram D.', meetings: [{ days: [1, 3, 5], start: 600, end: 650, room: 'STEM 376' }] },
    { code: 'SSFT 212 B', credits: 2, instructor: 'Vossler, Dr. Jens F.', meetings: [{ days: [1, 3], start: 780, end: 830, room: 'SH 182' }] },
    { code: 'ECON 120 A', credits: 3, instructor: 'Larkin, Dr. Shane R.', meetings: [{ days: [1, 3, 5], start: 840, end: 890, room: 'HAL 308' }] },
    { code: 'HUMA 204 F', credits: 3, instructor: 'Pryor, Dr. Peter A.', meetings: [{ days: [2, 4], start: 750, end: 825, room: 'PFAC 68' }] },
  ] } }, { today: '2026-12-03T12:00:00' });
  const f = W.compute(raw).faculty;
  assert.equal(f.tie, true);
  assert.equal(f.tied, 4);
  assert.deepEqual(f.list.map((x) => [x.name, x.hours, x.top]), [
    ['Dr. Ashcombe', 35, true], ['Dr. Brandt', 35, true], ['Dr. Larkin', 35, true], ['Dr. Pryor', 35, true], ['Dr. Vossler', 24, false]]);
  assert.equal(f.tieShare, Math.round((35 * 100) / (35 * 4 + 24)));
});

test('an online course counts for its professor: 50 minutes a week per credit', () => {
  const raw = W.fromCache({ schedule: { term: 'Fall 2026', courses: [
    { code: 'SPAN 201 A', credits: 3, instructor: 'Ashcombe, Dr. Jonah S', meetings: [{ days: [1, 3, 5], start: 540, end: 590, room: 'HAL 103' }] },
    { code: 'ECON 216 A', credits: 3, instructor: 'Smith, Dr. Adam', meetings: [] },
    { code: 'SSFT 101 O', credits: 1, instructor: 'Vossler, Dr. Jens F.', meetings: [] },
  ] } }, { today: '2026-12-03T12:00:00' });
  const s = W.compute(raw);
  const by = Object.fromEntries(s.faculty.list.map((x) => [x.name, x]));
  // Fall '26: 70 teaching days = 14 weeks. 3 credits x 50 min x 14 = 35 hrs, level with a MWF class.
  assert.equal(by['Dr. Smith'].hours, 35);
  assert.equal(by['Dr. Smith'].online, true);
  assert.equal(by['Dr. Vossler'].hours, Math.round((50 * 14) / 60));
  assert.equal(s.faculty.tied, 2);
  // online time is for the professor card only: not in class hours or buildings
  assert.equal(s.hours.total, 35);
});

test('edge cases from made-up students', () => {
  // TBA rooms are not a building: shares are of the placed rooms and still sum to 100
  const tba = W.compute({ ...base, classes: [{ ...base.classes[0], room: 'TBA' }, base.classes[1], { ...base.classes[2], room: '' }] });
  assert.ok(tba.buildings.list.every((b) => b.code !== 'TBA'));
  assert.equal(tba.buildings.list.reduce((n, b) => n + b.pct, 0), 100);
  // professor ties sort by surname, not title; all-caps names keep Mc
  const f = W.compute({ ...base, classes: [
    { ...base.classes[0], instructor: 'Zane, Dr. Al' }, { ...base.classes[1], instructor: 'MCALLISTER, JAMES' },
  ] }).faculty;
  assert.deepEqual(f.list.map((x) => x.name), ['Prof. McAllister', 'Dr. Zane']);
  // credits done after this term: no semesters left, even for a Senior listed as semester 7
  const grad = W.compute({ ...base, credits: { earned: 125, inProgress: 9, required: 128 }, classLevel: 'Senior' });
  assert.equal(grad.build.time.left, 0);
  assert.equal(grad.build.time.percent, 100);
  // no term name on the schedule: named from the course dates
  const raw = W.fromCache({ schedule: { term: '', courses: [{ code: 'MUSI 100 A', credits: 1, start: '2026-08-24T04:00:00.000Z', end: '2026-12-09T05:00:00.000Z',
    meetings: [{ days: [3], start: 1140, end: 1230, room: 'PFAC 120' }] }] } }, { today: '2026-12-03T12:00:00' });
  assert.equal(raw.term.label, "FALL '26");
});

test('Saturday classes count, and share a pain part with 8:00 AM starts', () => {
  // base term: Aug 31 - Sep 11 with Labor Day off: one Saturday (Sep 5)
  const sat = { ...base, classes: [...base.classes, { code: 'OUTD 100 A', credits: 1, days: 'S', start: '08:00', end: '09:50', room: 'PLC GYM' }] };
  const s = W.compute(sat);
  const plain = W.compute(base);
  assert.equal(s.term.teachingDays, plain.term.teachingDays);           // the cover's count stays Monday to Friday
  assert.equal(s.hours.meetings, plain.hours.meetings + 1);             // one Saturday in the term
  assert.equal(s.hours.total, Math.round((5 * 100 + 4 * 75 + 2 * 110 + 110) / 60));
  const part = s.pain.parts.find((x) => x.key === 'eightAMs');
  // per week: ECON 201 at 8:00 on M W F (3) + the Saturday class (an 8:00 AM too, counted once) = 4
  assert.equal(part.points, 4 * 6);
  assert.equal(part.raw, '4 per week (1 on Saturday)');
  assert.equal(plain.pain.parts.find((x) => x.key === 'eightAMs').raw, '3 per week');
  // a Saturday break day is skipped like any other
  const off = W.compute({ ...sat, term: { ...term, breaks: [...term.breaks, ['2026-09-05', '2026-09-05']] } });
  assert.equal(off.hours.meetings, plain.hours.meetings);
});

// ---- the record: one JSON every card is drawn from -------------------------------------
test('record: versioned plain JSON with every field compute reads', () => {
  const r = W.record({ ...base, home: 'HH' });
  assert.equal(r.version, W.RECORD_VERSION);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), r);
  assert.equal(r.term.asOf, '2026-09-11');
  assert.equal(r.home, 'HH');
  assert.equal(r.semester, null);
  assert.deepEqual(Object.keys(r).sort(), ['chapel', 'classLevel', 'classes', 'courses', 'credits', 'home', 'semester', 'student', 'term', 'version']);
  // a copy: changing the input later does not change the record
  const input = { ...base, classes: base.classes.map((c) => ({ ...c })) };
  const r2 = W.record(input);
  input.classes[0].room = 'PEW 100';
  assert.equal(r2.classes[0].room, 'HAL 103');
  // no asOf: filled from o.today, so compute never reads the clock
  assert.equal(W.record({ ...base, term: { ...term, asOf: undefined } }, { today: '2026-10-01T12:00:00' }).term.asOf, '2026-10-01');
});

test('record: compute reads nothing but the record (no clock, no random numbers)', () => {
  const r = W.record(base);
  const first = W.compute(r);
  const now = Date.now; const rnd = Math.random;
  Date.now = () => { throw new Error('clock read'); };
  Math.random = () => { throw new Error('random read'); };
  try {
    const again = W.compute(JSON.parse(JSON.stringify(r)));
    assert.deepEqual(again, first);
  } finally { Date.now = now; Math.random = rnd; }
});

test('buildingGuess: the answer is the top building, three distinct options, stable per record', () => {
  const s = W.compute(W.record(base));
  const g = s.guess.building;
  assert.equal(g.answer, s.buildings.top);
  assert.equal(g.options.length, 3);
  assert.equal(new Set(g.options.map((o) => o.code)).size, 3);
  assert.ok(g.options.some((o) => o.code === g.answer));
  assert.ok(g.options.every((o) => o.name));
  assert.deepEqual(W.compute(W.record(base)).guess.building, g);
  // one building only: nothing to guess
  assert.equal(W.buildingGuess([{ code: 'HAL', name: 'Hall of Arts and Letters' }]), null);
  // order comes from the random source given
  const list = [{ code: 'HAL' }, { code: 'STEM' }, { code: 'PFAC' }];
  assert.deepEqual(W.buildingGuess(list, () => 0.999).options.map((o) => o.code), ['HAL', 'STEM', 'PFAC']);
});

test('thanksEmail: student voice, no address, first name signed, tie wording', () => {
  const one = W.thanksEmail({ name: 'Dr. Penwright' }, 'Sam', false);
  assert.match(one.href, /^mailto:\?subject=/);
  assert.match(one.body, /^Dr\. Penwright,/);
  assert.match(one.body, /more time in your class than in anyone else's/);
  assert.match(one.body, /\n\nSam$/);
  assert.equal(decodeURIComponent(one.href.split('&body=')[1]), one.body);
  const tie = W.thanksEmail({ name: 'Dr. Penwright' }, 'Student', true);
  assert.match(tie.body, /as much time in your class as in anyone's/);
  assert.doesNotMatch(tie.body, /Student/);
  assert.doesNotMatch(one.href + tie.href, /@/);
});

test('hoursGuess: the total and three decoys within 10%, distinct, smallest first', () => {
  for (const total of [209, 129, 48, 12, 2]) {
    for (let k = 0; k < 20; k++) {
      let a = k * 7919 + total;
      const rand = () => { a = (a * 1103515245 + 12345) % 2147483648; return a / 2147483648; };
      const g = W.hoursGuess(total, rand);
      assert.equal(g.answer, String(total));
      assert.equal(g.options.length, 4);
      assert.equal(new Set(g.options).size, 4);
      assert.ok(g.options.includes(total));
      assert.deepEqual(g.options, [...g.options].sort((x, y) => x - y));
      const span = Math.max(3, Math.floor(total * W.HOURS_GUESS_SPREAD));
      g.options.forEach((v) => { assert.ok(v >= 1); assert.ok(Math.abs(v - total) <= span, `${v} vs ${total}`); });
    }
  }
  assert.equal(W.hoursGuess(0), null);
  // in compute: the same record always gives the same four numbers
  const s = W.compute(W.record(base));
  assert.equal(s.guess.hours.answer, String(s.hours.total));
  assert.deepEqual(W.compute(W.record(base)).guess.hours, s.guess.hours);
});

test('building: SH is Smith Hall (the old Rockwell Hall), on the map, not STEM Hall', () => {
  assert.equal(W.building('SH 182'), 'SH');
  assert.equal(W.buildingName('SH'), 'Smith Hall');
  assert.equal(W.building('STEM 376'), 'STEM');
  assert.ok(W.distance('SH', 'STEM') < 200); // next door, joined by a connector
});

// ---- Compare online link (docs/WRAPPED_RECORD.md) --------------------------------------
test('record: keeps a well-formed account ID and last initial, drops bad ones', () => {
  const id = W.newAccountId();
  assert.match(id, /^[A-Za-z0-9_-]{22}$/);
  const r = W.record({ ...base, account: id, student: { first: 'Jordan', lastInitial: 's', last: "O'Neil-Smith" } });
  assert.equal(r.account, id);
  assert.equal(r.student.lastInitial, 'S');
  assert.equal(r.student.last, "O'Neil-Smith");
  const bad = W.record({ ...base, account: 'short', student: { first: 'Jordan', lastInitial: '<b>', last: '<img src=x>' } });
  assert.equal('account' in bad, false);
  assert.equal('lastInitial' in bad.student, false);
  assert.equal('last' in bad.student, false);
});

test('compareLink: signed, decodes back to the record', async () => {
  const zlib = require('zlib');
  const crypto = require('crypto');
  const rec = W.record({ ...base, account: W.newAccountId() });
  const url = await W.compareLink(rec, '1.2.3', 'test-key');
  const m = /^https:\/\/gccwrapped\.mccants\.link\/w#(w1\.1\.2\.3\.([A-Za-z0-9_-]+))\.([A-Za-z0-9_-]{22})$/.exec(url);
  assert.ok(m, url);
  const json = zlib.inflateRawSync(Buffer.from(m[2], 'base64url')).toString('utf8');
  assert.deepEqual(JSON.parse(json), rec);
  const want = crypto.createHmac('sha256', 'test-key').update(m[1]).digest().subarray(0, 16).toString('base64url');
  assert.equal(m[3], want);
  await assert.rejects(W.compareLink(W.record(base), '1.2.3', 'test-key'), /account/);
  await assert.rejects(W.compareLink(rec, '1.2.3', ''), /key/);
});

// The consent page (src/compare/consent.html) lists everything the Compare online link carries.
// A new field in the record fails here: add it to that page's list, then to this test.
test('record fields match the consent page', () => {
  const full = W.record({
    student: { first: 'Jordan', last: 'Van Dyke', lastInitial: 'V', classYear: 2028 }, account: 'Qm9vbXNoYWthbGFrYWxh0w',
    term, classes: [], courses: [], classLevel: 'Sophomore', chapel: { attended: 1, required: 16 }, credits: { earned: 1 },
    home: 'HI', semester: 3, next: { label: "SPRING '27", courses: [{ code: 'ECON 301 A' }] },
  }, { today: '2026-09-11' });
  assert.deepEqual(Object.keys(full).sort(), ['account', 'chapel', 'classLevel', 'classes', 'courses', 'credits', 'home', 'next', 'semester', 'student', 'term', 'version']);
  assert.deepEqual(Object.keys(full.student).sort(), ['classYear', 'first', 'last', 'lastInitial']);
  const page = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'src/compare/consent.html'), 'utf8');
  for (const words of ['first and last name', 'class year', 'credits', 'chapel', 'rooms, meeting times and instructors', 'Next term', 'residence hall', 'random ID', 'class days and times', 'does not keep your rooms or instructor list']) assert.ok(page.includes(words), words);
});
