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
  // Walking distances in feet between academic buildings. Hand-measured estimates along
  // sidewalks, not survey data: good enough for a joke stat, nothing more.
  const BUILDINGS = {
    HAL:    { name: 'Hall of Arts & Letters', elev: 1262 },
    STEM:   { name: 'STEM Hall',              elev: 1228 },
    ROCK:   { name: 'Rockwell Hall',          elev: 1230 },
    HOYT:   { name: 'Hoyt Hall',              elev: 1240 },
    PEW:    { name: 'Pew Fine Arts Center',   elev: 1236 },
    CRAW:   { name: 'Crawford Hall',          elev: 1270 },
    CHAPEL: { name: 'Harbison Chapel',        elev: 1268 },
    MAP:    { name: 'MAP',                    elev: 1250 },
    PLC:    { name: 'Physical Learning Ctr',  elev: 1222 },
  };
  const D = {
    'HAL|STEM': 1450, 'HAL|ROCK': 1380, 'HAL|HOYT': 820,  'HAL|PEW': 1600, 'HAL|CRAW': 560,
    'HAL|CHAPEL': 640, 'HAL|MAP': 980, 'HAL|PLC': 2350,
    'STEM|ROCK': 140, 'STEM|HOYT': 900, 'STEM|PEW': 1150, 'STEM|CRAW': 1500, 'STEM|CHAPEL': 1420,
    'STEM|MAP': 1300, 'STEM|PLC': 1250,
    'ROCK|HOYT': 840, 'ROCK|PEW': 1180, 'ROCK|CRAW': 1430, 'ROCK|CHAPEL': 1350, 'ROCK|MAP': 1240,
    'ROCK|PLC': 1300,
    'HOYT|PEW': 1300, 'HOYT|CRAW': 760, 'HOYT|CHAPEL': 700, 'HOYT|MAP': 520, 'HOYT|PLC': 1900,
    'PEW|CRAW': 1750, 'PEW|CHAPEL': 1680, 'PEW|MAP': 1500, 'PEW|PLC': 900,
    'CRAW|CHAPEL': 300, 'CRAW|MAP': 900, 'CRAW|PLC': 2400,
    'CHAPEL|MAP': 800, 'CHAPEL|PLC': 2300,
    'MAP|PLC': 1800,
  };
  // How room strings from myGCC spell each building.
  const ALIASES = {
    HAL: 'HAL', HALL: 'HAL', HAAL: 'HAL',
    STEM: 'STEM', SH: 'STEM',
    ROCK: 'ROCK', RH: 'ROCK', ROCKWELL: 'ROCK',
    HOYT: 'HOYT', HH: 'HOYT',
    PEW: 'PEW', PFAC: 'PEW', FAC: 'PEW',
    CRAW: 'CRAW', CH: 'CRAW', CRAWFORD: 'CRAW',
    CHAPEL: 'CHAPEL', HARB: 'CHAPEL',
    MAP: 'MAP',
    PLC: 'PLC', GYM: 'PLC',
  };
  const PREFIXES = {
    ACCT: 'Accounting', BIOL: 'Biology', BUSA: 'Business', CHEM: 'Chemistry', COMM: 'Comm',
    COMP: 'CS', ECON: 'Econ', EDUC: 'Education', ELEE: 'EE', ENGL: 'English', ENTR: 'Entrepreneurship',
    HIST: 'History', HUMA: 'Humanities', MATH: 'Math', MECE: 'MechE', MUSI: 'Music', PHIL: 'Philosophy',
    PHYS: 'Physics', POLS: 'Poli Sci', PSYC: 'Psych', RELI: 'Religion', SPAN: 'Spanish',
    SSFT: 'Civ', WRIT: 'Writing', EXER: 'Exercise Sci',
  };

  const BACK_TO_BACK_MIN = 20;          // a gap this short means walking straight there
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
    const known = D[`${a}|${b}`] || D[`${b}|${a}`];
    if (known) return known;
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
    const days = teachingDays(term);

    // Per weekday: classes in time order, back-to-back walks, awkward gaps.
    const byWeekday = {};
    for (let wd = 1; wd <= 5; wd++) {
      const list = classes.filter((c) => c.days.has(wd)).sort((a, b) => a.start - b.start);
      let feet = 0; let awkward = 0; const route = [];
      for (let i = 0; i < list.length; i++) {
        if (i === 0 || route[route.length - 1] !== list[i].bldg) route.push(list[i].bldg);
        if (i === 0) continue;
        const gap = list[i].start - list[i - 1].end;
        if (gap >= 0 && gap <= BACK_TO_BACK_MIN) feet += distance(list[i - 1].bldg, list[i].bldg);
        if (gap >= AWKWARD_GAP[0] && gap <= AWKWARD_GAP[1]) awkward++;
      }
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
      .map(([code, m]) => ({ code, name: (BUILDINGS[code] || {}).name || code, hours: round1(m / 60), raw: (m / bTotal) * 100 }));
    wholePercents(buildings);
    const top = buildings[0] || { code: 'TBA', name: 'Somewhere', pct: 0 };
    const topRoom = Object.entries(roomMins).filter(([r]) => building(r) === top.code)
      .sort((a, b) => b[1] - a[1]).map(([r]) => r)[0] || top.code;

    // Marathon: busiest walking weekday gives the route drawn on the slide.
    const miles = feet / FEET_PER_MILE;
    const walkDay = Object.entries(byWeekday).sort((a, b) => b[1].feet - a[1].feet)[0];
    const route = (walkDay && walkDay[1].route.length > 1 ? walkDay[1].route : [top.code])
      .map((code) => ({ code, elev: (BUILDINGS[code] || {}).elev || 1240 }));

    const chapel = chapelStats(input.chapel || {}, term);
    const build = buildStats(classes, input.credits || {});
    // The pain index reads one typical week, so terms of different lengths compare fairly.
    const week = Object.values(byWeekday);
    const pain = painIndex({
      eightAMs: week.reduce((n, w) => n + w.list.filter((c) => c.start < 8 * 60 + 30).length, 0),
      fridayPMs: byWeekday[5].list.filter((c) => c.start >= 12 * 60).length,
      awkwardGaps: week.reduce((n, w) => n + w.awkward, 0),
      walkMiles: week.reduce((n, w) => n + w.feet, 0) / FEET_PER_MILE,
      weeklyHours,
      longestDay: longest ? longest[1].mins / 60 : 0,
    }, term.label);

    return {
      student: { first: String((input.student || {}).first || 'Student') },
      term: { label: String(term.label || 'THIS TERM'), teachingDays: days.length },
      hours: {
        total: Math.round(hours), weekly: round1(weeklyHours), meetings,
        straightDays: round1(hours / 24),
        eightAMs, fridayPMs,
        longestDay: longest ? { weekday: weekdayName(Number(longest[0])), hours: round1(longest[1].mins / 60), span: round1(longest[1].span / 60) } : null,
      },
      buildings: { list: buildings, top: top.code, topName: top.name, topPct: top.pct || 0, topRoom },
      marathon: {
        miles: round1(miles), feet: Math.round(feet), route,
        routeDay: walkDay ? weekdayName(Number(walkDay[0])) : '',
        comparison: miles >= MARATHON ? `${round1(miles / MARATHON)} marathons`
          : miles >= MARATHON / 2 ? `${round1(miles / (MARATHON / 2))} half marathons`
          : miles >= QUAD_LAP_MI * 1.5 ? `${Math.round(miles / QUAD_LAP_MI)} laps of the Quad`
          : miles > 0 ? 'about one lap of the Quad' : '',
        marathons: round1(miles / MARATHON),
      },
      chapel, build, pain,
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

  function painIndex(p, termLabel) {
    const parts = PAIN_PARTS.map((d) => ({ key: d.key, label: d.label, rule: d.rule, raw: d.raw(p), cap: d.cap, points: Math.round(Math.min(d.cap, Math.max(0, d.pts(p)))) }));
    const score = parts.reduce((n, x) => n + x.points, 0);
    return { score, band: painBand(score), parts, code: encodePain(parts, termLabel), week: {
      eightAMs: p.eightAMs, fridayPMs: p.fridayPMs, awkwardGaps: p.awkwardGaps, walkMiles: round1(p.walkMiles),
    } };
  }

  // Compare code: term tag, one Crockford base-32 digit per part (every cap is under 32), and
  // a check digit. "F26-R6F5K9-X". Holds only the six part scores; no name, no courses.
  const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  function termTag(label) {
    const m = /^([A-Z])[A-Z]*\s*'(\d\d)/.exec(String(label || '').toUpperCase());
    return m ? m[1] + m[2] : 'X00';
  }
  function encodePain(parts, termLabel) {
    const digits = parts.map((x) => B32[x.points]).join('');
    const check = B32[parts.reduce((n, x, i) => n + x.points * (i + 1), 0) % 32];
    return `${termTag(termLabel)}-${digits}-${check}`;
  }
  function decodePain(code) {
    const m = /^([A-Z]\d\d)-?([0-9A-Z]{6})-?([0-9A-Z])$/.exec(String(code || '').trim().toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0').replace(/\s+/g, ''));
    if (!m) return null;
    const pts = [...m[2]].map((c) => B32.indexOf(c));
    if (pts.some((n, i) => n < 0 || n > PAIN_PARTS[i].cap)) return null;
    if (B32[pts.reduce((n, v, i) => n + v * (i + 1), 0) % 32] !== m[3]) return null;
    const parts = PAIN_PARTS.map((d, i) => ({ key: d.key, label: d.label, rule: d.rule, cap: d.cap, points: pts[i] }));
    const score = parts.reduce((n, x) => n + x.points, 0);
    return { term: m[1], score, band: painBand(score), parts };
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
    };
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

  const api = { isAvailable, compute, fromCache, termLabel, decodePain, PAIN_PARTS, BUILDINGS, building, distance, minutes, daysOf, teachingDays };
  root.GCCXWrappedStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
