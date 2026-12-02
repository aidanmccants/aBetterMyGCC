// GCC Wrapped: turns sparse portal data (a class schedule, a chapel count, credit totals)
// into the numbers the story slides show. Pure functions, no DOM, so a content script can
// call compute() on scraped data and Node can test it (tests/wrapped.test.js).
// fromCache() turns the dashboard's cached records (schedule, chapel, standing) into this shape.
//
// Input shape (see MOCK_STUDENT in wrapped.js for a full example):
//   {
//     student:  { first: 'Jordan', classYear: 2028 },
//     term:     { label: "FALL '26", start: '2026-08-26', end: '2026-12-11',
//                 breaks: [['2026-10-16', '2026-10-19'], ...], asOf: '2026-12-02' },
//     classes:  [{ code: 'ECON 201 A', title: '...', credits: 3, days: 'MWF',
//                  start: '08:00', end: '08:50', room: 'HAL 103' }, ...],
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
  // How room strings from myGCC spell each building.
  const ALIASES = {
    HAL: 'HAL', HALL: 'HAL', HAAL: 'HAL',
    STEM: 'STEM', SH: 'STEM',
    ROCK: 'ROCK', RH: 'ROCK', ROCKWELL: 'ROCK',
    HOYT: 'HOYT', HH: 'HOYT',
    PEW: 'PEW', PFAC: 'PEW', FAC: 'PEW',
    CRAW: 'CRAW', CH: 'CRAW', CRAWFORD: 'CRAW',
    CHAPEL: 'CHAPEL', HARB: 'CHAPEL',
    BUHL: 'BUHL', LIB: 'BUHL', LIBR: 'BUHL',
    TLC: 'TLC', KETL: 'TLC',
    PLC: 'PLC', GYM: 'PLC',
    BREEN: 'BREEN', SU: 'BREEN', BSU: 'BREEN',
    RATH: 'RATH', RH2: 'RATH',
  };
  const PREFIXES = {
    ACCT: 'Accounting', BIOL: 'Biology', BUSA: 'Business', CHEM: 'Chemistry', COMM: 'Comm',
    COMP: 'CS', ECON: 'Econ', EDUC: 'Education', ELEE: 'EE', ENGL: 'English', ENTR: 'Entrepreneurship',
    HIST: 'History', HUMA: 'Humanities', MATH: 'Math', MECE: 'MechE', MUSI: 'Music', PHIL: 'Philosophy',
    PHYS: 'Physics', POLS: 'Poli Sci', PSYC: 'Psych', RELI: 'Religion', SPAN: 'Spanish',
    SSFT: 'Civ', WRIT: 'Writing', EXER: 'Exercise Sci',
  };

  const BACK_TO_BACK_MIN = 20;          // a gap this short means walking straight there
  const HOME_GAP_MIN = 90;              // with a home hall picked: a gap this long means going home
  const AWKWARD_GAP = [50, 180];        // too long to rush, too short to go home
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
    return [a, b].some((x) => !x || /^(TBA|ONL|ONLINE|ARR)$/.test(x)) ? 0 : UNKNOWN_WALK_FT;
  }
  const round1 = (n) => Math.round(n * 10) / 10;

  function normalize(c) {
    const start = typeof c.start === 'number' ? c.start : minutes(c.start);
    const end = typeof c.end === 'number' ? c.end : minutes(c.end);
    const prefix = String(c.code || '').trim().toUpperCase().split(/\s+/)[0] || '????';
    return {
      code: String(c.code || ''), title: String(c.title || ''), credits: Math.max(0, Number(c.credits) || 0),
      days: daysOf(c.days), start, end, mins: Math.max(0, end - start),
      room: String(c.room || 'TBA'), bldg: building(c.room), prefix,
    };
  }

  function inBreak(date, breaks) {
    const t = iso(date);
    return (breaks || []).some(([a, b]) => t >= a && t <= (b || a));
  }

  // Every teaching day of the term, as Date objects.
  function teachingDays(term) {
    const out = [];
    const end = parseDate(term.end);
    for (let d = parseDate(term.start); d <= end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      if (!inBreak(d, term.breaks)) out.push(d);
    }
    return out;
  }

  // ---- the stats ----------------------------------------------------------------------
  function compute(input) {
    const term = input.term || {};
    const classes = (input.classes || []).map(normalize).filter((c) => c.days.size && c.mins > 0);
    const home = input.home && placeOf(input.home) ? String(input.home) : null;
    const days = teachingDays(term);

    // Per weekday: classes in time order, back-to-back walks, awkward gaps.
    const byWeekday = {};
    for (let wd = 1; wd <= 5; wd++) {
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
          if (gap >= AWKWARD_GAP[0] && gap <= AWKWARD_GAP[1]) awkward++;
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
    for (const d of days) {
      const w = byWeekday[d.getDay()];
      if (!w || !w.list.length) continue;
      feet += w.feet; awkwardGaps += w.awkward;
      if (d.getDay() === 5 && w.list.some((c) => c.start >= 12 * 60)) fridayPMs++;
      for (const c of w.list) {
        meetings++;
        totalMins += c.mins;
        if (c.start < 8 * 60 + 30) eightAMs++;
        bldgMins[c.bldg] = (bldgMins[c.bldg] || 0) + c.mins;
        roomMins[c.room] = (roomMins[c.room] || 0) + c.mins;
      }
    }

    const hours = totalMins / 60;
    const longest = Object.entries(byWeekday).sort((a, b) => b[1].mins - a[1].mins)[0];
    const weeklyHours = Object.values(byWeekday).reduce((s, w) => s + w.mins, 0) / 60;

    // Buildings: share of class time, largest first; shares are whole numbers that sum to 100.
    const bTotal = Object.values(bldgMins).reduce((s, n) => s + n, 0) || 1;
    const buildings = Object.entries(bldgMins).sort((a, b) => b[1] - a[1])
      .map(([code, m]) => ({ code, name: buildingName(code), hours: round1(m / 60), raw: (m / bTotal) * 100 }));
    wholePercents(buildings);
    const top = buildings[0] || { code: 'TBA', name: 'Somewhere', pct: 0 };
    // Most frequented room, across all buildings; ties are all kept.
    const roomTop = Math.max(0, ...Object.values(roomMins));
    const topRooms = Object.entries(roomMins).filter(([, m]) => m === roomTop && m > 0).map(([r]) => r).sort();
    const courseNo = (c) => c.code.trim().split(/\s+/).slice(0, 2).join(' '); // "ECON 201 A" -> "ECON 201"
    const roomList = topRooms.map((room) => ({ room, classes: [...new Set(classes.filter((c) => c.room === room).map(courseNo))] }));
    const topRoom = topRooms[0] || top.code;

    // Marathon: busiest walking weekday gives the route drawn on the slide.
    const miles = feet / FEET_PER_MILE;
    const walkDay = Object.entries(byWeekday).sort((a, b) => b[1].feet - a[1].feet)[0];
    const route = (walkDay && walkDay[1].route.length > 1 ? walkDay[1].route : [top.code])
      .map((code) => ({ code }));

    const chapel = chapelStats(input.chapel || {}, term);
    const build = buildStats(classes, input.credits || {});
    // The pain index reads one typical week, so terms of different lengths compare fairly.
    const week = Object.values(byWeekday);
    const gpa = gpaStats(input.gpa);
    const pain = painIndex({
      eightAMs: week.reduce((n, w) => n + w.list.filter((c) => c.start < 8 * 60 + 30).length, 0),
      fridayPMs: byWeekday[5].list.filter((c) => c.start >= 12 * 60).length,
      awkwardGaps: week.reduce((n, w) => n + w.awkward, 0),
      walkMiles: week.reduce((n, w) => n + w.feet, 0) / FEET_PER_MILE,
      weeklyHours,
      longestDay: longest ? longest[1].mins / 60 : 0,
    });

    return {
      student: { first: String((input.student || {}).first || 'Student') },
      term: { label: String(term.label || 'THIS TERM'), teachingDays: days.length },
      hours: {
        total: Math.round(hours), weekly: round1(weeklyHours), meetings,
        straightDays: round1(hours / 24),
        eightAMs, fridayPMs,
        longestDay: longest ? { weekday: weekdayName(Number(longest[0])), hours: round1(longest[1].mins / 60), span: round1(longest[1].span / 60) } : null,
      },
      buildings: { list: buildings, top: top.code, topName: top.name, topPct: top.pct || 0, topRoom,
        topRooms: roomList, tie: roomList.length > 1,
        topRoomClasses: roomList.length ? roomList[0].classes : [] },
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
      chapel, build, pain, gpa,
    };
  }

  // Largest-remainder rounding so the bar chart adds up to exactly 100.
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
    if (margin >= 4) {
      archetype = 'THE SPEEDRUNNER'; tier = 'GRANDMASTER';
      line = `Requirement exceeded by ${margin}.`;
    } else if (margin >= 1) {
      archetype = 'STEADY EDDIE'; tier = 'DIAMOND';
      line = `Requirement exceeded by ${margin}.`;
    } else if (margin === 0) {
      archetype = 'STEADY EDDIE'; tier = 'GOLD';
      line = 'Status: Mathematically eligible. Margin of error: 0.';
    } else if (attended >= Math.floor(required * now)) {
      archetype = 'STEADY EDDIE'; tier = 'SILVER';
      line = `On schedule. ${-margin} remaining.`;
    } else if (now > 0.75) {
      archetype = 'LIVING ON A PRAYER'; tier = 'BRONZE';
      line = `${-margin} remaining. Calendar availability: limited.`;
    } else {
      archetype = 'BEHIND SCHEDULE'; tier = 'BRONZE';
      line = `${-margin} remaining. Recovery remains possible.`;
    }
    return { attended, required, done, archetype, tier, line, missing: !!ch.missing, termProgress: round1(now * 100) };
  }

  function buildStats(classes, credits) {
    const earned = Number(credits.earned) || 0;
    const inProgress = Number(credits.inProgress) || classes.reduce((s, c) => s + c.credits, 0);
    const required = Number(credits.required) || 128;
    const byPrefix = {};
    for (const c of classes) if (c.credits > 0) byPrefix[c.prefix] = (byPrefix[c.prefix] || 0) + c.credits;
    const total = Object.values(byPrefix).reduce((s, n) => s + n, 0) || 1;
    const mix = Object.entries(byPrefix).sort((a, b) => b[1] - a[1])
      .map(([prefix, n]) => ({ prefix, label: PREFIXES[prefix] || prefix, credits: round1(n), raw: (n / total) * 100 }));
    wholePercents(mix);
    const lead = mix[0];
    const title = lead && lead.pct >= 35 ? `${lead.label.toUpperCase()}-WEIGHTED` : 'UNDECLARED IN SPIRIT';
    return {
      earned, inProgress, required, mix, title,
      percentDone: Math.min(100, Math.round(((earned + inProgress) / required) * 100)),
      // Semesters through this one, on an 8-semester plan, estimated from credits earned
      // before this term (myGCC does not say which semester a student is in).
      semester: Math.min(8, Math.max(1, Math.round(earned / (required / 8)) + 1)),
      creditsLeft: Math.max(0, required - earned - inProgress),
    };
  }

  // ---- schedule pain index -------------------------------------------------------------
  // A fixed rubric, 0-100, from one typical week. The same schedule always scores the same,
  // so two students compare scores directly; no server or survey of other students needed.
  //   part         points                          cap
  //   eightAMs     6 per class starting before 8:30  30
  //   fridayPMs    5 per Friday class from noon      10
  //   awkwardGaps  3 per 50-180 minute gap            15
  //   walking      5 per mile walked between classes 15
  //   load         2 per weekly class hour over 12    20
  //   longDay      4 per hour over 5 in the longest   10
  const PAIN_PARTS = [
    { key: 'eightAMs', label: '8:00 AM starts', rule: '6 per class before 8:30', cap: 30, pts: (p) => p.eightAMs * 6, raw: (p) => `${p.eightAMs} per week` },
    { key: 'fridayPMs', label: 'Friday afternoons', rule: '5 per Friday class from noon', cap: 10, pts: (p) => p.fridayPMs * 5, raw: (p) => `${p.fridayPMs} per week` },
    { key: 'awkwardGaps', label: 'Awkward gaps', rule: '3 per gap of 50 to 180 min', cap: 15, pts: (p) => p.awkwardGaps * 3, raw: (p) => `${p.awkwardGaps} per week` },
    { key: 'walking', label: 'Walking', rule: '5 per mile between classes', cap: 15, pts: (p) => p.walkMiles * 5, raw: (p) => `${round1(p.walkMiles)} mi per week` },
    { key: 'load', label: 'Weekly load', rule: '2 per class hour over 12', cap: 20, pts: (p) => Math.max(0, p.weeklyHours - 12) * 2, raw: (p) => `${round1(p.weeklyHours)} hrs` },
    { key: 'longDay', label: 'Longest day', rule: '4 per hour over 5', cap: 10, pts: (p) => Math.max(0, p.longestDay - 5) * 4, raw: (p) => `${round1(p.longestDay)} hrs` },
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
  // chapel:   lib.js parseChapel()   { required, attended, special, rollover, remaining }
  // standing: content.js loadStanding { earned, needed, inProgress }
  function termLabel(t) {
    const m = /(fall|spring|winter|summer|may)\D*(\d{4})/i.exec(String(t || ''));
    return m ? `${m[1].toUpperCase()} '${m[2].slice(2)}` : 'THIS TERM';
  }
  // Thanksgiving break, Wednesday to Sunday of the fourth Thursday of November.
  function thanksgiving(year) {
    const nov1 = new Date(year, 10, 1);
    const thu = 1 + ((4 - nov1.getDay() + 7) % 7) + 21;
    return [iso(new Date(year, 10, thu - 1)), iso(new Date(year, 10, thu + 3))];
  }
  function fromCache(c, opts) {
    const o = opts || {};
    const sched = (c && c.schedule) || {};
    const courses = (sched.courses || []).filter((x) => !/drop|withdr/i.test(x.status || ''));
    const classes = [];
    courses.forEach((x) => (x.meetings || []).forEach((m, k) => classes.push({
      code: x.code, title: x.title, credits: k === 0 ? x.credits : 0,
      days: m.days, start: m.start, end: m.end, room: m.room || x.room,
    })));
    const day = (v) => (v ? iso(new Date(v)) : null);
    const starts = courses.map((x) => day(x.start)).filter(Boolean).sort();
    const ends = courses.map((x) => day(x.end)).filter(Boolean).sort();
    const today = o.today ? new Date(o.today) : new Date();
    const start = starts[0] || iso(new Date(today.getFullYear(), today.getMonth() - 3, today.getDate()));
    const end = ends[ends.length - 1] || iso(today);
    const breaks = [];
    const y = Number(start.slice(0, 4));
    const tg = thanksgiving(y);
    if (tg[0] >= start && tg[0] <= end) breaks.push(tg);

    const ch = (c && c.chapel) || null;
    let chapel = null;
    if (ch && ch.required != null) {
      const required = Number(ch.required) || 0;
      const attended = ch.remaining != null ? required - Number(ch.remaining)
        : (Number(ch.attended) || 0) + (Number(ch.special) || 0) + (Number(ch.rollover) || 0);
      chapel = { required, attended: Math.max(0, Math.max(attended, Number(ch.attended) || 0)) };
    }
    const sg = (c && c.standing) || {};
    const termCredits = courses.reduce((n, x) => n + (Number(x.credits) || 0), 0);
    const inProgress = sg.inProgress != null ? Number(sg.inProgress) : termCredits;
    const earned = Number(sg.earned) || 0;
    // "Hours needed" is either the program total or what is left; read it as whichever fits.
    const needed = Number(sg.needed) || 0;
    const required = needed >= earned + inProgress ? needed : needed > 0 ? earned + inProgress + needed : 128;
    return {
      student: { first: String(o.first || 'Student') },
      term: { label: termLabel(sched.term), start, end, breaks, asOf: iso(today) },
      classes,
      chapel: chapel || { attended: 0, required: 16, missing: true },
      credits: { earned, inProgress, required },
      gpa: (c && c.gpa) || null,
    };
  }

  // ---- GPA change ------------------------------------------------------------------------
  // myGCC shows only the overall GPA, and it moves only when final grades are posted. Until
  // then it is still last term's figure. Status:
  //   posted   final grades are in: change = current - previous
  //   pending  grades not posted yet (term not over, or nothing has moved): no change shown
  //   unknown  no figure from before this term's grades, so the change cannot be worked out
  //   missing  no GPA at all
  const numOrNull = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
  function gpaStats(g) {
    const current = numOrNull(g && g.current);
    const previous = numOrNull(g && g.previous);
    let status = (g && g.status) || (current == null ? 'missing' : previous == null ? 'unknown' : 'posted');
    if (current == null) status = 'missing';
    const change = status === 'posted' && previous != null ? Math.round((current - previous) * 100) / 100 : null;
    return { current, previous, change, status };
  }

  // Reads the GPA snapshots wrapped.js keeps (gpaHistory: { terms: { '2026-fall': { first,
  // firstTs, firstEarned, last, lastTs, lastEarned } } }) plus today's standing record.
  // Grades count as posted when credits earned went up since the term's first snapshot (this
  // term's credits moved into "earned") or the GPA itself changed. Nothing can post before
  // the term's last day, and a first snapshot taken after that day is no baseline.
  function gpaReading(history, standing, opts) {
    const o = opts || {};
    const now = o.now ? new Date(o.now).getTime() : Date.now();
    const end = o.termEnd ? parseDate(o.termEnd).getTime() + 86400000 : null; // end of the last day
    const terms = (history && history.terms) || {};
    const cur = terms[gpaTermKey(now)];
    const current = numOrNull(standing && standing.gpa) ?? (cur ? numOrNull(cur.last) : null);
    const earned = numOrNull(standing && standing.earned) ?? (cur ? numOrNull(cur.lastEarned) : null);
    if (current == null) return { current: null, previous: null, status: 'missing' };
    if (end != null && now < end) return { current, previous: current, status: 'pending' }; // today's figure is still last term's
    const baseline = cur && (end == null || cur.firstTs < end) ? cur : null;
    if (!baseline) {
      const order = (k) => { const [y, t] = k.split('-'); return Number(y) * 2 + (t === 'fall' ? 1 : 0); };
      const key = gpaTermKey(now);
      const earlier = Object.keys(terms).filter((k) => order(k) < order(key)).sort((a, b) => order(b) - order(a))[0];
      const prev = earlier ? numOrNull(terms[earlier].last) : null;
      if (prev != null && prev !== current) return { current, previous: prev, status: 'posted' };
      return { current, previous: null, status: 'unknown' };
    }
    const base = numOrNull(baseline.first);
    const baseEarned = numOrNull(baseline.firstEarned);
    const moved = (earned != null && baseEarned != null && earned > baseEarned) || (base != null && current !== base);
    return { current, previous: base, status: moved ? 'posted' : 'pending' };
  }

  // Which term a date belongs to, for GPA snapshots: fall runs Aug 1 to Jan 9 (so the
  // January Wrapped still counts as fall), spring Jan 10 to Jul 31.
  function gpaTermKey(when) {
    const d = when ? new Date(when) : new Date();
    const m = d.getMonth(); const day = d.getDate(); const y = d.getFullYear();
    if (m >= 7) return `${y}-fall`;
    if (m === 0 && day <= 9) return `${y - 1}-fall`;
    return `${y}-spring`;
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

  const api = { buildingName, homes, HOME_GAP_MIN, isAvailable, gpaTermKey, gpaReading, CHAPEL_TIERS, compute, fromCache, termLabel, PAIN_PARTS, building, distance, minutes, daysOf, teachingDays };
  root.GCCXWrappedStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
