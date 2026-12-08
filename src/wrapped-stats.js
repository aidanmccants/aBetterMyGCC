// GCC Wrapped: turns sparse portal data (a class schedule, a chapel count, credit totals)
// into the numbers the story slides show. Pure functions, no DOM, so a content script can
// call compute() on scraped data and Node can test it (tests/wrapped.test.js).
// fromCache() turns the dashboard's cached records (schedule, chapel, standing) into this shape.
//
// Input shape (see MOCK_STUDENT in wrapped.js for a full example):
//   {
//     student:  { first: 'Jordan', classYear: 2028 },
//     term:     { label: "FALL '26", start: '2026-08-24', end: '2026-12-09',
//                 breaks: [['2026-10-16', '2026-10-19'], ...], asOf: '2026-12-02' },
//     classes:  [{ code: 'ECON 201 A', title: '...', credits: 3, days: 'MWF',
//                  start: '08:00', end: '08:50', room: 'HAL 103',
//                  instructor: 'Penwright, Dr. Tomas' }, ...],   (several joined with '; ')
//     chapel:   { attended: 20, required: 16 },
//     credits:  { earned: 61, inProgress: 15, required: 128 },
//   }
(function (root) {
  'use strict';

  // ---- campus geometry ----------------------------------------------------------------
  // Buildings and walking distances come from src/campus-map.js, built from OpenStreetMap
  // paths by scripts/build-campus-map.js: the shortest walking route between buildings.
  function campus() {
    if (root.GCCXCampusMap) return root.GCCXCampusMap;
    if (typeof require === 'function') { try { return require('./campus-map.js'); } catch (e) { /* not in Node */ } }
    return null;
  }
  const placeOf = (code) => { const m = campus(); return (m && m.places[code]) || null; };
  const buildingName = (code) => (placeOf(code) || {}).name || code;
  // Residence halls on the map, for the walking card's "Where you live" picker.
  const homes = () => { const m = campus(); return m ? Object.entries(m.places).filter(([, p]) => p.kind === 'home').map(([code, p]) => ({ code, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)) : []; };
  // Buildings go by the registrar's codes, the ones myGCC prints in rooms ("MAIN / HH / 215"
  // -> "HH 215"): the Building list on Add/Drop > Advanced Course Search (checked 2026-12-05).
  // The building is the first word of the room. A code that is not on the campus map stays its
  // own building, with an estimated walk, and is named in the log ("compiled" ->
  // trace.unmappedRooms): AL Alumni Hall, CN Carnegie Hall, ZE Zerbe Health Center, MAN Lascell
  // House, HS Houses. The one alias: RO, Rockwell Hall, renamed Smith Hall (SH) in 2025.
  const ALIASES = { RO: 'SH' };
  // Home halls saved before the map used the registrar's codes (wrappedHome, shared records).
  // Mary Anderson Pew was one place, MAP; it is now North, South and West Halls, all one
  // building, so MAP becomes North Hall (the walks are the same).
  const OLD_HOMES = { HARKER: 'HA', HICKS: 'HI', HOPEMAN: 'HO', KETLER: 'KE', LINCOLN: 'LI',
    MAP: 'NO', MEP: 'MP', MEMORIAL: 'ME', COLONIAL: 'CH' };
  const homeCode = (code) => (code ? OLD_HOMES[code] || String(code) : null);

  const BACK_TO_BACK_MIN = 20;          // a gap this short means walking straight there
  const HOME_GAP_MIN = 90;              // with a home hall picked: a gap this long means going home
  const AWKWARD_GAP = [50, 180];       // too long to rush, too short to go home
  const ONLINE_MIN_PER_CREDIT = 50;     // an online course: one 50-minute period a week per credit
  // With a home hall picked, a gap of HOME_GAP_MIN or more is a trip home, not an awkward gap.
  const awkwardMax = (home) => (home ? HOME_GAP_MIN - 1 : AWKWARD_GAP[1]);
  const FEET_PER_MILE = 5280;
  const UNKNOWN_WALK_FT = 1000;
  const MARATHON = 26.2;
  const QUAD_LAP_MI = 0.31;             // one lap of the upper-campus quad (estimate)
  const WEEKDAY = { M: 1, T: 2, W: 3, R: 4, F: 5, S: 6, U: 0 };

  // ---- small helpers ------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  function parseDate(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); }
  function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function minutes(t) {
    const m = /^(\d{1,2}):(\d{2})\s*([ap]m?)?$/i.exec(String(t).trim());
    if (!m) return NaN;
    let h = Number(m[1]);
    const pm = m[3] && /p/i.test(m[3]);
    if (m[3] && h === 12) h = pm ? 12 : 0; else if (pm) h += 12;
    return h * 60 + Number(m[2]);
  }
  function daysOf(s) {
    // 'MWF', 'TR', 'TTh', 'M W F', or weekday numbers [1, 3, 5] (lib.js parseSchedule).
    if (Array.isArray(s)) return new Set(s.map(Number).filter((n) => n >= 0 && n <= 6));
    const out = new Set();
    String(s || '').toUpperCase().replace(/TH/g, 'R').replace(/[^MTWRFSU]/g, '').split('')
      .forEach((c) => out.add(WEEKDAY[c]));
    return out;
  }
  function building(room) {
    const tok = String(room || '').trim().toUpperCase().split(/[\s\-_]+/)[0].replace(/[^A-Z]/g, '');
    return ALIASES[tok] || tok || 'TBA';
  }
  function distance(a, b) {
    if (a === b) return 0;
    const m = campus();
    const r = m && (m.routes[`${a}|${b}`] || m.routes[`${b}|${a}`]);
    if (r) return r.ft;
    // A building missing from the table: assume a typical cross-campus walk. Online/TBA: no walk.
    return [a, b].some((x) => !x || NO_PLACE.test(x)) ? 0 : UNKNOWN_WALK_FT;
  }
  const round1 = (n) => Math.round(n * 10) / 10;
  const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };              // tally into a map
  const courseNo = (code) => String(code || '').trim().split(/\s+/).slice(0, 2).join(' '); // "ECON 201 A" -> "ECON 201"
  // A room that is not a building: TBA, online, arranged, and the registrar's ONLNE (On Line),
  // OFFCP (Off Campus), BAO (By Appointment Only), HYBRD (hybrid) and NR (Non-Resident).
  const NO_PLACE = /^(TBA|ONL|ONLINE|ONLNE|ARR|OFFCP|BAO|HYBRD|NR)$/;

  function normalize(c) {
    const start = typeof c.start === 'number' ? c.start : minutes(c.start);
    const end = typeof c.end === 'number' ? c.end : minutes(c.end);
    const prefix = String(c.code || '').trim().toUpperCase().split(/\s+/)[0] || '????';
    return {
      code: String(c.code || ''), title: String(c.title || ''), credits: Math.max(0, Number(c.credits) || 0),
      days: daysOf(c.days), start, end, mins: Math.max(0, end - start),
      room: String(c.room || 'TBA'), bldg: building(c.room), prefix,
      faculty: instructors(c.instructor),
    };
  }

  // myGCC lists instructors as "Last, Title First" ("Penwright, Dr. Tomas"), several to a
  // course separated by '; ' or new lines. Each becomes { key, short, full }:
  //   "Penwright, Dr. Tomas" -> short "Dr. Penwright", full "Tomas Penwright"
  //   "Penwright, Tomas" or "Tomas Penwright" -> short "Prof. Penwright"
  // Placeholders (Staff, TBA) are dropped.
  const TITLES = /^(dr|prof|professor|mr|mrs|ms|miss|rev|pastor|coach)\.?$/i;
  function instructor(raw) {
    const t = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!t || /^(staff|tba|tbd|to be announced|faculty|instructor)\b/i.test(t)) return null;
    let last; let rest;
    if (t.includes(',')) { [last, rest] = t.split(/,(.*)/s).map((x) => x.trim()); }
    else { const w = t.split(' '); last = w.pop(); rest = w.join(' '); }
    const words = (rest || '').split(' ').filter(Boolean);
    const title = words.length && TITLES.test(words[0]) ? words.shift() : '';
    if (!last) return null;
    // ALL CAPS or all lower: title case, with McAllister and O'Neill.
    const pretty = (x) => (x === x.toUpperCase() || x === x.toLowerCase()
      ? x.toLowerCase().replace(/(^|[\s'-])(\S)/g, (m, a, b) => a + b.toUpperCase()).replace(/\bMc(\w)/g, (m, a) => `Mc${a.toUpperCase()}`) : x);
    last = pretty(last);
    const first = words.map(pretty).join(' ');
    const head = /^dr/i.test(title) ? 'Dr.' : /^(mr|mrs|ms|miss)/i.test(title) ? `${pretty(title.replace(/\.$/, ''))}.` : /^(rev|pastor)/i.test(title) ? 'Rev.' : /^coach/i.test(title) ? 'Coach' : 'Prof.';
    return { key: `${last}|${first}`.toLowerCase(), last, short: `${head} ${last}`, full: first ? `${first} ${last}` : last };
  }
  const instructors = (raw) => {
    const seen = new Set();
    return String(raw || '').split(/;|\n/).map(instructor).filter((x) => x && !seen.has(x.key) && seen.add(x.key));
  };

  function inBreak(date, breaks) {
    const t = iso(date);
    return (breaks || []).some(([a, b]) => t >= a && t <= (b || a));
  }

  // Every teaching day of the term, as Date objects: Monday to Friday, plus Saturdays when
  // `saturdays` is set (a student with a Saturday class). Breaks apply to both.
  function teachingDays(term, saturdays) {
    const out = [];
    const end = parseDate(term.end);
    for (let d = parseDate(term.start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      if (d.getDay() === 0 || (d.getDay() === 6 && !saturdays)) continue;
      if (!inBreak(d, term.breaks)) out.push(d);
    }
    return out;
  }

  // ---- the stats ----------------------------------------------------------------------
  function compute(input) {
    const term = input.term || {};
    const classes = (input.classes || []).map(normalize).filter((c) => c.days.size && c.mins > 0);
    const home = placeOf(homeCode(input.home)) ? homeCode(input.home) : null;
    // The college's teaching days are Monday to Friday (the cover's count). A student with a
    // Saturday class also has the term's Saturdays counted, for hours, buildings and walks.
    const weekdays = teachingDays(term);
    const hasSaturday = classes.some((c) => c.days.has(6));
    const days = hasSaturday ? teachingDays(term, true) : weekdays;
    const weeks = weekdays.length / 5;

    // Per weekday (Monday to Saturday): classes in time order, back-to-back walks, awkward gaps.
    const byWeekday = {};
    for (let wd = 1; wd <= 6; wd++) {
      const list = classes.filter((c) => c.days.has(wd)).sort((a, b) => a.start - b.start);
      let feet = 0; let awkward = 0; const route = [];
      const stop = (code) => { if (route[route.length - 1] !== code) route.push(code); };
      // Without a home hall: only back-to-back walks (gap of 20 minutes or less).
      // With one: hall to the first class, last class back, a trip home for any gap of
      // 90 minutes or more, and every shorter gap walked straight to the next building.
      if (home && list.length) { stop(home); feet += distance(home, list[0].bldg); }
      for (let i = 0; i < list.length; i++) {
        if (i > 0) {
          const gap = list[i].start - list[i - 1].end;
          if (home && gap >= HOME_GAP_MIN) { feet += distance(list[i - 1].bldg, home) + distance(home, list[i].bldg); stop(home); }
          else if (home ? gap >= 0 : gap >= 0 && gap <= BACK_TO_BACK_MIN) feet += distance(list[i - 1].bldg, list[i].bldg);
          if (gap >= AWKWARD_GAP[0] && gap <= awkwardMax(home)) awkward++;
        }
        stop(list[i].bldg);
      }
      if (home && list.length) { feet += distance(list[list.length - 1].bldg, home); stop(home); }
      byWeekday[wd] = { list, feet, awkward, route,
        mins: list.reduce((s, c) => s + c.mins, 0),
        span: list.length ? list[list.length - 1].end - list[0].start : 0 };
    }

    let totalMins = 0; let eightAMs = 0; let fridayPMs = 0; let feet = 0; let awkwardGaps = 0;
    let meetings = 0;
    const bldgMins = {}; const roomMins = {};
    // Faculty: one record per instructor, filled below from the meetings, a typical week and
    // online courses.
    const facInfo = {};
    const fac = (f) => facInfo[f.key] || (facInfo[f.key] = { ...f, mins: 0, courses: new Set(), perWeek: 0, online: false });
    for (const d of days) {
      const w = byWeekday[d.getDay()];
      if (!w || !w.list.length) continue;
      feet += w.feet; awkwardGaps += w.awkward;
      if (d.getDay() === 5 && w.list.some((c) => c.start >= 12 * 60)) fridayPMs++;
      for (const c of w.list) {
        meetings++;
        totalMins += c.mins;
        if (c.start < 8 * 60 + 30) eightAMs++;
        add(bldgMins, c.bldg, c.mins);
        add(roomMins, c.room, c.mins);
        c.faculty.forEach((f) => { fac(f).mins += c.mins; }); // co-taught: both were in the room
      }
    }

    const hours = totalMins / 60;
    const longest = Object.entries(byWeekday).sort((a, b) => b[1].mins - a[1].mins)[0];
    const weeklyHours = Object.values(byWeekday).reduce((s, w) => s + w.mins, 0) / 60;

    // Buildings: share of class time, largest first; shares are whole numbers that sum to 100.
    // A room myGCC leaves blank or TBA is not a building: left out of the shares.
    const buildings = shares(Object.entries(bldgMins).filter(([code]) => !NO_PLACE.test(code))
      .map(([code, mins]) => ({ code, name: buildingName(code), hours: round1(mins / 60), mins })))
      .sort((a, b) => b.mins - a.mins);
    const top = buildings[0] || { code: 'TBA', name: 'Somewhere', pct: 0 };
    // Most frequented room: the one you walk into most often in a week (a MWF class counts
    // three visits, a Tue/Thu class two), across all buildings. Ties are all kept.
    const roomVisits = {};
    Object.values(byWeekday).forEach((w) => w.list.forEach((c) => { if (!/^(TBA|ONLINE)?$/i.test(c.room.trim())) add(roomVisits, c.room); }));
    const roomTop = Math.max(0, ...Object.values(roomVisits));
    const topRooms = Object.entries(roomVisits).filter(([, n]) => n === roomTop && n > 0).map(([r]) => r).sort();
    const roomList = topRooms.map((room) => ({ room, classes: [...new Set(classes.filter((c) => c.room === room).map((c) => courseNo(c.code)))] }));
    const topRoom = topRooms[0] || top.code;

    // Faculty: class time with each instructor this term, most first. Courses and meetings
    // per week come from one typical week. Shares are of all class time with a known
    // instructor, whole numbers that sum to 100 (as with buildings).
    Object.values(byWeekday).forEach((w) => w.list.forEach((c) => c.faculty.forEach((f) => {
      const x = fac(f); x.courses.add(courseNo(c.code)); x.perWeek++;
    })));
    // Online courses have no meeting times: estimated from credits, one 50-minute period a
    // week per credit, for every teaching week of the term (teaching days / 5).
    const onlineFac = [];
    (input.courses || []).filter((c) => c.online).forEach((c) => {
      const credits = Math.max(0, Number(c.credits) || 0);
      instructors(c.instructor).forEach((f) => {
        const x = fac(f);
        x.mins += credits * ONLINE_MIN_PER_CREDIT * weeks; x.courses.add(courseNo(c.code)); x.perWeek += credits; x.online = true;
        onlineFac.push(`${c.code} · ${f.short} · ${c.credits} cr x ${ONLINE_MIN_PER_CREDIT} min x ${round1(weeks)} wk`);
      });
    });
    // Ranked by the hours shown, so two professors at the same whole hour are a tie (three
    // credits meet 150 minutes a week whether MWF or TR, so ties are common). Ties are listed
    // A to Z: nobody wins one by a minute or by the alphabet.
    const facultyList = shares(Object.values(facInfo).map((x) => ({ name: x.short, full: x.full, last: x.last, hours: Math.round(x.mins / 60), mins: x.mins,
      courses: [...x.courses].sort(), perWeek: x.perWeek, online: x.online })))
      .sort((a, b) => b.hours - a.hours || a.last.localeCompare(b.last, 'en', { sensitivity: 'base' }));
    const prof = facultyList[0] || null;
    const tied = prof ? facultyList.filter((x) => x.hours === prof.hours).length : 0;
    facultyList.forEach((x, i) => { x.top = i < tied; });

    // Marathon: busiest walking weekday gives the route drawn on the slide.
    const miles = feet / FEET_PER_MILE;
    const walkDay = Object.entries(byWeekday).sort((a, b) => b[1].feet - a[1].feet)[0];
    const route = (walkDay && walkDay[1].route.length > 1 ? walkDay[1].route : [top.code])
      .map((code) => ({ code }));

    const chapel = chapelStats(input.chapel || {}, term);
    const build = buildStats(classes, input.credits || {}, input.courses);
    build.time = timeStats(build.semesterEstimate, input.semester, term.label, input.classLevel);
    // Credits done after this term (an early graduate): this is the last semester, whatever
    // the class level says. A year the student picked is kept.
    if (build.creditsLeft <= 0 && build.time.source !== 'picked') {
      Object.assign(build.time, { left: 0, percent: 100, finalTerm: termTitleOf(term.label) || build.time.finalTerm, graduating: true });
    }
    // The pain index reads one typical week, so terms of different lengths compare fairly.
    const week = Object.values(byWeekday);
    // Busiest day by number of classes (a 75-minute Tue/Thu class is still one class).
    const busiest = Object.entries(byWeekday).sort((a, b) => b[1].list.length - a[1].list.length || b[1].mins - a[1].mins)[0];
    const pain = painIndex({
      eightAMs: week.reduce((n, w) => n + w.list.filter((c) => c.start < 8 * 60 + 30).length, 0),
      saturdays: byWeekday[6].list.length,
      // 8 AM and Saturday classes are one part: a class that is both counts once
      earlyOrSat: Object.entries(byWeekday).reduce((n, [wd, w]) => n + w.list.filter((c) => c.start < 8 * 60 + 30 || wd === '6').length, 0),
      fridayPMs: byWeekday[5].list.filter((c) => c.start >= 12 * 60).length,
      awkwardGaps: week.reduce((n, w) => n + w.awkward, 0),
      awkwardRange: `${AWKWARD_GAP[0]} to ${awkwardMax(home)} min`,
      walkMiles: week.reduce((n, w) => n + w.feet, 0) / FEET_PER_MILE,
      credits: build.inProgress, // this term's courses, online ones included
      busiestClasses: busiest ? busiest[1].list.length : 0,
      busiestDay: busiest ? weekdayName(Number(busiest[0])).replace(/^(.)(.*)$/, (m, f, r) => f + r.toLowerCase()) : '',
    });

    // How the numbers were reached, for the live log (Settings > Help > Open live log).
    const hhmm = (m) => `${Math.floor(m / 60)}:${pad(m % 60)}`;
    const trace = {
      teachingDays: weekdays.length, saturdaysCounted: days.length - weekdays.length, termDates: `${term.start} to ${term.end}`, breaks: term.breaks || [], calendar: term.calendar || 'given',
      walkRule: home ? `home ${home}: hall -> first class, last class -> hall, home for gaps >= ${HOME_GAP_MIN} min, other gaps walked directly`
        : `back-to-back only: gaps <= ${BACK_TO_BACK_MIN} min between different buildings`,
      week: Object.entries(byWeekday).filter(([, w]) => w.list.length).map(([wd, w]) => ({
        day: weekdayName(Number(wd)),
        classes: w.list.map((c) => `${c.code} · ${c.room} (${c.bldg}) · ${hhmm(c.start)}-${hhmm(c.end)}`),
        route: w.route.join(' -> '), walkFeet: w.feet, awkwardGaps: w.awkward, classMinutes: w.mins,
      })),
      roomVisitsPerWeek: roomVisits,
      // rooms whose building is not on the campus map (a new registrar code, or one off the map)
      unmappedRooms: [...new Set(classes.filter((c) => !NO_PLACE.test(c.bldg) && !placeOf(c.bldg)).map((c) => c.room))],
      buildingMinutesThisTerm: bldgMins,
      facultyMinutesThisTerm: Object.fromEntries(Object.entries(facInfo).map(([k, x]) => [k, Math.round(x.mins)])),
      onlineFacultyEstimate: onlineFac,
      onlineCourses: (input.courses || []).filter((c) => c.online).map((c) => c.code),
    };
    return {
      student: { first: String((input.student || {}).first || 'Student') },
      term: { label: String(term.label || 'THIS TERM'), teachingDays: weekdays.length },
      hours: {
        total: Math.round(hours), weekly: round1(weeklyHours), meetings,
        straightDays: round1(hours / 24),
        eightAMs, fridayPMs,
        longestDay: longest ? { weekday: weekdayName(Number(longest[0])), hours: round1(longest[1].mins / 60), span: round1(longest[1].span / 60) } : null,
        busiestDay: busiest ? { weekday: weekdayName(Number(busiest[0])), classes: busiest[1].list.length, hours: round1(busiest[1].mins / 60) } : null,
      },
      buildings: { list: buildings, top: top.code, topName: top.name, topPct: top.pct || 0, topRoom,
        topRooms: roomList, tie: roomList.length > 1, topRoomVisits: roomTop,
        topRoomClasses: roomList.length ? roomList[0].classes : [] },
      // the guess card's buttons, shuffled by the record itself so the same record always
      // shows the same order
      guess: (() => { const r = seeded(seedOf(input)); return { hours: hoursGuess(Math.round(hours), r), building: buildingGuess(buildings, r) }; })(),
      faculty: { list: facultyList, top: prof, missing: !prof, tied, tie: tied > 1,
        // with a tie, each tied professor's share of class time, the same for all of them
        tieShare: tied > 1 ? Math.round((prof.hours * 100) / Math.max(1, facultyList.reduce((n, x) => n + x.hours, 0))) : null },
      marathon: {
        miles: round1(miles), feet: Math.round(feet), route,
        routeDay: walkDay ? weekdayName(Number(walkDay[0])) : '',
        comparison: miles >= MARATHON ? `${round1(miles / MARATHON)} marathons`
          : miles >= MARATHON / 2 ? `${round1(miles / (MARATHON / 2))} half marathons`
          : miles >= QUAD_LAP_MI * 1.5 ? `${Math.round(miles / QUAD_LAP_MI)} laps of the Quad`
          : miles > 0 ? 'about one lap of the Quad' : '',
        marathons: round1(miles / MARATHON),
        home, homeName: home ? buildingName(home) : null,
        // the comparison split for a tile: big figure and what it counts
        equiv: miles >= MARATHON ? { n: round1(miles / MARATHON), what: 'marathons' }
          : miles >= MARATHON / 2 ? { n: round1(miles / (MARATHON / 2)), what: 'half marathons' }
            : miles > 0 ? { n: Math.max(1, Math.round(miles / QUAD_LAP_MI)), what: 'Quad laps' } : null,
        weekMiles: round1(Object.values(byWeekday).reduce((n, w) => n + w.feet, 0) / FEET_PER_MILE),
      },
      chapel, build, pain, trace,
    };
  }

  // Each item's share of the total `mins`, as whole percents that add up to exactly 100
  // (largest remainder). Returns the list; `mins` stays for sorting and the live log.
  function shares(list) {
    const total = list.reduce((n, x) => n + x.mins, 0) || 1;
    list.forEach((x) => { x.raw = (x.mins / total) * 100; });
    wholePercents(list);
    return list;
  }
  function wholePercents(list) {
    let left = 100;
    list.forEach((b) => { b.pct = Math.floor(b.raw); left -= b.pct; });
    [...list].sort((a, b) => (b.raw - b.pct) - (a.raw - a.pct)).slice(0, Math.max(0, left)).forEach((b) => { b.pct++; });
    list.forEach((b) => { delete b.raw; });
  }

  function weekdayName(n) { return ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][n] || ''; }

  // Fraction of the term elapsed on a date (0..1).
  function termProgress(term, when) {
    const a = parseDate(term.start).getTime(); const b = parseDate(term.end).getTime();
    const t = when ? parseDate(when).getTime() : Date.now();
    if (!(b > a)) return 1;
    return Math.min(1, Math.max(0, (t - a) / (b - a)));
  }

  // Every rank, best first, with the rule that earns it (shown on the chapel slide).
  const CHAPEL_TIERS = [
    { tier: 'GRANDMASTER', rule: '4 or more over the requirement' },
    { tier: 'DIAMOND', rule: '1 to 3 over the requirement' },
    { tier: 'GOLD', rule: 'Requirement met exactly' },
    { tier: 'SILVER', rule: 'Short, but on pace for the date' },
    { tier: 'BRONZE', rule: 'Short and behind pace' },
  ];

  function chapelStats(ch, term) {
    const attended = Math.max(0, Number(ch.attended) || 0);
    const required = Math.max(1, Number(ch.required) || 16);
    // Ranked on the count alone: myGCC lists how many chapels, not when each one happened.
    // The date only says how far into the term we are, for students not done yet.
    const now = termProgress(term, term.asOf);
    const done = attended >= required;
    const margin = attended - required;
    let archetype; let line; let tier;
    // Copy: the fact, then stop (no nicknames). Approved wording.
    if (margin >= 4) {
      archetype = 'Well ahead'; tier = 'GRANDMASTER';
      line = `${margin} more than required.`;
    } else if (margin >= 1) {
      archetype = 'Ahead'; tier = 'DIAMOND';
      line = `${margin} more than required.`;
    } else if (margin === 0) {
      archetype = 'Exactly enough'; tier = 'GOLD';
      line = `${attended} of ${required}. No spare.`;
    } else if (attended >= Math.floor(required * now)) {
      archetype = 'On pace'; tier = 'SILVER';
      line = `${-margin} remaining.`;
    } else if (now > 0.75) {
      archetype = 'Behind'; tier = 'BRONZE';
      line = `${-margin} remaining, few dates left.`;
    } else {
      archetype = 'Behind schedule'; tier = 'BRONZE';
      line = `${-margin} remaining. Still possible.`;
    }
    return { attended, required, done, archetype, tier, line, missing: !!ch.missing, termProgress: round1(now * 100) };
  }

  // Time through school on an 8-semester, four-year plan. The student can set their
  // semester (`picked`, 1-8); otherwise it is the estimate from credits.
  const YEARS = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
  function semesterName(n) { return `${YEARS[Math.ceil(n / 2) - 1]}, ${n % 2 ? 'first' : 'second'} semester`; }
  function timeStats(estimate, picked, label, classLevel) {
    const m = /^(FALL|SPRING)\s*'(\d\d)/i.exec(String(label || ''));
    const season = m ? m[1].toUpperCase() : null;
    // A fall term is a first semester of a year (1, 3, 5, 7), spring a second (2, 4, 6, 8).
    const fits = (n) => !season || (season === 'FALL' ? n % 2 === 1 : n % 2 === 0);
    const options = [1, 2, 3, 4, 5, 6, 7, 8].filter(fits);
    const nearest = options.reduce((a, b) => (Math.abs(b - estimate) < Math.abs(a - estimate) ? b : a));
    // Order of trust: the student's own pick, then the class level myGCC shows, then credits.
    const lvl = YEARS.findIndex((y) => y.toLowerCase() === String(classLevel || '').toLowerCase());
    const fromRecord = lvl >= 0 ? options.find((n) => Math.ceil(n / 2) === lvl + 1) : undefined;
    const p = Number(picked);
    const ok = options.includes(p);
    const semester = ok ? p : fromRecord || nearest;
    const source = ok ? 'picked' : fromRecord ? 'myGCC' : 'credits';
    const left = 8 - semester;
    // Final term: step forward from this term, fall -> spring -> fall.
    let finalTerm = null;
    if (m) {
      let se = season; let yr = Number(m[2]);
      for (let i = 0; i < left; i++) { if (se === 'FALL') { se = 'SPRING'; yr++; } else se = 'FALL'; }
      finalTerm = `${se === 'FALL' ? 'Fall' : 'Spring'} '${String(yr).padStart(2, '0')}`;
    }
    return { semester, source, estimated: source === 'credits', options, percent: Math.round((semester / 8) * 1000) / 10, left, finalTerm,
      name: semesterName(semester), year: YEARS[Math.ceil(semester / 2) - 1] };
  }

  // Credits this term by department (course prefix). `courses` lists every course,
  // online ones included (they have no meeting times, so they are not in `classes`).
  function buildStats(classes, credits, courses) {
    const earned = Number(credits.earned) || 0;
    const list = Array.isArray(courses) && courses.length
      ? courses.map((c) => ({ prefix: String(c.code || '').trim().toUpperCase().split(/\s+/)[0] || '????', credits: Math.max(0, Number(c.credits) || 0) }))
      : classes;
    const listed = list.reduce((s, c) => s + c.credits, 0);
    const inProgress = listed > 0 ? listed : Number(credits.inProgress) || 0; // this term's courses first
    const required = Number(credits.required) || 128;
    const byPrefix = {};
    for (const c of list) if (c.credits > 0) byPrefix[c.prefix] = (byPrefix[c.prefix] || 0) + c.credits;
    const total = Object.values(byPrefix).reduce((s, n) => s + n, 0) || 1;
    const mix = Object.entries(byPrefix).sort((a, b) => b[1] - a[1])
      .map(([prefix, n]) => ({ prefix, label: prefix, credits: round1(n), raw: (n / total) * 100 }));
    wholePercents(mix);
    return {
      earned, inProgress, required, mix,
      percentDone: Math.min(100, Math.round(((earned + inProgress) / required) * 100)),
      // Semesters through this one, on an 8-semester plan, estimated from credits earned
      // before this term (myGCC does not say which semester a student is in).
      semesterEstimate: earned / (required / 8) + 1, // unrounded; timeStats() fits it to the season
      creditsLeft: Math.max(0, required - earned - inProgress),
    };
  }

  // ---- schedule pain index -------------------------------------------------------------
  // A fixed rubric, 0-100, from one typical week. The same schedule always scores the same.
  //   part          points                                        cap
  //   eightAMs      6 per class starting before 8:30 or on a Saturday (once if both)   30
  //   fridayPMs     5 per Friday class from noon                   10
  //   awkwardGaps   3 per 50-180 minute gap (50-89 with a home hall) 15
  //   walking       5 per mile walked between classes              15
  //   load          credit hours: 12 = 1 point up to 18 = 20; under 12 (part-time) = 0   20
  //   busiestDay    2.5 per class past two on the busiest day; six classes = 10   10
  const PAIN_PARTS = [
    { key: 'eightAMs', label: '8:00 AM and Saturday', cap: 30, pts: (p) => (p.earlyOrSat ?? p.eightAMs) * 6,
      raw: (p) => (p.saturdays ? `${p.earlyOrSat} per week (${p.saturdays} on Saturday)` : `${p.eightAMs} per week`) },
    { key: 'fridayPMs', label: 'Friday afternoons', cap: 10, pts: (p) => p.fridayPMs * 5, raw: (p) => `${p.fridayPMs} per week` },
    { key: 'awkwardGaps', label: 'Awkward gaps', cap: 15, pts: (p) => p.awkwardGaps * 3, raw: (p) => `${p.awkwardGaps} per week (${p.awkwardRange || '50 to 180 min'})` },
    { key: 'walking', label: 'Walking', cap: 15, pts: (p) => p.walkMiles * 5, raw: (p) => `${round1(p.walkMiles)} mi / week` },
    { key: 'load', label: 'Credit load', cap: 20, pts: (p) => (p.credits < 12 ? 0 : 1 + ((Math.min(p.credits, 18) - 12) * 19) / 6),
      raw: (p) => (p.credits < 12 ? `${round1(p.credits)} credits (part-time)` : `${round1(p.credits)} credits`) },
    { key: 'busiestDay', label: 'Busiest day', cap: 10, pts: (p) => Math.max(0, p.busiestClasses - 2) * 2.5,
      raw: (p) => `${p.busiestClasses} ${p.busiestClasses === 1 ? 'class' : 'classes'} (${p.busiestDay})` },
  ];
  const PAIN_BANDS = [[80, 'Punitive'], [60, 'Severe'], [40, 'Demanding'], [20, 'Moderate'], [0, 'Light']];
  const painBand = (score) => PAIN_BANDS.find(([min]) => score >= min)[1];

  function painIndex(p) {
    const parts = PAIN_PARTS.map((d) => ({ key: d.key, label: d.label, rule: d.rule, raw: d.raw(p), cap: d.cap, points: Math.round(Math.min(d.cap, Math.max(0, d.pts(p)))) }));
    const score = parts.reduce((n, x) => n + x.points, 0);
    return { score, band: painBand(score), parts, week: {
      eightAMs: p.eightAMs, fridayPMs: p.fridayPMs, awkwardGaps: p.awkwardGaps, walkMiles: round1(p.walkMiles),
    } };
  }

  // ---- dashboard cache -> input ---------------------------------------------------------
  // schedule: lib.js parseSchedule() { term, courses: [{ code, title, credits, meetings: [{ days: [1,3,5], start, end, room }], start, end }] }
  // chapel:   chapel.js (the frame)  { required, attended, special, rollover, remaining }
  // standing: content.js loadStanding { earned, needed, inProgress, totalCredits }
  // FALL '26 -> Fall '26
  const termTitleOf = (label) => String(label || '').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
  function termLabel(t) {
    const m = /(fall|spring|winter|summer|may)\D*(\d{4})/i.exec(String(t || ''));
    return m ? `${m[1].toUpperCase()} '${m[2].slice(2)}` : 'THIS TERM';
  }
  // ---- Grove City's academic calendar ---------------------------------------------------
  // myGCC does not publish the calendar, so it is written out here from the registrar's
  // calendars (gcc.edu/Portals/0/2025-2026-Calendar.pdf, 2026-2027, 2027-2028). Add each
  // new year when it is published. `off`: days with no day classes, both ends included.
  // `lastClass`: the last day of classes; the study day and final exams after it are not
  // class days. Terms not listed fall back to calendarRules(), which needs no updating.
  const GCC_CALENDAR = {
    "FALL '25": { start: '2025-08-25', lastClass: '2025-12-10',
      off: [['2025-09-01', '2025-09-01'], ['2025-10-16', '2025-10-19'], ['2025-11-22', '2025-11-30']] },
    "SPRING '26": { start: '2026-01-12', lastClass: '2026-04-29',
      off: [['2026-02-28', '2026-03-08'], ['2026-04-02', '2026-04-06']] },
    "FALL '26": { start: '2026-08-24', lastClass: '2026-12-09',
      off: [['2026-09-07', '2026-09-07'], ['2026-10-15', '2026-10-18'], ['2026-11-21', '2026-11-29']] },
    "SPRING '27": { start: '2027-01-11', lastClass: '2027-04-28',
      off: [['2027-02-20', '2027-02-28'], ['2027-03-25', '2027-03-29']] },
    "FALL '27": { start: '2027-08-23', lastClass: '2027-12-08',
      off: [['2027-09-06', '2027-09-06'], ['2027-10-14', '2027-10-17'], ['2027-11-20', '2027-11-28']] },
    "SPRING '28": { start: '2028-01-10', lastClass: '2028-04-26',
      off: [['2028-02-26', '2028-03-05'], ['2028-04-13', '2028-04-17']] },
  };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  // Easter Sunday (Gregorian, anonymous algorithm).
  function easter(y) {
    const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
    const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
    const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
    const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
    const m = Math.floor((a + 11 * h + 22 * l) / 451);
    const month = Math.floor((h + l - 7 * m + 114) / 31); const day = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, month - 1, day);
  }
  // A term the table does not list, so nobody has to update anything each year. Grove
  // City's calendar keeps one shape, worked out from the year alone (every term in the
  // table fits it; tests/wrapped.test.js checks each one):
  //   fall classes begin      the 4th Monday of August
  //   spring classes begin    the 2nd Monday of January
  //   last day of classes     107 days after the first Monday (a Wednesday)
  //   finals                  study day the next day, exams Thursday to Tuesday
  //   Labor Day               the first Monday of September
  //   fall break              Thursday to Sunday of week 8
  //   Thanksgiving recess     the Saturday before Thanksgiving to the Sunday after
  //   winter break            the day after fall finals to the day before spring classes
  //   spring break            Saturday to Sunday around week 8 (it has moved between weeks
  //                           7 and 8; a full week removes one of each weekday either way,
  //                           so every count comes out the same)
  //   Easter recess           Thursday before Easter to Easter Monday (day classes)
  //   summer                  the day after spring finals to the day before fall classes
  const CLASS_SPAN_DAYS = 107;
  const nthMonday = (y, month, n) => { const d1 = new Date(y, month, 1); return addDays(d1, ((8 - d1.getDay()) % 7) + (n - 1) * 7); };
  const termStart = (season, y) => (season === 'FALL' ? nthMonday(y, 7, 4) : nthMonday(y, 0, 2));
  function gccTerm(season, y) {
    const mon = termStart(season, y);
    const last = addDays(mon, CLASS_SPAN_DAYS);
    const finals = [addDays(last, 1), addDays(last, 6)]; // study day Thursday, exams to Tuesday
    const named = [];
    const add = (name, a, b) => named.push({ name, from: iso(a), to: iso(b), inTerm: iso(b) >= iso(mon) && iso(a) <= iso(last) });
    if (season === 'FALL') {
      const labor = nthMonday(y, 8, 1); add('Labor Day', labor, labor);
      add('Fall break', addDays(mon, 52), addDays(mon, 55));
      const nov1 = new Date(y, 10, 1); const thanks = addDays(nov1, ((4 - nov1.getDay() + 7) % 7) + 21);
      add('Thanksgiving recess', addDays(thanks, -5), addDays(thanks, 3));
      add('Winter break', addDays(finals[1], 1), addDays(termStart('SPRING', y + 1), -1));
    } else {
      add('Spring break', addDays(mon, 47), addDays(mon, 55));
      const e = easter(y); add('Easter recess', addDays(e, -3), addDays(e, 1));
      add('Summer', addDays(finals[1], 1), addDays(termStart('FALL', y), -1));
    }
    named.sort((a, b) => (a.from < b.from ? -1 : 1));
    return { start: iso(mon), lastClass: iso(last), finals: finals.map(iso), named,
      off: named.filter((r) => r.inTerm).map((r) => [r.from, r.to]) };
  }
  // The term for a set of course dates with no term name: the term whose first week holds
  // the first course date, cut short at the last course date if that is earlier.
  function calendarRules(start, end) {
    const s0 = parseDate(start);
    const season = s0.getMonth() >= 6 ? 'FALL' : 'SPRING';
    const t = gccTerm(season, s0.getFullYear());
    const stop = end && end < t.lastClass ? end : t.lastClass;
    const from = start > t.start ? start : t.start;
    return { start: from, end: stop, breaks: t.off.filter((r) => r[1] >= from && r[0] <= stop), named: t.named };
  }
  function fromCache(c, opts) {
    const o = opts || {};
    const sched = (c && c.schedule) || {};
    const courses = (sched.courses || []).filter((x) => !/drop|withdr/i.test(x.status || ''));
    const classes = [];
    courses.forEach((x) => (x.meetings || []).forEach((m, k) => classes.push({
      code: x.code, title: x.title, credits: k === 0 ? x.credits : 0,
      days: m.days, start: m.start, end: m.end, room: m.room || x.room, instructor: x.instructor || '',
    })));
    const day = (v) => (v ? iso(new Date(v)) : null);
    const starts = courses.map((x) => day(x.start)).filter(Boolean).sort();
    const ends = courses.map((x) => day(x.end)).filter(Boolean).sort();
    const today = o.today ? new Date(o.today) : new Date();
    const label = termLabel(sched.term);
    const cal = GCC_CALENDAR[label];
    // The registrar's calendar when the term is listed (first day of classes to the last,
    // finals left out); otherwise the course dates myGCC shows and the fixed-rule breaks.
    // Order of trust: the registrar's table, then the calendar's usual shape for the term
    // name (FALL '31), then the same shape fitted to the course dates.
    const lm = /^(FALL|SPRING) '(\d\d)$/.exec(label);
    const shape = !cal && lm ? gccTerm(lm[1], 2000 + Number(lm[2])) : null;
    const courseStart = starts[0] || iso(new Date(today.getFullYear(), today.getMonth() - 3, today.getDate()));
    const rules = cal || shape ? null : calendarRules(courseStart, ends[ends.length - 1] || null);
    const pick = cal ? { start: cal.start, end: cal.lastClass, breaks: cal.off.map((r) => r.slice()) }
      : shape ? { start: shape.start, end: shape.lastClass, breaks: shape.off } : rules;
    const { start, end, breaks } = pick;

    const ch = (c && c.chapel) || null;
    let chapel = null;
    if (ch && ch.required != null) {
      const required = Number(ch.required) || 0;
      // Count the parts myGCC lists. "Remaining" stops at 0 once the requirement is met, so
      // it only gives a count while it is above 0; at 0 it means "at least the requirement".
      const parts = (Number(ch.attended) || 0) + (Number(ch.special) || 0) + (Number(ch.rollover) || 0);
      const left = ch.remaining == null || Number.isNaN(Number(ch.remaining)) ? null : Number(ch.remaining);
      const fromLeft = left == null ? 0 : left > 0 ? required - left : required;
      chapel = { required, attended: Math.max(0, parts, fromLeft) };
    }
    const sg = (c && c.standing) || {};
    const termCredits = courses.reduce((n, x) => n + (Number(x.credits) || 0), 0); // online courses included
    // This term's credits come from this term's schedule. The degree page's "in progress"
    // also counts courses already registered for next term, so it is only a fallback.
    const inProgress = termCredits > 0 ? termCredits : Number(sg.inProgress) || 0;
    const earned = Number(sg.earned) || 0;
    // Program total: the degree page's "Total Credits = 128" row, whose Hours Needed column
    // holds the same total (the requirement, not what is left). Only a figure smaller than
    // the credits already earned cannot be a total; that one is read as what is left.
    const needed = Number(sg.needed) || 0;
    const required = Number(sg.totalCredits) || (needed <= 0 ? 128 : needed >= earned ? needed : earned + needed);
    const termOut = label !== 'THIS TERM' ? label : `${Number(start.slice(5, 7)) >= 6 ? 'FALL' : 'SPRING'} '${start.slice(2, 4)}`;
    return {
      student: { first: String(o.first || 'Student') },
      // No term name on the schedule: name it from the first day of classes (Aug -> FALL).
      term: { label: termOut, start, end, breaks, asOf: iso(today), calendar: cal ? 'registrar' : shape ? 'usual shape' : 'usual shape, from course dates' },
      classes,
      courses: courses.map((x) => ({ code: x.code, credits: Number(x.credits) || 0, online: !(x.meetings || []).length, instructor: x.instructor || '' })),
      classLevel: (c && c.standing && c.standing.classLevel) || null,
      chapel: chapel || { attended: 0, required: 16, missing: true },
      credits: { earned, inProgress, required },
      ...(nextTerm(c && c.next, termOut) ? { next: nextTerm(c.next, termOut) } : {}),
    };
  }

  // Next term's courses, from the schedule page's next term (content.js loadNextSchedule).
  // Null unless it is a fall or spring term after this one with at least one course.
  // Rooms and instructors ride along in the link like this term's; the site keeps only the
  // course codes, titles and credits (docs/WRAPPED_RECORD.md).
  const termKey = (label) => { const m = /^(FALL|SPRING) '(\d\d)$/.exec(label || ''); return m ? Number(m[2]) * 2 + (m[1] === 'FALL' ? 1 : 0) : null; };
  function nextTerm(n, thisLabel) {
    if (!n || !Array.isArray(n.courses)) return null;
    const label = termLabel(n.asked || n.term);
    if (n.term && n.asked && termLabel(n.term) !== label) return null; // the page showed another term
    const k = termKey(label); const now = termKey(thisLabel);
    if (k == null || (now != null && k <= now)) return null;
    const courses = n.courses.filter((x) => x && x.code && !/drop|withdr/i.test(x.status || '')).slice(0, 15).map((x) => ({
      code: String(x.code), title: String(x.title || '').slice(0, 80), credits: Number(x.credits) || 0, online: !(x.meetings || []).length,
      meetings: (x.meetings || []).map((m) => ({ days: m.days, start: m.start, end: m.end, room: m.room || x.room || '' })),
      instructor: x.instructor || '',
    }));
    if (!courses.length) return null;
    const m = /^(FALL|SPRING) '(\d\d)$/.exec(label);
    const cal = GCC_CALENDAR[label] || gccTerm(m[1], 2000 + Number(m[2]));
    return { label, start: cal.start, end: cal.lastClass, courses };
  }

  // ---- the record: the one JSON every card is drawn from ---------------------------------
  // record() takes the input shape above (from fromCache, a test, or GCCXWrapped.open({ raw }))
  // and returns a plain, versioned JSON copy with every field compute() reads filled in:
  // the date the term is measured on (term.asOf) and the two choices made on the cards
  // (home, semester). compute(record) reads nothing else (no clock, no random numbers), so
  // the same record always gives the same Wrapped.
  const RECORD_VERSION = 1;
  // A last name as the welcome bar shows it: letters, with apostrophes, hyphens or spaces inside.
  const LAST_NAME_RE = /^\p{L}[\p{L}'’ .-]{0,39}$/u;
  const ACCOUNT_RE = /^[A-Za-z0-9_-]{22}$/;
  function record(input, o = {}) {
    const x = JSON.parse(JSON.stringify(input || {}));
    const term = x.term || {};
    const asOf = term.asOf || (o.today ? iso(new Date(o.today)) : iso(new Date()));
    return {
      version: RECORD_VERSION,
      student: { first: String((x.student || {}).first || 'Student'), ...(x.student && x.student.classYear ? { classYear: x.student.classYear } : {}),
        ...(x.student && typeof x.student.lastInitial === 'string' && /^\p{L}$/u.test(x.student.lastInitial) ? { lastInitial: x.student.lastInitial.toUpperCase() } : {}),
        ...(x.student && typeof x.student.last === 'string' && LAST_NAME_RE.test(x.student.last.trim()) ? { last: x.student.last.trim() } : {}) },
      // A random ID made once per browser (wrapped.js); the Compare online site's account key.
      ...(typeof x.account === 'string' && ACCOUNT_RE.test(x.account) ? { account: x.account } : {}),
      term: { ...term, asOf },
      classes: x.classes || [],
      courses: x.courses || [],
      classLevel: x.classLevel || null,
      chapel: x.chapel || null,
      credits: x.credits || null,
      home: homeCode(x.home),
      semester: x.semester || null,
      ...(x.next && Array.isArray(x.next.courses) && x.next.courses.length ? { next: x.next } : {}),
    };
  }
  // A number from the record's text, and a small seeded random source (mulberry32) from it.
  function seedOf(input) {
    const t = JSON.stringify([input.classes || [], (input.term || {}).label || '']);
    let h = 2166136261;
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function seeded(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // ---- story extras: the building guess and the thank-you email ----------------------------
  // Three buttons for "Which building did you spend the most time in?": the top building and
  // two others, from the schedule first, then the campus map's class buildings. In a random
  // order (`rand` returns 0..1; tests pass their own). Null when there is only one building:
  // nothing to guess.
  function buildingGuess(buildings, rand = Math.random) {
    const list = (buildings || []).filter((b) => b && b.code);
    if (list.length < 2) return null;
    const m = campus();
    const known = new Set(list.map((b) => b.code));
    const extra = m ? Object.entries(m.places).filter(([code, p]) => p.kind === 'class' && !known.has(code)).map(([code]) => ({ code, name: buildingName(code) })) : [];
    const options = [...list.slice(0, 3), ...extra].slice(0, 3).map((b) => ({ code: b.code, name: b.name || buildingName(b.code) }));
    for (let i = options.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [options[i], options[j]] = [options[j], options[i]]; }
    return { answer: list[0].code, options };
  }

  // Four numbers for "How many hours did you spend in class?": the real total and three
  // decoys no more than 10% away from it (at least 3 hours away for a small total, where 10%
  // would leave too few whole numbers). Decoys keep a little space between them so no two
  // read alike, and are drawn above and below at random, so the answer sits anywhere in the
  // list. Shown smallest first. Null for 0 hours.
  const HOURS_GUESS_SPREAD = 0.1;
  function hoursGuess(total, rand = Math.random) {
    const n = Math.round(Number(total) || 0);
    if (n <= 0) return null;
    const span = Math.max(3, Math.floor(n * HOURS_GUESS_SPREAD));
    const pool = [];
    for (let v = Math.max(1, n - span); v <= n + span; v++) if (v !== n) pool.push(v);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const pick = (gap) => pool.reduce((out, v) => (out.length < 3 && [n, ...out].every((w) => Math.abs(w - v) >= gap) ? [...out, v] : out), []);
    let decoys = pick(Math.max(1, Math.round(n * 0.025)));
    if (decoys.length < 3) decoys = pick(1);
    return { answer: String(n), options: [n, ...decoys].sort((a, b) => a - b) };
  }

  // The "Send a thank-you" draft, in the student's words. No address: myGCC lists names only,
  // so the To line is left for the student (the campus directory finds the name).
  function thanksEmail(prof, first, tie) {
    const subject = 'Thank you for this semester';
    const line = tie ? "I spent as much time in your class as in anyone's this term."
      : "I spent more time in your class than in anyone else's this term.";
    const sign = first && first !== 'Student' ? `\n\n${first}` : '';
    const body = `${prof.name},\n\nThank you for a great semester. ${line}${sign}`;
    return { subject, body, href: `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` };
  }

  // ---- on/off windows -------------------------------------------------------------------
  // [{ from: 'MM-DD', until: 'MM-DD' }], both days included, every year. A window whose
  // `until` is earlier than `from` runs across New Year (12-01 to 01-09).
  function isAvailable(windows, when) {
    const d = when ? new Date(when) : new Date();
    const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return (windows || []).some((w) => {
      if (!/^\d\d-\d\d$/.test(w.from || '') || !/^\d\d-\d\d$/.test(w.until || '')) return false;
      return w.from <= w.until ? md >= w.from && md <= w.until : md >= w.from || md <= w.until;
    });
  }

  // ---- Compare online link (docs/WRAPPED_RECORD.md) --------------------------------------
  // https://gccwrapped.mccants.link/w#w1.<release>.<payload>.<sig>
  // payload: JSON -> UTF-8 -> raw DEFLATE -> base64url. sig: HMAC-SHA256 over
  // "w1.<release>.<payload>" with the build's link key, first 16 bytes, base64url.
  // Runs in the background worker, which holds the key (link-key.json, never committed).
  const LINK_ORIGIN = 'https://gccwrapped.mccants.link';
  // Firefox's data collection types for what the link carries: the student's name, and course,
  // room and schedule details read from myGCC. Optional in the Firefox manifest (scripts/pack.js),
  // asked for on src/compare/consent.html. Chrome has no such permission.
  const COMPARE_DATA = ['personallyIdentifyingInfo', 'websiteContent'];
  const b64url = (bytes) => { let bin = ''; for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  async function linkToken(rec, release, key) {
    if (!rec || rec.version !== RECORD_VERSION || !ACCOUNT_RE.test(rec.account || '')) throw new Error('record has no account');
    if (!/^\d+\.\d+\.\d+$/.test(release || '')) throw new Error('bad release');
    if (!key) throw new Error('no link key');
    const bytes = new TextEncoder().encode(JSON.stringify(rec));
    const packed = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    const signed = `w1.${release}.${b64url(packed)}`;
    const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(signed))).slice(0, 16);
    return `${signed}.${b64url(sig)}`;
  }
  async function compareLink(rec, release, key) { return `${LINK_ORIGIN}/w#${await linkToken(rec, release, key)}`; }
  // 16 random bytes, base64url: 22 characters.
  function newAccountId() { return b64url(crypto.getRandomValues(new Uint8Array(16))); }

  const api = { record, compareLink, linkToken, newAccountId, LINK_ORIGIN, COMPARE_DATA, RECORD_VERSION, hoursGuess, HOURS_GUESS_SPREAD, buildingGuess, thanksEmail, GCC_CALENDAR, gccTerm, calendarRules, easter, semesterName, buildingName, homes, HOME_GAP_MIN, isAvailable, CHAPEL_TIERS, compute, fromCache, termLabel, PAIN_PARTS, building, distance, minutes, daysOf, teachingDays };
  root.GCCXWrappedStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
