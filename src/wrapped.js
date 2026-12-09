// GCC Wrapped: a story-style recap of the term, opened from a "Wrapped" tab after D2L.
//
// Flow: tab click -> "compiling" screen while the data is gathered and the numbers are
// worked out -> the slides -> a summary card. Every card has a Share menu (copy or download
// a 1080x1920 image). The overlay closes only from its X button or Escape.
//
// Data comes from the dashboard's cached records (chrome.storage.local `schedule`, `chapel`,
// `standing`); missing ones are loaded with content.js's loaders (GCCX.loaders). They become
// one JSON record (GCCXWrappedStats.record, saved as `wrappedRecord`), and every card, guess,
// share image and picker change is drawn from that record alone. Swap the source by calling GCCXWrapped.open({ raw }) with
// the shape described at the top of wrapped-stats.js (MOCK_STUDENT below is a full example).
// Everything drawn from data goes through esc() (AGENTS.md "Escape everything rendered").
(function () {
  'use strict';
  if (window.GCCXWrapped) return;

  // ===== 1. sample data: used only where there is no chrome.storage (a plain page) =====
  const MOCK_STUDENT = {
    student: { first: 'Jordan' },
    term: {
      label: "FALL '26", start: '2026-08-24', end: '2026-12-09', asOf: '2026-12-02', // the registrar's Fall '26
      breaks: [['2026-09-07', '2026-09-07'], ['2026-10-15', '2026-10-18'], ['2026-11-21', '2026-11-29']],
    },
    classes: [
      { code: 'ECON 201 A', title: 'Principles of Macroeconomics', credits: 3, days: 'MWF', start: '08:00', end: '08:50', room: 'HAL 103', instructor: 'Halvorsen, Dr. Mark' },
      { code: 'SPAN 201 B', title: 'Intermediate Spanish I', credits: 3, days: 'MWF', start: '09:00', end: '09:50', room: 'HAL 306', instructor: 'Ortega, Prof. Lucia' },
      { code: 'COMP 141 A', title: 'Computer Programming I', credits: 3, days: 'MWF', start: '10:00', end: '10:50', room: 'STEM 120', instructor: 'Penwright, Dr. Tomas' },
      { code: 'HUMA 202 C', title: 'Civilization and the Speculative Mind', credits: 3, days: 'MWF', start: '11:00', end: '11:50', room: 'HH 120', instructor: 'Underhill, Dr. Rosa' },
      { code: 'ECON 302 A', title: 'Intermediate Microeconomics', credits: 3, days: 'TR', start: '09:30', end: '10:45', room: 'HAL 103', instructor: 'Halvorsen, Dr. Mark' },
      { code: 'ECON 290 L', title: 'Econometrics Lab', credits: 0, days: 'F', start: '13:00', end: '15:50', room: 'HAL 214', instructor: 'Brandt, Dr. Kelsey' },
    ],
    chapel: { attended: 20, required: 16 },
    credits: { earned: 61, inProgress: 15, required: 128 },
  };

  // ===== on/off switch ====================================================================
  // The tab and the story exist only inside these windows, every year: month-day, both days
  // included, local time. A window may run across New Year. Outside them the tab is removed
  // and the story cannot be opened. An empty list turns Wrapped off.
  const AVAILABILITY = [
    { from: '12-01', until: '01-09' }, // fall: last week of classes through early January
    { from: '04-25', until: '05-31' }, // spring: end of classes through May
  ];
  const available = () => window.GCCXWrappedStats.isAvailable(AVAILABILITY);

  const TAB_ID = 'gccx-wrapped-tab';
  const SCHEDULE_URL = '/ICS/Academics/Home.jnz?portlet=Student_Schedule';

  // ===== 2. helpers =====================================================================
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`;
  const decimals = (n) => (Math.round(n) === n ? 0 : 1);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const log = (msg, data) => { try { if (window.GCCX && GCCX.log) GCCX.log('info', 'wrapped', msg, data); } catch (e) { /* logging is optional */ } };
  // Up to three class buildings from the busiest walking day, no repeats, no home hall.
  const routeBuildings = (m) => [...new Set(m.route.map((r) => r.code).filter((c) => c !== m.home))].slice(0, 3).join(', ');
  const cap = (s) => String(s).toLowerCase().replace(/(^|\s|-)([a-z])/g, (m, a, b) => a + b.toUpperCase());

  // A line that slides up out of a mask. `d` is its stagger step.
  const R = (html, d = 0, cls = '') => `<span class="gw-r ${cls}"><span class="gw-r__in" style="--d:${d * 70}ms">${html}</span></span>`;
  const label = (text, d = 0) => `<div class="gw-label">${R(text, d)}</div>`;
  const tile = (name, value, note = '') => `<div class="gw-tile"><span class="gw-tile__k">${name}</span><b class="gw-tile__v${String(value).replace(/<[^>]*>/g, '').length > 8 ? ' gw-tile__v--long' : ''}">${value}</b>${note ? `<span class="gw-tile__n">${note}</span>` : ''}</div>`;

  // ===== 3. inline SVG art ==============================================================
  // Campus map (src/campus-map.js, from OpenStreetMap) with the day's walking route drawn
  // along the real paths, cropped to the route.
  function routeLegs(codes) {
    const M = window.GCCXCampusMap;
    const legs = [];
    for (let i = 1; i < codes.length; i++) {
      const a = codes[i - 1]; const b = codes[i];
      const r = M && (M.routes[`${a}|${b}`] || M.routes[`${b}|${a}`]);
      if (!r) continue;
      const pts = [];
      for (let k = 0; k < r.pts.length; k += 2) pts.push([r.pts[k], r.pts[k + 1]]);
      legs.push(M.routes[`${a}|${b}`] ? pts : pts.reverse());
    }
    return legs;
  }
  function mapSVG(codes, W = 320, H = 210) {
    const M = window.GCCXCampusMap;
    if (!M) return '';
    const legs = routeLegs(codes);
    const known = codes.filter((c) => M.places[c]);
    const focus = [...legs.flat(), ...known.map((c) => M.places[c].at)];
    if (!focus.length) focus.push([M.size[0] / 2, M.size[1] / 2]);
    let x0 = Math.min(...focus.map((p) => p[0])); let x1 = Math.max(...focus.map((p) => p[0]));
    let y0 = Math.min(...focus.map((p) => p[1])); let y1 = Math.max(...focus.map((p) => p[1]));
    // pad, keep at least 260 m across, and match the panel's shape
    let w = Math.max(260, (x1 - x0) * 1.35); let h = Math.max(w * (H / W), (y1 - y0) * 1.45);
    w = Math.max(w, h * (W / H)); h = w * (H / W);
    const cx = (x0 + x1) / 2; const cy = (y0 + y1) / 2;
    x0 = cx - w / 2; y0 = cy - h / 2;
    const k = W / w;
    const P = (x, y) => `${((x - x0) * k).toFixed(1)} ${((y - y0) * k).toFixed(1)}`;
    const poly = (arr) => { let d = ''; for (let i = 0; i < arr.length; i += 2) d += `${i ? 'L' : 'M'}${P(arr[i], arr[i + 1])}`; return d; };
    const visible = (arr) => { for (let i = 0; i < arr.length; i += 2) { if (arr[i] > x0 - 40 && arr[i] < x0 + w + 40 && arr[i + 1] > y0 - 40 && arr[i + 1] < y0 + h + 40) return true; } return false; };
    const hot = new Set(known.map((c) => M.places[c].outline));
    const roads = M.roads.filter(visible).map((r) => `<path d="${poly(r)}"/>`).join('');
    const paths = M.paths.filter(visible).map((r) => `<path d="${poly(r)}"/>`).join('');
    const blds = M.buildings.map((b, i) => (visible(b) ? `<path d="${poly(b)}Z" class="${hot.has(i) ? 'is-hot' : ''}"/>` : '')).join('');
    const route = legs.map((pts) => `M${pts.map(([x, y]) => P(x, y)).join('L')}`).join('');
    const labels = [...new Set(known)].map((c, i) => {
      const [x, y] = M.places[c].at;
      return `<g class="gw-map__pin${M.places[c].kind === 'home' ? ' is-home' : ''}" style="--d:${500 + i * 180}ms"><circle cx="${((x - x0) * k).toFixed(1)}" cy="${((y - y0) * k).toFixed(1)}" r="4.5"/><text x="${((x - x0) * k).toFixed(1)}" y="${((y - y0) * k - 9).toFixed(1)}">${esc(c)}</text></g>`;
    }).join('');
    return `<svg class="gw-map" viewBox="0 0 ${W} ${H}" role="img" aria-label="Campus map, walking route ${esc(codes.join(' to '))}">
      <g class="gw-map__roads" style="stroke-width:${(9 * k).toFixed(1)}">${roads}</g>
      <g class="gw-map__paths" style="stroke-width:${Math.max(1.2, 2.2 * k).toFixed(1)}">${paths}</g>
      <g class="gw-map__blds">${blds}</g>
      ${route ? `<path class="gw-map__route" d="${route}" pathLength="100"/>` : ''}
      ${labels}
      <text class="gw-map__osm" x="${W - 4}" y="${H - 4}">© OpenStreetMap contributors</text>
    </svg>`;
  }

  // One template for every story card (all but the summary):
  //   head  label, hero, one sub line, pinned to the same spot at the top of every card
  //   body  panels and tiles, stacked from the bottom edge with the same gaps
  // so labels, heroes and bottom edges line up from card to card. Stagger: 0 label,
  // 1 hero, 2 sub, 3+ body blocks.
  const heroNum = (value, unit, dec = 0) => `<span class="gw-count" data-count="${value}"${dec ? ` data-dec="${dec}"` : ''}>${num(value, dec)}</span>${unit ? `<span class="gw-unit">${unit}</span>` : ''}`;
  const heroWord = (text) => `<span class="gw-word" style="--fs:${Math.min(24, 150 / Math.max(3, String(text).length)).toFixed(1)}cqw">${esc(text)}</span>`;
  const block = (html, d) => R(html, d, 'gw-r--block');
  const card = ({ label: l, hero, sub, body = [] }) => `
      <div class="gw-top">
        ${label(l)}
        <div class="gw-hero">${R(hero, 1)}</div>
        ${sub ? `<p class="gw-sub">${R(sub, 2)}</p>` : ''}
      </div>
      <div class="gw-body">${body.map((b, k) => block(b, 3 + k)).join('')}</div>`;
  const panel = (head, inner, cls = '') => `<div class="gw-panel ${cls}">${head ? `<div class="gw-panel__head"><span>${head[0]}</span><span>${head[1] || ''}</span></div>` : ''}${inner}</div>`;
  const tileRow = (items, cols = items.length) => `<div class="gw-tiles" style="--cols:${cols}">${items.join('')}</div>`;

  // The cover. While the record is still compiling (`pending`) the same card shows with
  // teaching days not yet known and the button greyed out with a spinner, so the finished
  // cover can replace it without anything moving.
  const coverHTML = ({ first, termTitle, days, pending }) => `
      <div class="gw-top">
        <div class="gw-title gw-title--cover" role="heading" aria-level="1">${R(`${esc(termTitle)},`, 1)}${R('<em>unofficial transcript.</em>', 2)}</div>
        <p class="gw-sub">${R('Compiled from your myGCC records.', 3)}</p>
      </div>
      <div class="gw-body">
        ${block(`<dl class="gw-rows">
          <div><dt>Student</dt><dd>${esc(first)}</dd></div>
          <div><dt>Term</dt><dd>${esc(termTitle)}</dd></div>
          <div><dt>Teaching days</dt><dd>${pending ? '<span class="gw-wait" aria-label="Loading"></span>' : esc(days)}</dd></div>
        </dl>`, 4)}
        ${pending
    ? '<button class="ux-btn is-primary gw-cta is-loading" type="button" disabled aria-busy="true">Loading…</button>'
    : '<button class="ux-btn is-primary gw-cta" data-act="next" type="button">Open the record <span aria-hidden="true">→</span></button>'}
      </div>`;
  // "class" or "classes" for a count; counted() puts the count in front ("1 class").
  const noun = (n, one, many = `${one}s`) => (n === 1 ? one : many);
  const counted = (n, one, many) => `${num(n)} ${noun(n, one, many)}`;
  // A bar row: label, track filled to w%, value. Building and professor cards share it.
  const bar = ({ label, title = '', w, value, k, top = false }) => `
        <div class="gw-bar${top ? ' is-top' : ''}">
          <span class="gw-bar__code"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</span>
          <span class="gw-bar__track"><span class="gw-bar__fill" style="--w:${w}%;--d:${450 + k * 120}ms"></span></span>
          <span class="gw-bar__pct">${value}</span>
        </div>`;
  const leftLine = (t) => (t.left ? `${counted(t.left, 'semester')} left.` : 'This is the last one.');

  // The professor card. Up to five rows; a tie is named by its size ("Four-way tie").
  const FACULTY_ROWS = 5;
  const tieWord = (n) => `${['', '', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][n] || num(n)}-way tie`;
  // Its second line: what the hours amount to, deadpan.
  const facultyHead = (f) => ({
    label: f.tie ? 'Most-seen professors' : 'Most-seen professor',
    value: f.tie ? tieWord(f.tied) : f.top.name,
    hours: f.tie ? 'hours with each.' : 'hours together this term.',
  });
  // "Send a thank-you": a mail draft with the To line empty (myGCC gives names, not addresses).
  // On a tie, a short menu of the tied names. Never part of the share image (frozenCopy).
  const thanksHTML = (f, first) => {
    const W = window.GCCXWrappedStats;
    if (!f.tie) return `<a class="ux-btn gw-thanks" href="${esc(W.thanksEmail(f.top, first, false).href)}">Send a thank-you</a>`;
    const tied = f.list.filter((x) => x.top).slice(0, FACULTY_ROWS);
    return `<div class="gw-thanks-wrap">
          <button class="ux-btn gw-thanks" data-act="thanks-menu" type="button" aria-expanded="false">Thank one of them</button>
          <div class="gw-thanks__menu" hidden>${tied.map((x) => `<a href="${esc(W.thanksEmail(x, first, true).href)}">${esc(x.name)}</a>`).join('')}</div>
        </div>`;
  };
  const facultyLine = (f) => {
    const p = f.top; const next = f.list[f.tied];
    if (f.tie) return f.tied === f.list.length ? 'No favorites on record.' : `${p.hours - next.hours} more than ${next.name}.`;
    if (!next) return 'The only instructor on file.';
    return p.pct >= 50 ? `${p.pct}% of all class time.` : `${p.hours - next.hours} more than ${next.name}.`;
  };
  // Course numbers with the department said once: ['ECON 201', 'ECON 302'] -> 'ECON 201, 302'.
  const courseList = (codes) => codes.reduce((out, c, i) => {
    const [dep, n] = c.split(' '); const prev = i ? codes[i - 1].split(' ')[0] : '';
    return out + (i ? ', ' : '') + (dep === prev && n ? n : c);
  }, '');
  // For a tile note: one course as it is, more as the first and a count ('COMP 314 +1'). A list
  // like 'COMP 314, 390' does not fit a third-width tile in every font, so it is never tried.
  const courseShort = (codes) => (codes.length < 2 ? courseList(codes) : `${codes[0]} +${codes.length - 1}`);
  // Term name from the calendar, for the cover before the schedule is read.
  const guessTerm = (d = new Date()) => `${d.getMonth() >= 6 ? 'Fall' : 'Spring'} '${String(d.getFullYear() - (d.getMonth() === 0 ? 1 : 0)).slice(2)}`;

  // ===== 4. slides ======================================================================
  // Each slide: { theme, name, when?(vm), render(vm), share(vm) }. Themes: surface (the
  // portal card), ink and crimson (full-bleed pacing slides), summary. share() describes the
  // card's image for the fallback renderer (see drawCard); the summary draws its own.
  // Copy: deadpan registrar. No exclamation marks, no emoji, captions of ten words or fewer.
  const SLIDES = [
    { theme: 'surface', name: 'cover', render: (vm) => coverHTML({ first: vm.s.student.first, termTitle: vm.termTitle, days: num(vm.s.term.teachingDays) }),
      share: (vm) => ({ title: [`${vm.termTitle},`, 'unofficial transcript.'], rows: [['Student', vm.s.student.first], ['Term', vm.termTitle], ['Teaching days', num(vm.s.term.teachingDays)]] }) },

    { theme: 'ink', name: 'hours', render: (vm) => {
      const h = vm.s.hours;
      return card({
        label: 'In class',
        hero: heroNum(h.total, 'hrs'),
        sub: `Roughly <em>${num(h.straightDays, 1)} uninterrupted days.</em>`,
        body: [
          tileRow([tile('8:00 AM meetings', num(h.eightAMs)), tile('Friday afternoons', num(h.fridayPMs))]),
          tileRow([
            h.busiestDay ? tile('Busiest day', counted(h.busiestDay.classes, 'class', 'classes'), `${cap(h.busiestDay.weekday)} · ${num(h.busiestDay.hours, 1)} hrs`) : tile('Busiest day', '—'),
            tile('Weekly load', `${num(h.weekly, 1)} hrs`, `${num(h.meetings)} meetings`),
          ]),
        ],
      });
    },
    share: (vm) => { const h = vm.s.hours; return { label: 'In class', value: num(h.total), unit: 'hrs', sub: `Roughly ${num(h.straightDays, 1)} uninterrupted days.`,
      rows: [['8:00 AM meetings', num(h.eightAMs)], ['Friday afternoons', num(h.fridayPMs)], ['Busiest day', h.busiestDay ? `${counted(h.busiestDay.classes, 'class', 'classes')}, ${cap(h.busiestDay.weekday)}` : '—'], ['Weekly load', `${num(h.weekly, 1)} hrs`]] }; } },

    { theme: 'surface', name: 'building', render: (vm) => {
      const b = vm.s.buildings;
      const rows = b.list.slice(0, 4).map((x, k) => bar({ label: x.code, w: x.pct, value: `${num(x.pct)}%`, k })).join('');
      const rooms = b.topRooms.map((r) => `<div class="gw-room"><b>${esc(r.room)}</b><span>${r.classes.map(esc).join(', ')}</span></div>`).join('');
      return card({
        label: 'Primary building',
        hero: heroWord(b.top),
        sub: `<span class="gw-count" data-count="${b.topPct}">${num(b.topPct)}</span>% of your semester occurred inside <em>${esc(b.topName)}.</em>`,
        body: [
          panel(['Class time by building', counted(b.list.length, 'building')], `<div class="gw-bars">${rows}</div>`),
          panel([b.tie ? 'Most frequented rooms (tie)' : 'Most frequented room', `${num(b.topRoomVisits)} visits per week`], rooms || '<p class="gw-note">No rooms on file.</p>'),
        ],
      });
    },
    share: (vm) => { const b = vm.s.buildings; return { label: 'Primary building', value: b.top, sub: `${num(b.topPct)}% of your semester occurred inside ${b.topName}.`,
      rows: [...b.list.slice(0, 3).map((x) => [x.name, `${num(x.pct)}%`]), ...(b.topRooms.length ? [[b.tie ? 'Top rooms (tie)' : 'Top room', b.topRooms.slice(0, 3).map((r) => r.room).join(', ')]] : [])] }; } },

    // Most-seen professor: class time with each instructor this term (online courses
    // estimated from credits, wrapped-stats.js). A tie is the story
    // when there is one: three-credit courses all meet 150 minutes a week, so several
    // professors often end level. Up to five are listed, tied ones in crimson. Off when the
    // schedule lists no instructors.
    { theme: 'ink', name: 'faculty', when: (vm) => !vm.s.faculty.missing, render: (vm) => {
      const f = vm.s.faculty; const p = f.top;
      if (!p) return ''; // off (no instructors on file); every card is drawn, skipped ones too
      const shown = f.list.slice(0, FACULTY_ROWS);
      const rows = shown.map((x, k) => bar({ label: x.name, title: `${x.full}${x.online ? ' (online course, time estimated from credits)' : ''}`,
        w: (x.hours / Math.max(1, p.hours)) * 100, value: `${num(x.hours)} hrs`, k, top: x.top })).join('');
      const head = ['Class time by professor', f.list.length > shown.length ? `Top ${num(shown.length)} of ${num(f.list.length)}` : counted(f.list.length, 'professor')];
      const t = facultyHead(f);
      const tiles = f.tie
        ? [tile('Professors', num(f.list.length), 'this term'), tile('Tied', num(f.tied), 'at the top'), tile('Share each', `${num(f.tieShare)}%`, 'of class time')]
        : [tile('Share', `${num(p.pct)}%`, 'of class time'), tile(noun(p.courses.length, 'Course'), num(p.courses.length), esc(courseShort(p.courses))), tile('Per week', num(p.perWeek), p.online ? 'periods, estimated' : noun(p.perWeek, 'meeting'))];
      return card({
        label: t.label,
        hero: heroWord(t.value),
        sub: `<span class="gw-count" data-count="${p.hours}">${num(p.hours)}</span> ${t.hours}<br><em>${esc(facultyLine(f))}</em>`,
        body: [panel(head, `<div class="gw-bars gw-bars--names">${rows}</div>`), tileRow(tiles), thanksHTML(f, vm.s.student.first)],
      });
    },
    share: (vm) => { const f = vm.s.faculty; if (!f.top) return null; const t = facultyHead(f); return {
      label: t.label, value: t.value, small: true, sub: `${num(f.top.hours)} ${t.hours} ${facultyLine(f)}`,
      rows: f.list.slice(0, FACULTY_ROWS).map((x) => [x.name, `${num(x.hours)} hrs`, x.top]) }; } },

    { theme: 'surface', name: 'walking', render: (vm) => {
      const m = vm.s.marathon;
      const halls = window.GCCXWrappedStats.homes();
      const picker = halls.length ? `
        <label class="gw-pick gw-home"><span>Where you live</span>
          <select class="gw-pick__select gw-home__select" data-pick="home" aria-label="Where you live">
            <option value=""${m.home ? '' : ' selected'}>Not counted</option>
            ${halls.map((h) => `<option value="${esc(h.code)}"${h.code === m.home ? ' selected' : ''}>${esc(h.name)}</option>`).join('')}
          </select></label>` : '';
      return card({
        label: 'Walking distance this semester',
        hero: heroNum(m.miles, 'mi', decimals(m.miles)),
        sub: esc(vm.walkLine),
        body: [
          panel([`Busiest walking day, ${esc(cap(m.routeDay || ''))}`, `${num(Math.max(0, m.route.length - 1))} legs`], `${mapSVG(m.route.map((r) => r.code), 320, 150)}${picker}`),
          tileRow([tile('Feet', num(m.feet)), tile('Per week', `${num(m.weekMiles, 1)} mi`), tile('Equivalent', m.equiv ? num(m.equiv.n, decimals(m.equiv.n)) : '—', m.equiv ? esc(m.equiv.what) : '')]),
        ],
      });
    },
    share: (vm) => { const m = vm.s.marathon; return { label: 'Walking distance this semester', value: num(m.miles, decimals(m.miles)), unit: 'mi',
      sub: vm.walkLine, map: m.route.map((r) => r.code),
      rows: [['Feet', num(m.feet)], ['Per week', `${num(m.weekMiles, 1)} mi`], ['Equivalent', m.comparison || '—']] }; } },

    // The chapel card takes the colour of the rank: crimson for Grandmaster, then diamond,
    // gold, silver, bronze (data-tier, wrapped.css).
    { theme: 'crimson', name: 'chapel', tier: (vm) => (vm.s.chapel.missing ? 'unranked' : vm.s.chapel.tier === 'GRANDMASTER' ? '' : vm.s.chapel.tier.toLowerCase()), render: (vm) => {
      const c = vm.s.chapel;
      const tier = c.missing ? 'UNRANKED' : c.tier;
      const ladder = window.GCCXWrappedStats.CHAPEL_TIERS.map((t) => `
        <div class="gw-ladder__row${t.tier === tier ? ' is-you' : ''}"><b>${esc(cap(t.tier))}</b><span>${esc(t.rule)}</span></div>`).join('');
      return card({
        label: `Chapel credits · ${c.missing ? 'no record' : `${num(c.attended)} of ${num(c.required)}`}`,
        hero: heroWord(cap(tier)),
        sub: c.missing ? 'Chapel data was not available to the extension.' : `<em>${esc(c.archetype)}.</em><br>${esc(c.line)}`,
        body: [panel(['All ranks', ''], `<div class="gw-ladder" aria-label="All chapel ranks">${ladder}</div>`)],
      });
    },
    share: (vm) => { const c = vm.s.chapel; return { label: 'Chapel credits', value: c.missing ? 'Unranked' : cap(c.tier), small: true,
      sub: c.missing ? 'No record on file.' : `${c.archetype}. ${c.line}`,
      rows: window.GCCXWrappedStats.CHAPEL_TIERS.map((t) => [cap(t.tier), t.rule, !c.missing && t.tier === c.tier]) }; } },

    { theme: 'surface', name: 'progress', render: (vm) => {
      const b = vm.s.build;
      const earnedW = Math.min(100, (b.earned / b.required) * 100);
      const termW = Math.min(100 - earnedW, (b.inProgress / b.required) * 100);
      const segs = b.mix.map((x, k) => `<span class="gw-mix__seg gw-mix__seg--${k % 4}" style="flex:${x.pct}" title="${esc(x.label)} ${num(x.pct)}%"></span>`).join('');
      const list = b.mix.map((x, k) => `<span class="gw-key"><i class="gw-mix__seg--${k % 4}"></i>${esc(x.label)} <b>${num(x.pct)}%</b></span>`).join('');
      return card({
        label: 'Degree progress',
        hero: heroNum(b.percentDone, '%'),
        sub: `Complete after this term. <em>${num(b.creditsLeft)} credits outstanding.</em>`,
        body: [
          panel(['Credits', `${num(b.earned + b.inProgress)} of ${num(b.required)}`], `
            <span class="gw-meter" role="img" aria-label="${num(b.percentDone)} percent of credits"><span class="gw-meter__a" style="width:${earnedW}%"></span><span class="gw-meter__b" style="width:${termW}%"></span></span>
            <div class="gw-keys"><span class="gw-key"><i class="gw-k-a"></i>Earned <b>${num(b.earned)}</b></span><span class="gw-key"><i class="gw-k-b"></i>This term <b>${num(b.inProgress)}</b></span><span class="gw-key"><i class="gw-k-c"></i>Remaining <b>${num(b.creditsLeft)}</b></span></div>`),
          panel(['Credits by department, this term', counted(b.mix.length, 'department')],
            b.mix.length ? `<span class="gw-mix">${segs}</span><div class="gw-keys">${list}</div>` : '<p class="gw-note">No credit-bearing courses on file.</p>'),
        ],
      });
    },
    share: (vm) => { const b = vm.s.build; return { label: 'Degree progress', value: num(b.percentDone), unit: '%', sub: `Complete after this term. ${num(b.creditsLeft)} credits outstanding.`,
      rows: [['Earned', num(b.earned)], ['This term', num(b.inProgress)], ['Remaining', num(b.creditsLeft)], ...b.mix.slice(0, 3).map((x) => [x.label, `${num(x.pct)}%`])] }; } },

    { theme: 'surface', name: 'time', render: (vm) => {
      const t = vm.s.build.time;
      const opts = t.options.map((n) => `<option value="${n}"${n === t.semester ? ' selected' : ''}>${esc(['Freshman', 'Sophomore', 'Junior', 'Senior'][Math.ceil(n / 2) - 1])}</option>`).join('');
      return card({
        label: 'Time at Grove City',
        hero: heroNum(t.percent, '%', decimals(t.percent)),
        sub: `Of school complete after this term.<br><em>${leftLine(t)}</em>`,
        body: [
          panel(['Four-year plan', `Semester ${num(t.semester)} of 8`], `
            <span class="gw-sems" role="img" aria-label="${num(t.semester)} of 8 semesters">${Array.from({ length: 8 }, (_, k) => `<i class="${k < t.semester - 1 ? 'is-done' : k === t.semester - 1 ? 'is-now' : ''}"></i>`).join('')}</span>
            <label class="gw-pick"><span>Your year</span><select class="gw-pick__select" data-pick="semester" aria-label="Your year">${opts}</select></label>
            <p class="gw-note">${t.source === 'myGCC' ? 'Year from your myGCC record.' : t.source === 'picked' ? 'Year set by you.' : 'Estimated from credits. Change your year if it is off.'}</p>`),
          tileRow([tile('Semesters left', num(t.left)), tile('Final term', t.finalTerm ? esc(t.finalTerm) : '—', t.left ? 'Expected' : 'This one')]),
        ],
      });
    },
    share: (vm) => { const t = vm.s.build.time; return { label: 'Time at Grove City', value: num(t.percent, decimals(t.percent)), unit: '%',
      sub: `Of school complete after this term. ${leftLine(t)}`,
      rows: [['Semester', `${num(t.semester)} of 8`], ['Year', t.name], ['Final term', t.finalTerm || '—']] }; } },

    { theme: 'ink', name: 'pain', render: (vm) => {
      const p = vm.s.pain;
      // Fullest bar first; the top one is crimson, rows worth nothing are dimmed.
      const sorted = [...p.parts].sort((a, b) => b.points / b.cap - a.points / a.cap);
      const rows = sorted.map((x, k) => `
        <div class="gw-pp${k === 0 && x.points > 0 ? ' is-top' : ''}${x.points === 0 ? ' is-zero' : ''}">
          <span class="gw-pp__k">${esc(x.label)}<small>${esc(x.raw)}</small></span>
          <span class="gw-pp__v">${num(x.points)}<small> / ${num(x.cap)}</small></span>
          <span class="gw-pp__track"><span class="gw-pp__you" style="--w:${(x.points / x.cap) * 100}%;--d:${400 + k * 90}ms"></span></span>
        </div>`).join('');
      return card({
        label: 'Schedule pain index',
        hero: heroNum(p.score, '/100'),
        sub: `<em>${esc(p.band)}.</em>`,
        body: [panel(null, rows, 'gw-panel--pp')],
      });
    },
    share: (vm) => { const p = vm.s.pain; return { label: 'Schedule pain index', value: num(p.score), unit: '/100', sub: `${p.band}.`,
      rows: [...p.parts].sort((a, b) => b.points / b.cap - a.points / a.cap).map((x) => [x.label, `${num(x.points)} / ${num(x.cap)}`]) }; } },
    { theme: 'summary', name: 'summary', render: (vm) => {
      const s = vm.s;
      return `
      <div class="gw-card">
        <div class="gw-title gw-card__title" role="heading" aria-level="2">${esc(s.student.first)}'s semester, <em>wrapped.</em></div>
        <div class="gw-card__stats">
        <div class="gw-tiles" style="--cols:2">
          ${tile('In class', num(s.hours.total), `${num(s.hours.eightAMs)} at 8:00 AM`)}
          ${tile('Walking distance', `${num(s.marathon.miles, 1)} mi`, esc(routeBuildings(s.marathon)))}
          ${tile('Primary building', esc(s.buildings.top), `${num(s.buildings.topPct)}% of class time`)}
          ${tile('Chapel credits', esc(cap(s.chapel.missing ? 'UNRANKED' : s.chapel.tier)), s.chapel.missing ? 'No record' : `${num(s.chapel.attended)} of ${num(s.chapel.required)}`)}
        </div>
        <div class="gw-pain">
          <div class="gw-pain__row"><span class="gw-tile__k">Schedule pain index</span><span class="gw-pain__v"><b>${num(s.pain.score)}<small> / 100</small></b><span class="gw-tile__n">${esc(s.pain.band)}</span></span></div>
          <span class="gw-pain__bar"><span style="width:${s.pain.score}%"></span></span>
        </div>
        <div class="gw-card__rows">
          ${s.faculty.top ? `<div class="gw-card__foot"><span>Most-seen professor</span><b>${esc(facultyHead(s.faculty).value)}</b></div>` : ''}
          <div class="gw-card__foot"><span>Degree progress</span><b>${num(s.build.percentDone)}%</b></div>
        </div>
        </div>
        <p class="gw-card__by">${esc(vm.termTitle)} · Generated by aBetterMyGCC<br><span>Search “mygcc” on the Chrome Web Store</span></p>
      </div>
      <div class="gw-actions">
        <button class="ux-btn" data-act="replay" type="button">Replay</button>
      </div>`;
    } },

    // The last card: what the site offers and the way there. The button opens the extension's
    // consent page (src/compare/consent.html), which says what is sent. Not a share image
    // (plain: no Share).
    { theme: 'beat', name: 'compare', plain: true, render: (vm) => `<div class="gw-beat gw-end">
        ${R(esc('Compare your semester.'), 1, 'gw-beat__line')}
        ${block(`<ul class="gw-end__list">
          <li>Chapel leaderboard</li>
          <li>Friends</li>
          <li>${esc(vm.nextTitle)} schedules, side by side</li>
          <li>And more</li>
        </ul>`, 2)}
        ${block('<button class="gw-compare" data-act="compare-online" type="button">Share &amp; compare your stats online</button>', 3)}
      </div>` },
  ];

  // ----- beats: suspense and guesses between the data cards ----------------------------
  // Each sits right before its card and only shows when that card does. Each has its own
  // progress pill; no share button. A statement beat moves on by itself after BEAT_MS (going
  // forward only); a guess waits for a tap and shows the answer on its own buttons. The data
  // cards are never changed by a guess. Copy is the student's side of things.
  const BEAT_MS = 2500;
  // Every data card moves on by itself after STORY_MS, like a story; its pill fills meanwhile.
  // Guesses wait for a tap, and the last card stays. The timer holds while the share menu is
  // open or a picker on the card has focus, and picks up where it stopped.
  const STORY_MS = 7000;
  const beatLine = (text) => `<div class="gw-beat">${R(esc(text), 1, 'gw-beat__line')}</div>`;
  // options: [value, html]; the html is built from escaped text by the caller.
  const guessHTML = (q, options, cls = '') => `<div class="gw-beat">
        ${R(esc(q), 1, 'gw-beat__line gw-beat__line--q')}
        ${block(`<div class="gw-guess ${cls}">${options.map(([v, h]) => `<button class="ux-btn gw-guess__btn" data-act="guess" data-guess="${esc(v)}" type="button">${h}</button>`).join('')}</div>`, 3)}
      </div>`;
  const BEATS = [
    { name: 'guess-hours', before: 'hours', when: (vm) => !!vm.s.guess.hours, guess: (vm) => vm.s.guess.hours.answer,
      render: (vm) => (vm.s.guess.hours ? guessHTML('How many hours did you spend in class?',
        vm.s.guess.hours.options.map((n) => [String(n), `<span class="gw-guess__n"><b>${num(n)}</b><small>hrs</small></span>`]), 'gw-guess--num') : '') },
    { name: 'guess-building', before: 'building', when: (vm) => !!vm.buildingGuess, guess: (vm) => vm.buildingGuess.answer,
      render: (vm) => (vm.buildingGuess ? guessHTML('Which building did you spend the most time in?', vm.buildingGuess.options.map((o) => [o.code, esc(o.name)])) : '') },
    { name: 'beat-faculty', before: 'faculty',
      render: (vm) => beatLine(vm.s.faculty.tie ? 'You split your time evenly. It was a tie.' : 'You spent more time with one professor than anyone else.') },
    { name: 'beat-chapel', before: 'chapel', when: (vm) => !vm.s.chapel.missing, render: () => beatLine('You went to chapel. Here is how often.') },
    { name: 'beat-pain', before: 'pain', render: () => beatLine('You lived this schedule. Here is how it treated you.') },
  ];
  BEATS.forEach((b) => {
    const at = SLIDES.findIndex((sl) => sl.name === b.before);
    const card = SLIDES[at];
    SLIDES.splice(at, 0, { ...b, theme: 'beat', beat: true, when: (vm) => (!card.when || card.when(vm)) && (!b.when || b.when(vm)) });
  });

  // The term after this one: the record's next term when the schedule page had it, else the
  // one after the current label (FALL '26 -> Spring '27). "Next term" when neither is known.
  function nextTitle(raw, label) {
    const nice = (l) => l.toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
    if (raw && raw.next && /^(FALL|SPRING) '\d\d$/.test(raw.next.label || '')) return nice(raw.next.label);
    const m = /^(FALL|SPRING) '(\d\d)$/.exec(label || '');
    if (!m) return 'Next term';
    const yy = Number(m[2]) + (m[1] === 'FALL' ? 1 : 0);
    return nice(`${m[1] === 'FALL' ? 'SPRING' : 'FALL'} '${String(yy % 100).padStart(2, '0')}`);
  }
  function viewModel(raw, opts = {}) {
    const s = window.GCCXWrappedStats.compute(raw);
    const m = /'(\d\d)/.exec(s.term.label);
    const year = m ? `20${m[1]}` : String(raw.term.asOf).slice(0, 4);
    const season = (s.term.label.split(/\s+/)[0] || 'TERM').replace(/[^A-Z]/gi, '').toUpperCase();
    return {
      s,
      termTitle: s.term.label.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()), // FALL '26 -> Fall '26, THIS TERM -> This term
      nextTitle: nextTitle(raw, s.term.label), // Spring '27, for the last card
      fileId: `${season}-${year}`.toLowerCase(),
      buildingGuess: s.guess.building,
      walkLine: s.marathon.home ? `Includes walks to and from ${s.marathon.homeName}.`
        : s.marathon.feet ? 'Back-to-back classes only. Dorm walks not counted.' : 'No back-to-back classes required a walk.',

    };
  }

  // ===== 5. gathering data (the "compiling" screen) ======================================
  const storageGet = (k) => new Promise((r) => {
    try { chrome.storage.local.get(k, (o) => r(o ? o[k] : undefined)); } catch (e) { r(undefined); }
  });
  const RECORD_KEY = 'wrappedRecord';
  const ACCOUNT_KEY = 'wrappedAccount';
  async function accountId() {
    let id = await storageGet(ACCOUNT_KEY);
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{22}$/.test(id)) { id = window.GCCXWrappedStats.newAccountId(); await storageSet(ACCOUNT_KEY, id); }
    return id;
  }
  const storageSet = (k, v) => new Promise((r) => { try { chrome.storage.local.set({ [k]: v }, () => r()); } catch (e) { r(); } });
  const hasStorage = () => { try { return !!(window.chrome && chrome.storage && chrome.storage.local); } catch (e) { return false; } };
  const currentUser = () => { const X = window.GCCX || {}; return (X.parseUser && X.parseUser(document)) || {}; };

  async function fetchSchedule() {
    const X = window.GCCX;
    const url = X && X.safeUrl ? X.safeUrl(SCHEDULE_URL, 'fetch') : null;
    if (!url || !X.parseSchedule) return null;
    const res = await X.readPage(url, undefined, 'GCC Wrapped');
    if (!res.ok) throw new Error(`${res.status}`);
    return X.parseSchedule(new DOMParser().parseFromString(await res.text(), 'text/html'));
  }

  // Each step: a label, then work that returns the value printed at the end of its line.
  async function gather(step) {
    const user = currentUser();
    const mine = (hit) => (hit && hit.data != null && (!user.name || !hit.user || hit.user === user.name) ? hit.data : null);
    const c = {};

    const L = (window.GCCX && GCCX.loaders) || {};
    await step('Requesting schedule', async () => {
      c.schedule = mine(await storageGet('schedule'));
      if ((!c.schedule || !(c.schedule.courses || []).length) && L.schedule) c.schedule = await L.schedule().catch(() => null);
      if (!c.schedule || !(c.schedule.courses || []).length) c.schedule = await fetchSchedule().catch(() => null);
      const n = c.schedule ? c.schedule.courses.length : 0;
      if (!n) throw new Error('No courses on file for this term.');
      return `${n} courses`;
    });
    // Next term's courses, for the Compare online site. Never stops Wrapped: no next term
    // or nothing registered yet just leaves it out.
    await step('Looking ahead to next term', async () => {
      c.next = L.nextSchedule ? await L.nextSchedule().catch(() => null) : null;
      const n = c.next ? (c.next.courses || []).length : 0;
      return n ? `${n} courses` : 'none yet';
    });
    await step('Reading chapel record', async () => {
      c.chapel = mine(await storageGet('chapel'));
      return c.chapel && c.chapel.required != null ? 'found' : 'not on file';
    });
    await step('Auditing credits', async () => {
      c.standing = mine(await storageGet('standing'));
      if (!c.standing && L.standing) c.standing = await L.standing().catch(() => null);
      // A record cached before class level was read has no classLevel field: ask once more.
      if (c.standing && !('classLevel' in c.standing) && L.standing) c.standing = (await L.standing(true).catch(() => null)) || c.standing;
      if (!c.standing) log('standing unavailable', { cached: false, loader: !!L.standing });
      return c.standing && c.standing.earned != null ? `${num(c.standing.earned)} earned` : 'partial';
    });
    const raw = window.GCCXWrappedStats.fromCache(c, { first: user.first || 'Student' });
    // Every course online (or no times posted): nothing to count hours, buildings or walks from.
    if (!raw.classes.length) throw new Error(raw.courses.length ? 'Every course this term is online or has no meeting times, so there are no class hours to count.' : 'No scheduled class meetings on file.');
    return raw;
  }

  // Runs while the card flies in. Each step goes to the live log with its result.
  async function compile(raw) {
    const steps = [];
    const step = async (text, work) => {
      const t0 = performance.now();
      let value;
      try { value = await work(); } catch (e) { steps.push([text, 'failed']); log('step failed', { step: text, message: e && e.message }); throw e; }
      steps.push([text, String(value), Math.round(performance.now() - t0)]);
    };
    let input = raw;
    if (!input) {
      input = hasStorage() ? await gather(step) : MOCK_STUDENT;
    } else {
      await step('Loading record', async () => `${input.classes.length} meetings`);
      await step('Reading chapel record', async () => (input.chapel ? 'found' : 'not on file'));
      await step('Auditing credits', async () => (input.credits ? `${num(input.credits.earned)} earned` : 'partial'));
    }
    if (!input || !input.classes) input = MOCK_STUDENT;
    // The choices made last time on the cards carry over, unless the caller set them: from the
    // saved record, or from the keys used before there was one (wrappedHome, wrappedSemester).
    const last = hasStorage() ? (await storageGet(RECORD_KEY)) || {} : {};
    const kept = async (which, oldKey) => (last[which] !== undefined ? last[which] : hasStorage() ? (await storageGet(oldKey)) || null : null);
    // The one JSON every card is drawn from. Saved, logged in full, and readable with
    // GCCXWrapped.record(); GCCXWrapped.open({ raw: record }) draws the same Wrapped again.
    // Compare online: an account ID made once per browser, and the last name, so the site can
    // show "First L." or "First Last" as the student picks. The last name is everything after
    // the first name in the welcome bar ("Van Dyke" stays whole); the initial is the last word's.
    const account = input.account || (hasStorage() ? await accountId() : undefined);
    const after = (currentUser().name || '').trim().split(/\s+/).slice(1);
    // Last word plus any surname particles before it ("Van Dyke"), so a middle name stays out.
    const PARTICLE = /^(van|von|de|der|den|del|della|da|di|du|la|le|st\.?|ter|ten|dos|das|do|bin|ibn|al|el)$/i;
    let k = after.length - 1; while (k > 0 && PARTICLE.test(after[k - 1])) k--;
    const lastName = after.slice(Math.max(k, 0)).join(' '); const lastWord = after[after.length - 1] || '';
    const given = input.student || {};
    const student = { ...given,
      ...(!given.lastInitial && /^\p{L}/u.test(lastWord) ? { lastInitial: lastWord[0] } : {}),
      ...(!given.last && /^\p{L}/u.test(lastName) ? { last: lastName } : {}) };
    const rec = window.GCCXWrappedStats.record({ ...input, student, account,
      home: input.home !== undefined ? input.home : await kept('home', 'wrappedHome'),
      semester: input.semester !== undefined ? input.semester : await kept('semester', 'wrappedSemester') });
    if (state) state.record = rec;
    if (hasStorage()) storageSet(RECORD_KEY, rec);
    let vm;
    await step('Counting meetings', async () => { vm = viewModel(rec); return num(vm.s.hours.meetings); });
    await step('Counting faculty', async () => { const f = vm.s.faculty; return !f.top ? 'none listed' : f.tie ? `${f.tied}-way tie, ${num(f.top.hours)} hrs` : `${f.top.name}, ${num(f.top.hours)} hrs`; });
    await step('Locating buildings', async () => vm.s.buildings.list.slice(0, 3).map((b) => b.code).join(', ') || 'none');
    await step('Measuring walks', async () => `${num(vm.s.marathon.miles, 1)} mi`);
    await step('Scoring schedule', async () => `${num(vm.s.pain.score)}/100`);
    await step('Typesetting', async () => 'done');
    const S = vm.s;
    log('compiled', {
      record: rec,
      inClass: S.hours, buildings: S.buildings, faculty: S.faculty, walking: { ...S.marathon, route: S.marathon.route.map((r) => r.code) },
      chapel: S.chapel, degree: S.build, painIndex: S.pain, trace: S.trace, steps,
    });
    return vm;
  }

  // ===== 6. the overlay =================================================================
  let state = null;
  const ICON_SHARE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5v10M6 6.5l4-4 4 4M4 11v5.5h12V11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_PREV = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_NEXT = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 4.5v11M13 4.5v11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.2v11.6L15.8 10z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
  const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>';

  function open(opts = {}) {
    if (!opts.force && !available()) { log('closed for the season'); return null; }
    if (state) close();
    const root = document.createElement('div');
    root.className = 'gw-overlay';
    root.id = 'gccx-wrapped';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'GCC Wrapped');
    root.innerHTML = `
      <div class="gw-frame">
        <button class="gw-nav gw-nav--prev" data-act="prev" type="button" aria-label="Previous card" disabled>${ICON_PREV}</button>
        <div class="gw-col">
          <div class="gw-tools">
            <button class="gw-tool gw-tool--icon" data-act="pause" type="button" aria-label="Pause" hidden>${ICON_PAUSE}</button>
            <div class="gw-share" hidden>
              <button class="gw-tool" data-act="share" type="button" aria-haspopup="menu" aria-expanded="false">${ICON_SHARE}<span>Share</span></button>
              <div class="gw-menu" role="menu" hidden>
                <button role="menuitem" data-act="copy-image" type="button">Copy image</button>
                <button role="menuitem" data-act="download-image" type="button">Download image</button>
              </div>
            </div>
            <button class="gw-tool gw-tool--close" data-act="close" type="button" aria-label="Close Wrapped">${ICON_CLOSE}</button>
          </div>
        <div class="gw-stage" tabindex="-1" data-gccx-state="compiling" data-theme="surface">
          <div class="gw-slides"><section class="gw-pending gw-slide gw-slide--surface" data-name="cover">${coverHTML({ first: (opts.raw && opts.raw.student && opts.raw.student.first) || currentUser().first || 'Student', termTitle: guessTerm(), pending: true })}</section></div>
        </div>
        </div>
        <button class="gw-nav gw-nav--next" data-act="next" type="button" aria-label="Next card" disabled>${ICON_NEXT}</button>
      </div>`;
    (opts.mount || document.body).appendChild(root);
    const stage = root.querySelector('.gw-stage');
    state = { root, stage, idx: -1, vm: null, slides: [], opener: opts.opener || document.activeElement };
    state.onKey = onKey;
    root.addEventListener('click', onTap); // a click on the backdrop does nothing: only the X closes
    root.addEventListener('change', (e) => {
      state.shareJob = null; // a picker changes the card, so an image already rendered is stale
      if (e.target.matches('[data-pick="home"]')) setPick('home', e.target.value || null);
      else if (e.target.matches('[data-pick="semester"]')) setPick('semester', Number(e.target.value) || null);
    });
    // Choosing from a picker must not be cut off by the card moving on.
    root.addEventListener('focusin', (e) => { if (e.target.matches('.gw-pick__select')) holdStory(); });
    root.addEventListener('focusout', (e) => { if (e.target.matches('.gw-pick__select')) resumeStory(); });
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('gw-lock');
    stage.focus({ preventScroll: true });
    log('compiling');

    const mine = state;
    const pending = stage.querySelector('.gw-pending');
    const btn = opts.opener && opts.opener.classList && opts.opener.classList.contains('gccx-wrapped-btn') ? opts.opener : null;
    // The card is on screen once the intro ends; the data may arrive before or after that.
    state.lights = startLights(root); // soft lights behind the cards for as long as Wrapped is open
    const shown = btn && !reduced() && root.animate ? flyIn(btn) : Promise.resolve(pending.classList.add('is-active'));
    compile(opts.raw).then(async (vm) => {
      await shown;
      if (state !== mine) return;
      showStory(vm);
    }).catch(async (err) => {
      await shown;
      if (state !== mine) return;
      stage.dataset.gccxState = 'error';
      log('failed', { message: err && err.message });
      const body = pending.querySelector('.gw-body');
      body.innerHTML = `<p class="gw-sub gw-error"><b>Record incomplete.</b> ${esc((err && err.message) || 'Data unavailable.')} Open My Info once, then try again.</p>
        <button class="ux-btn gw-cta" data-act="close" type="button">Close</button>`;
      body.querySelector('button').focus();
    });
    return { close };
  }

  // ----- colours of the lights: from the page's theme ---------------------------------
  // Read from the theme tokens on <html> (not the overlay's pinned light set), so the lights
  // match the theme the student picked. The tab word itself stays rainbow.
  // The theme's strong colours only: its pale tints (accent-soft, selection) wash the lights out.
  const THEME_HUES = ['--x-accent', '--x-search-bg', '--x-info', '--x-nav-active', '--x-bar', '--x-accent-hover'];
  const FALLBACK_HUES = ['#a60000', '#005a8b', '#cc0000'];
  function themeRGB() {
    const cs = getComputedStyle(document.documentElement);
    const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    const rgb = (v) => { // any CSS colour to [r, g, b], via the canvas parser
      probe.clearRect(0, 0, 1, 1); probe.fillStyle = '#000'; probe.fillStyle = v; probe.fillRect(0, 0, 1, 1);
      const d = probe.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]];
    };
    const seen = new Set(); const out = [];
    THEME_HUES.map((k) => cs.getPropertyValue(k).trim()).filter((v) => v && /^(#|rgb|hsl|color)/i.test(v)).forEach((v) => {
      const c = rgb(v); const key = c.join(',');
      if (!seen.has(key)) { seen.add(key); out.push(c); }
    });
    return out.length >= 2 ? out : FALLBACK_HUES.map(rgb);
  }

  // ----- the lights: lava-lamp blobs, coloured by brightness ---------------------------
  // Soft lights sit on random points and drift slowly, bumping into each other and the
  // edges. Each frame the lights' combined brightness is worked out on a small grid (a
  // tenth of the screen) and each brightness mapped to a colour from a looping ramp of
  // the theme's colours (a gradient map), so the bands of brightness are coloured; the
  // ramp slides slowly, so the bands shift from colour to colour. The canvas is scaled
  // up and softened by CSS. About 30 frames a second; stops when Wrapped closes.
  function startLights(root) {
    const cv = document.createElement('canvas');
    cv.className = 'gw-lights'; cv.setAttribute('aria-hidden', 'true'); cv.dataset.gccxState = '7 lights';
    root.insertBefore(cv, root.firstChild);
    const ctx = cv.getContext('2d');
    const W = Math.max(48, Math.ceil(innerWidth / 10)); const H = Math.max(32, Math.ceil(innerHeight / 10));
    cv.width = W; cv.height = H;
    const img = ctx.createImageData(W, H);
    // colour ramp: the theme's colours in a loop, 512 steps
    const hues = themeRGB();
    const LUT = new Uint8ClampedArray(512 * 3);
    for (let i = 0; i < 512; i++) {
      const f = (i / 512) * hues.length; const a = hues[Math.floor(f) % hues.length]; const b = hues[(Math.floor(f) + 1) % hues.length];
      const t = f - Math.floor(f); const s = t * t * (3 - 2 * t);
      for (let k = 0; k < 3; k++) LUT[i * 3 + k] = a[k] + (b[k] - a[k]) * s;
    }
    const rnd = (a, b) => a + Math.random() * (b - a);
    const m = Math.min(W, H);
    // A light is a soft bubble: x, y, radius, speed, plus a dent (depth -1..1, its spring
    // speed, and the direction it faces) and how long ago it last split.
    const bubble = (x, y, r, vx, vy, p) => ({ x, y, r, vx, vy, p, dent: 0, dv: 0, nx: 1, ny: 0, born: -9 });
    const COUNT = 7; const MAX_COUNT = 16; const MIN_R = 0.07 * m; const MAX_R = 0.29 * m;
    const blobs = [];
    for (let k = 0; k < COUNT; k++) { // spread out, so none start already touching
      let b; let tries = 0;
      do { b = bubble(rnd(0.12, 0.88) * W, rnd(0.12, 0.88) * H, rnd(0.16, 0.26) * m, rnd(-1, 1) * m * 0.035, rnd(-1, 1) * m * 0.035, rnd(0, 6.3)); }
      while (++tries < 40 && blobs.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < (o.r + b.r) * 1.15));
      blobs.push(b);
    }
    const edge = (b) => b.r * 1.3; // where a bubble's light visibly ends
    let phase = Math.random(); let last = performance.now(); let raf = 0; let acc = 0; let time = 0;
    // The pointer is a finger on bubbles floating on water, in canvas cells (the canvas is
    // scaled 1.05 about the centre, so undo that).
    //   press   a bubble bends inward where the finger pushes, on a spring: let go and it
    //           springs back past round and wobbles still (with a small nudge away)
    //   slice   a finger moving through a bubble's middle cuts it in two; the halves part
    //           sideways out of the finger's way
    //   fuse    any two lights that drift close pull together and become one again
    //           (see the gravity in step); split ones stay split until that happens
    const finger = { x: 0, y: 0, px: null, py: null, vx: 0, vy: 0, on: 0, seen: false };
    const onMove = (e) => {
      finger.x = (((e.clientX - innerWidth / 2) / 1.05 + innerWidth / 2) / innerWidth) * W;
      finger.y = (((e.clientY - innerHeight / 2) / 1.05 + innerHeight / 2) / innerHeight) * H;
      finger.seen = true;
    };
    const onOut = (e) => { if (!e.relatedTarget) { finger.seen = false; finger.px = null; } };
    const SPRING = 140; const DAMP = 5; // a bubble's skin: about 1.9 wobbles a second, settling in about 1.5 s
    const split = (b, i, ux, uy) => {
      // Cut across the finger's path (ux, uy), or across the dent if it pressed straight in.
      const us = Math.hypot(ux, uy);
      const cx = us > 1e-6 ? -uy / us : -b.ny; const cy = us > 1e-6 ? ux / us : b.nx;
      const r = b.r / Math.SQRT2; const off = b.r * 0.55; const kick = m * 0.35;
      const a = bubble(b.x + cx * off, b.y + cy * off, r, b.vx + cx * kick, b.vy + cy * kick, b.p);
      const c = bubble(b.x - cx * off, b.y - cy * off, r, b.vx - cx * kick, b.vy - cy * kick, b.p + 1.7);
      a.born = c.born = time;
      a.dent = c.dent = 0.35; a.nx = -cx; a.ny = -cy; c.nx = cx; c.ny = cy; // the cut faces bend in, then round out
      blobs.splice(i, 1, a, c);
      cv.dataset.gccxState = `${blobs.length} lights`;
    };
    const step = (dt) => {
      time += dt; phase = (phase + dt * 0.025) % 1; // a full loop of colours in about 40 s
      if (finger.seen && finger.px != null) { // the finger's speed, smoothed
        const k = Math.min(1, dt * 10);
        finger.vx += ((finger.x - finger.px) / dt - finger.vx) * k; finger.vy += ((finger.y - finger.py) / dt - finger.vy) * k;
      } else { finger.vx = 0; finger.vy = 0; }
      const fpx = finger.px; const fpy = finger.py;
      if (finger.seen) { finger.px = finger.x; finger.py = finger.y; }
      finger.on += ((finger.seen ? 1 : 0) - finger.on) * Math.min(1, dt * 4);
      const fs = Math.hypot(finger.vx, finger.vy);
      for (let i = blobs.length - 1; i >= 0; i--) {
        const b = blobs[i];
        b.vy += Math.sin(time * 0.35 + b.p) * m * 0.004 * dt; // rise and sink, like wax in a lamp
        let target = 0;
        if (finger.on > 0.01) {
          const dx = finger.x - b.x; const dy = finger.y - b.y; const d = Math.hypot(dx, dy) || 1e-3;
          const R = edge(b);
          // A slice: the finger's whole path since the last step (a quick cut can cross a
          // bubble in one step) passed near the middle, moving; or it pressed right in.
          let near = d; let seg = 0;
          if (fpx != null) {
            const sx = finger.x - fpx; const sy = finger.y - fpy; const L = sx * sx + sy * sy; seg = Math.sqrt(L) / dt;
            const t = L ? Math.max(0, Math.min(1, ((b.x - fpx) * sx + (b.y - fpy) * sy) / L)) : 0;
            near = Math.hypot(fpx + sx * t - b.x, fpy + sy * t - b.y);
          }
          const canSplit = blobs.length < MAX_COUNT && b.r / Math.SQRT2 >= MIN_R && time - b.born > 0.6;
          const pressedIn = d < R ? ((R - d) / R) * finger.on : 0;
          if (canSplit && near < b.r * 0.3 && (Math.max(seg, fs) > m * 0.25 || pressedIn > 0.85)) { split(b, i, fpx != null ? finger.x - fpx : finger.vx, fpx != null ? finger.y - fpy : finger.vy); continue; }
          if (d < R) {
            target = pressedIn; // how far in the finger is, 0 at the skin
            b.nx = dx / d; b.ny = dy / d;
            // Pressing moves the bubble only a little; mostly it gives way by bending.
            b.vx -= b.nx * target * m * 0.25 * dt; b.vy -= b.ny * target * m * 0.25 * dt;
          }
        }
        // The dent is a damped spring toward how far the finger is in.
        b.dv += (SPRING * (target - b.dent) - DAMP * b.dv) * dt; b.dent += b.dv * dt;
        b.dent = Math.max(-0.4, Math.min(0.95, b.dent));
        // Above drift speed a light glides and slows (water), instead of stopping dead.
        const sp = Math.hypot(b.vx, b.vy); const max = m * 0.06;
        if (sp > max) { const c = Math.min(Math.max(max / sp, Math.exp(-dt * 1.4)), (m * 0.9) / sp); b.vx *= c; b.vy *= c; } // never past 0.9 m/s
        b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.x < b.r * 0.3 && b.vx < 0) b.vx *= -1; if (b.x > W - b.r * 0.3 && b.vx > 0) b.vx *= -1;
        if (b.y < b.r * 0.3 && b.vy < 0) b.vy *= -1; if (b.y > H - b.r * 0.3 && b.vy > 0) b.vy *= -1;
      }
      for (let i = 0; i < blobs.length; i++) {
        for (let j = i + 1; j < blobs.length; j++) {
          const b = blobs[i]; const o = blobs[j];
          const dx = o.x - b.x; const dy = o.y - b.y; const d = Math.hypot(dx, dy) || 1; const sum = b.r + o.r;
          const nx = dx / d; const ny = dy / d;
          const A = b.r * b.r; const B = o.r * o.r; const T = A + B;
          // Gravity: two lights that drift close pull together, match speed (so they meet
          // rather than orbit), neck into one shape, and fuse (mitosis run backwards). Not
          // a pair that would make an oversized light (they bump instead), and not halves
          // that were cut a moment ago.
          if (Math.sqrt(T) <= MAX_R && time - b.born > 4 && time - o.born > 4 && d < sum * 0.9) {
            const near = 1 - d / (sum * 0.9); // 0 at the edge of its reach, 1 together
            const g = m * 0.5 * (0.25 + near) * dt; // heavier lights move less
            b.vx += nx * g * (B / T) * 2; b.vy += ny * g * (B / T) * 2; o.vx -= nx * g * (A / T) * 2; o.vy -= ny * g * (A / T) * 2;
            const k = Math.min(1, dt * 3 * near); const cvx = (b.vx * A + o.vx * B) / T; const cvy = (b.vy * A + o.vy * B) / T;
            b.vx += ((cvx + nx * m * 0.08) - b.vx) * k; b.vy += ((cvy + ny * m * 0.08) - b.vy) * k;
            o.vx += ((cvx - nx * m * 0.08) - o.vx) * k; o.vy += ((cvy - ny * m * 0.08) - o.vy) * k;
            if (d < sum * 0.35) { // one light now: same area, same momentum, stretched along the old axis, then rounding off
              Object.assign(b, { x: (b.x * A + o.x * B) / T, y: (b.y * A + o.y * B) / T, r: Math.sqrt(T), vx: cvx, vy: cvy, dent: -0.35, dv: 0, nx, ny, born: Math.min(b.born, o.born) });
              blobs.splice(j, 1); j--; cv.dataset.gccxState = `${blobs.length} lights`;
            }
            continue;
          }
          const min = sum * 0.75;
          if (d >= min) continue;
          // Bump: swap the speed along the line between them.
          const rel = (b.vx - o.vx) * nx + (b.vy - o.vy) * ny;
          if (rel > 0) { b.vx -= rel * nx; b.vy -= rel * ny; o.vx += rel * nx; o.vy += rel * ny; }
          const push = (min - d) * 0.05; b.x -= nx * push; b.y -= ny * push; o.x += nx * push; o.y += ny * push;
        }
      }
    };
    const draw = () => {
      const px = img.data; let n = 0;
      const nb = blobs.length;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          let v = 0;
          for (let i = 0; i < nb; i++) {
            const b = blobs[i]; const dx = x - b.x; const dy = y - b.y;
            let f = (b.r * b.r) / (dx * dx + dy * dy + 1);
            if (b.dent > 0.01 || b.dent < -0.01) {
              // The dent: a soft hollow on the skin facing the finger, moving in with depth
              // (or, past round on the rebound, a bulge out).
              const R = edge(b); const cx = b.x + b.nx * R * (1 - b.dent); const cy = b.y + b.ny * R * (1 - b.dent);
              const ex = x - cx; const ey = y - cy; const s = b.r * 0.55;
              const g = Math.exp(-(ex * ex + ey * ey) / (s * s));
              f *= b.dent > 0 ? 1 - Math.min(1, b.dent * 1.6) * g : 1 - b.dent * 0.9 * g;
            }
            v += f;
          }
          const t = 1 - Math.exp(-v * 0.55); // brightness 0..1
          const li = (Math.floor(((t * 0.55 + phase) % 1) * 512)) * 3; // about half the ramp from dark to bright
          const glow = t > 0.8 ? ((t - 0.8) / 0.2) * 0.3 : 0; // bright cores lean toward white
          px[n] = LUT[li] + (255 - LUT[li]) * glow; px[n + 1] = LUT[li + 1] + (255 - LUT[li + 1]) * glow; px[n + 2] = LUT[li + 2] + (255 - LUT[li + 2]) * glow;
          px[n + 3] = 235 * Math.min(1, t * 1.3); // the dark gaps let the page show through, dimmed
          n += 4;
        }
      }
      ctx.putImageData(img, 0, 0);
    };
    const still = reduced();
    const loop = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
      if (acc >= 1 / 30) { step(acc); draw(); acc = 0; }
      raf = requestAnimationFrame(loop);
    };
    draw();
    if (!still) {
      raf = requestAnimationFrame(loop);
      addEventListener('pointermove', onMove, { passive: true });
      addEventListener('pointerdown', onMove, { passive: true });
      addEventListener('pointerout', onOut, { passive: true });
    }
    return { el: cv, stop: () => {
      cancelAnimationFrame(raf); cv.remove();
      removeEventListener('pointermove', onMove); removeEventListener('pointerdown', onMove); removeEventListener('pointerout', onOut);
    } };
  }

  // ----- the intro, four seconds on one timeline (labels in ms) ------------------------
  //   FLY      0-1300  the word "Wrapped" leaves the tab and swoops to the centre on a curve
  //                    (a quadratic Bezier bowed to one side), growing to the screen's width
  //   STRETCH  1300-2000  it stretches up and down until it fills the whole screen
  //   DISSOLVE 2000-2700  the word blurs away; the lights come up behind it
  //   MORPH    2600-4000  the card comes into focus (blur to sharp) in front of the lights
  //   CHROME   3600-4000  Share, X and the arrows fade in
  // Transforms, opacity and filter only. Resolves when the card is fully shown.
  const INTRO = { fly: 0, stretch: 1300, dissolve: 2000, morph: 2600, chrome: 3600, end: 4000 };
  function flyIn(btn) {
    const { root, stage } = state;
    const pending = stage.querySelector('.gw-pending');
    const T = INTRO;
    root.classList.add('is-flying');
    const label = btn.querySelector('.gccx-wrapped-label') || btn;
    const b = label.getBoundingClientRect();
    const vw = innerWidth; const vh = innerHeight;
    const word = document.createElement('div');
    word.className = 'gw-flyer'; word.setAttribute('aria-hidden', 'true');
    word.innerHTML = '<span class="gccx-wrapped-label">Wrapped</span>';
    root.appendChild(word);
    // the flying copy's own text box: its width is what has to match the screen's
    const own = word.firstChild.getBoundingClientRect();
    const fw = own.width; const fh = own.height;
    word.style.width = `${fw}px`; word.style.height = `${fh}px`;

    // FLY: on a curve to the centre, growing until it is as wide as the screen.
    const p0 = [b.left + fw / 2, b.top + fh / 2]; const p2 = [vw / 2, vh / 2];
    const dx = p2[0] - p0[0]; const dy = p2[1] - p0[1]; const dist = Math.hypot(dx, dy) || 1;
    const side = p0[0] <= p2[0] ? 1 : -1;
    const bow = dist * 0.9; // control point: off the straight line's midpoint, along its normal
    const clampX = (x) => Math.max(40, Math.min(vw - 40, x)); const clampY = (y) => Math.max(40, Math.min(vh - 40, y));
    const p1 = [clampX(p0[0] + dx / 2 - side * (dy / dist) * bow), clampY(p0[1] + dy / 2 + side * (dx / dist) * bow)];
    const at = (t) => [0, 1].map((k) => (1 - t) * (1 - t) * p0[k] + 2 * (1 - t) * t * p1[k] + t * t * p2[k]);
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // cubic in-out
    const SX = vw / fw;          // as wide as the screen
    const SY = (vh / fh) * 1.25; // the letters (not their line box) as tall as the screen
    const frames = [];
    const flyShare = (T.stretch - T.fly) / (T.dissolve - T.fly);
    for (let i = 0; i <= 40; i++) {
      const t = ease(i / 40);
      const [x, y] = at(t);
      const tilt = Math.sin(Math.PI * t) * -10 * side;
      const sc = 1 + (SX - 1) * t * t; // slow at first, then fills the width as it arrives
      frames.push({ transform: `translate(${(x - fw / 2).toFixed(1)}px, ${(y - fh / 2).toFixed(1)}px) rotate(${tilt.toFixed(2)}deg) scale(${sc.toFixed(3)}, ${sc.toFixed(3)})`, offset: (i / 40) * flyShare });
    }
    const centre = `translate(${(p2[0] - fw / 2).toFixed(1)}px, ${(p2[1] - fh / 2).toFixed(1)}px) rotate(0deg)`;
    frames.push({ transform: `${centre} scale(${SX.toFixed(3)}, ${SY.toFixed(3)})`, offset: 1, easing: 'linear' });
    frames[40].easing = 'cubic-bezier(0.65, 0, 0.35, 1)'; // the stretch: ease in and out
    word.animate(frames, { duration: T.dissolve - T.fly, fill: 'forwards' });
    // DISSOLVE: the word blurs away into the lights.
    word.animate([{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(40px)' }],
      { delay: T.dissolve, duration: T.morph + 100 - T.dissolve, easing: 'ease-in', fill: 'forwards' }); // 'forwards', not 'both': it must not hide the word early
    if (state.lights) state.lights.el.animate([{ opacity: 0 }, { opacity: 1 }], { delay: T.dissolve - 200, duration: 1000, easing: 'ease-out', fill: 'backwards' });

    // MORPH: the card comes into focus.
    const morph = stage.animate([
      { opacity: 0, filter: 'blur(24px)', transform: 'scale(1.08)' },
      { opacity: 1, filter: 'blur(0px)', transform: 'scale(1)' },
    ], { delay: T.morph, duration: T.end - T.morph, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' });
    [...root.querySelectorAll('.gw-tools, .gw-nav')].forEach((el) => el.animate([{ opacity: 0 }, { opacity: 1 }], { delay: T.chrome, duration: T.end - T.chrome, easing: 'ease-out', fill: 'backwards' }));
    const lines = setTimeout(() => pending && pending.classList.add('is-active'), T.morph + 200);
    return morph.finished.catch(() => null).then(() => {
      clearTimeout(lines);
      if (pending) pending.classList.add('is-active');
      word.remove();
      root.classList.add('is-flown');
      root.classList.remove('is-flying');
    });
  }

  // Draws every card and progress segment once. A card whose when() says no stays in the
  // page, skipped, so a card can be turned on or off without redrawing the others.
  const slideHTML = (sl, vm) => `<section class="gw-slide gw-slide--${sl.theme}" data-name="${sl.name}"${sl.tier && sl.tier(vm) ? ` data-tier="${esc(sl.tier(vm))}"` : ''} aria-hidden="true">${sl.render(vm)}</section>`;
  function renderSlides() {
    const { stage, vm } = state;
    const progress = `<div class="gw-progress" aria-hidden="true">${SLIDES.map((sl) => `<span data-name="${sl.name}"><i></i></span>`).join('')}</div>`;
    const pending = stage.querySelector('.gw-slides > .gw-pending');
    if (pending && SLIDES[0].name === 'cover') {
      // The loading cover stays on screen and becomes the real one: the other cards go in
      // after it, and only its unknown values and its button change (fillCover).
      pending.parentNode.insertAdjacentHTML('beforebegin', progress);
      pending.insertAdjacentHTML('afterend', SLIDES.slice(1).map((sl) => slideHTML(sl, vm)).join(''));
      fillCover(pending, vm);
    } else {
      stage.insertAdjacentHTML('beforeend', `${progress}<div class="gw-slides">${SLIDES.map((sl) => slideHTML(sl, vm)).join('')}</div>`);
    }
    applyVisibility();
    state.idx = -1;
    go(0);
  }
  function applyVisibility() {
    const { stage, vm } = state;
    state.slides = SLIDES.filter((sl) => !sl.when || sl.when(vm));
    const on = new Set(state.slides.map((sl) => sl.name));
    stage.querySelectorAll('.gw-progress span, .gw-slides .gw-slide').forEach((el) => el.classList.toggle('is-skip', !on.has(el.dataset.name)));
    state.slides.forEach((sl, i) => stage.querySelector(`.gw-slides .gw-slide[data-name="${sl.name}"]`)
      .setAttribute('aria-label', `Card ${i + 1} of ${state.slides.length}`));
  }

  // Loading cover -> finished cover, in place: no re-render, so nothing on it moves. Values
  // the compile changed are swapped in (from the cover's own escaped render), and the
  // greyed Loading button turns into Open the record.
  function fillCover(el, vm) {
    const done = document.createElement('div');
    done.innerHTML = SLIDES[0].render(vm);
    const title = el.querySelector('.gw-title'); const doneTitle = done.querySelector('.gw-title');
    if (title && doneTitle && title.textContent !== doneTitle.textContent) title.innerHTML = doneTitle.innerHTML;
    const dds = el.querySelectorAll('.gw-rows dd'); const doneDds = done.querySelectorAll('.gw-rows dd');
    dds.forEach((dd, i) => {
      if (!doneDds[i] || dd.innerHTML === doneDds[i].innerHTML) return;
      const was = dd.querySelector('.gw-wait');
      dd.innerHTML = doneDds[i].innerHTML;
      if (was) dd.classList.add('gw-filled');
    });
    const btn = el.querySelector('.gw-cta'); const doneBtn = done.querySelector('.gw-cta');
    if (btn && doneBtn) {
      btn.classList.remove('is-loading'); btn.disabled = false; btn.removeAttribute('aria-busy');
      btn.dataset.act = doneBtn.dataset.act; btn.innerHTML = doneBtn.innerHTML;
    }
    el.classList.remove('gw-pending');
  }

  function showStory(vm) {
    const stage = state.stage;
    state.vm = vm;
    if (!stage.querySelector('.gw-live')) stage.insertAdjacentHTML('beforeend', '<p class="gw-live" aria-live="polite"></p>');
    renderSlides();
    state.root.querySelector('.gw-share').hidden = false;
    log('ready', { slides: state.slides.length });
  }

  // A picker changed ("Where you live" or "Your semester"): work the numbers out again and
  // redraw only the cards that use it, in place, so nothing jumps. The choice is kept.
  const PICKS = {
    home: { cards: ['walking', 'pain', 'summary'] },
    semester: { cards: ['time'] },
  };
  function setPick(which, value) {
    if (!state || !state.record) return;
    const pick = PICKS[which];
    state.record = { ...state.record, [which]: value };
    if (hasStorage()) storageSet(RECORD_KEY, state.record);
    const vm = viewModel(state.record);
    state.vm = vm;
    pick.cards.forEach((name) => {
      const sl = SLIDES.find((x) => x.name === name);
      const el = state.stage.querySelector(`.gw-slides .gw-slide[data-name="${name}"]`);
      if (sl && el) el.innerHTML = sl.render(vm);
    });
    const sel = state.stage.querySelector(`[data-pick="${which}"]`);
    if (sel) sel.focus();
    log('pick', { which, set: value != null });
  }

  function close() {
    if (!state) return;
    const { root, opener, onKey: k } = state;
    document.removeEventListener('keydown', k);
    clearTimeout(state.storyTimer);
    if (state.lights) state.lights.stop();
    document.documentElement.classList.remove('gw-lock');
    root.remove();
    state = null;
    log('closed');
    if (opener && opener.focus && opener.isConnected) opener.focus({ preventScroll: true });
  }

  function go(i, still) {
    if (!state || !state.vm) return;
    const n = state.slides.length;
    i = Math.max(0, Math.min(n - 1, i));
    if (i === state.idx && !still) return;
    closeMenu();
    clearTimeout(state.beatTimer);
    clearTimeout(state.guessTimer);
    stopStory();
    const sl = state.slides[i];
    const all = [...state.stage.querySelectorAll('.gw-slides .gw-slide')];
    const target = all.find((el) => el.dataset.name === sl.name);
    // A guess card opens fresh every time (after Replay, too).
    if (sl.guess && target) target.querySelectorAll('.gw-guess').forEach((box) => {
      box.classList.remove('is-done');
      box.querySelectorAll('.gw-guess__btn').forEach((btn) => { btn.disabled = false; btn.classList.remove('is-right', 'is-wrong'); });
    });
    const prev = state.idx >= 0 && state.slides[state.idx] ? all.find((el) => el.dataset.name === state.slides[state.idx].name) : null;
    const back = i < state.idx;
    all.forEach((el) => el.classList.remove('is-prev'));
    if (prev && prev !== target && !still) {
      prev.classList.add('is-prev');
      clearTimeout(state.prevTimer);
      state.prevTimer = setTimeout(() => prev.classList.remove('is-prev'), 720);
    }
    all.forEach((el) => {
      const on = el === target;
      el.classList.toggle('is-active', on);
      el.classList.toggle('is-back', back && on);
      el.setAttribute('aria-hidden', on ? 'false' : 'true');
      el.querySelectorAll('button').forEach((b) => { if (on) b.removeAttribute('tabindex'); else b.tabIndex = -1; });
    });
    updateProgress(i);
    state.from = state.idx;
    state.idx = i;
    state.stage.dataset.gccxState = `slide-${i + 1}`;
    state.stage.dataset.theme = sl.theme;
    if (target.dataset.tier) state.stage.dataset.tier = target.dataset.tier; else delete state.stage.dataset.tier;
    state.root.querySelector('.gw-nav--prev').disabled = i === 0;
    state.root.querySelector('.gw-nav--next').disabled = i === n - 1;
    state.stage.querySelector('.gw-live').textContent = sl.beat || sl.plain ? target.textContent.replace(/\s+/g, ' ').trim() : `Card ${i + 1} of ${n}: ${sl.name}`;
    state.root.querySelector('.gw-share').hidden = !!(sl.beat || sl.plain);
    if (sl.beat && !sl.guess && !still && i > (state.from ?? -1) && !state.paused) startBeat(i);
    if (!sl.beat && !still && i < n - 1) startStory(i);
    pauseButton();
    if (!still) countUp(target);
  }

  // ----- story timer: a data card moves on after STORY_MS --------------------------------
  function storyPill() {
    const sl = state.slides[state.idx];
    return sl && state.stage.querySelector(`.gw-progress span[data-name="${sl.name}"]`);
  }
  function stopStory() {
    clearTimeout(state.storyTimer);
    state.story = null;
    state.stage.querySelectorAll('.gw-progress .is-timed').forEach((el) => el.classList.remove('is-timed', 'is-held'));
  }
  function startStory(i) {
    state.story = { i, left: STORY_MS, at: Date.now(), held: false };
    const pill = storyPill();
    if (pill) {
      pill.style.setProperty('--gw-story', `${STORY_MS}ms`);
      pill.classList.add('is-timed');
    }
    state.storyTimer = setTimeout(() => { if (state && state.idx === i) go(i + 1); }, STORY_MS);
    if (state.paused) holdStory();
  }
  function startBeat(i) {
    state.beatTimer = setTimeout(() => { if (state && state.idx === i) go(i + 1); }, reduced() ? BEAT_MS + 1000 : BEAT_MS);
  }
  // Play/pause: stops the cards moving on by themselves until Play, across cards. Nothing to
  // pause on a guess (it waits for a tap) or the last card, so the button is not shown there.
  const timedCard = () => { const sl = state.slides[state.idx]; return !!sl && !sl.guess && state.idx < state.slides.length - 1; };
  function pauseButton() {
    const b = state.root.querySelector('[data-act="pause"]');
    b.hidden = !timedCard(); // like Share, it is not there on cards where it does nothing
    b.setAttribute('aria-label', state.paused ? 'Play' : 'Pause');
    b.innerHTML = state.paused ? ICON_PLAY : ICON_PAUSE;
  }
  function setPaused(on) {
    state.paused = on;
    const sl = state.slides[state.idx];
    if (on) { holdStory(); clearTimeout(state.beatTimer); }
    else if (sl && sl.beat && !sl.guess) startBeat(state.idx);
    else resumeStory();
    pauseButton();
  }
  function holdStory() {
    const st = state && state.story;
    if (!st || st.held) return;
    clearTimeout(state.storyTimer);
    st.left = Math.max(0, st.left - (Date.now() - st.at));
    st.held = true;
    const pill = storyPill();
    if (pill) pill.classList.add('is-held');
  }
  function resumeStory() {
    const st = state && state.story;
    if (!st || !st.held || menuOpen() || state.paused) return;
    if (state.root.contains(document.activeElement) && document.activeElement.matches('.gw-pick__select')) return;
    st.held = false;
    st.at = Date.now();
    const pill = storyPill();
    if (pill) pill.classList.remove('is-held');
    state.storyTimer = setTimeout(() => { if (state && state.idx === st.i) go(st.i + 1); }, st.left);
  }
  function updateProgress(i) {
    const names = state.slides.map((sl) => sl.name);
    state.stage.querySelectorAll('.gw-progress span').forEach((el) => {
      const k = names.indexOf(el.dataset.name);
      el.classList.toggle('is-done', k >= 0 && k < i);
      el.classList.toggle('is-now', k === i);
      el.classList.toggle('is-skip', k < 0);
    });
  }

  let countRun = 0; // bumps on every card change, so count-ups on a card left behind stop
  function countUp(slide) {
    const run = ++countRun;
    slide.querySelectorAll('[data-count]').forEach((el) => {
      const to = Number(el.dataset.count); const d = Number(el.dataset.dec || 0);
      if (reduced() || !Number.isFinite(to)) { el.textContent = num(to, d); return; }
      const t0 = performance.now(); const dur = 1100;
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        el.textContent = num(to * (1 - Math.pow(1 - p, 4)), d);
        if (run !== countRun) { el.textContent = num(to, d); return; } // card left: settle, stop
        if (p < 1 && el.isConnected) requestAnimationFrame(tick);
      };
      el.textContent = num(0, d);
      requestAnimationFrame(tick);
    });
  }

  function onTap(e) {
    if (!state) return;
    const btn = e.target.closest('[data-act]');
    if (btn && !btn.disabled) {
      const act = btn.dataset.act;
      if (act === 'next') go(state.idx + 1);
      else if (act === 'prev') go(state.idx - 1);
      else if (act === 'close') close();
      else if (act === 'replay') { state.idx = -1; go(0); }
      else if (act === 'guess') guess(btn);
      else if (act === 'thanks-menu') { const m = btn.nextElementSibling; m.hidden = !m.hidden; btn.setAttribute('aria-expanded', String(!m.hidden)); }
      else if (act === 'share') toggleMenu();
      else if (act === 'pause') setPaused(!state.paused);
      else if (act === 'copy-image') shareImage('copy', btn);
      else if (act === 'download-image') shareImage('download', btn);
      else if (act === 'compare-online') compareOnline(btn);
      return;
    }
    if (!e.target.closest('.gw-menu, .gw-share')) closeMenu();
    if (e.target.closest('a[href]')) return; // a thank-you link opens the mail draft, nothing more
    // Taps on the card itself: left 30% back, the rest forward. The backdrop does nothing.
    if (!state.vm || !e.target.closest('.gw-stage') || e.target.closest('.gw-rows, .gw-pick')) return;
    const r = state.stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    go(state.idx + (x < 0.3 ? -1 : 1));
  }

  // A guess: the buttons show the answer (the right one marked, a wrong pick crossed), a
  // right pick sets off confetti, and after a moment the card it was about opens, unchanged.
  const GUESS_REVEAL_MS = 900;
  function guess(btn) {
    const sl = state.slides[state.idx];
    const answer = sl.guess(state.vm);
    const right = btn.dataset.guess === answer;
    const box = btn.closest('.gw-guess');
    if (!box || box.classList.contains('is-done')) return;
    box.classList.add('is-done');
    box.querySelectorAll('.gw-guess__btn').forEach((b) => {
      b.disabled = true;
      b.classList.toggle('is-right', b.dataset.guess === answer);
      b.classList.toggle('is-wrong', b === btn && !right);
    });
    if (right) confetti(btn);
    const at = state.idx;
    log('guess', { card: sl.name, right });
    state.guessTimer = setTimeout(() => { if (state && state.idx === at) go(at + 1); }, GUESS_REVEAL_MS);
  }

  // Confetti from a button, drawn on a canvas over the stage (not part of any card, so never
  // in a share image). It carries on over the next card, then removes itself. None with
  // reduced motion: the right answer is still marked on its button.
  const CONFETTI_MS = 2200;
  function confetti(from) {
    if (reduced() || !state) return;
    const stage = state.stage;
    const box = stage.getBoundingClientRect(); const b = from.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cv = document.createElement('canvas');
    cv.className = 'gw-confetti';
    cv.width = Math.round(box.width * dpr); cv.height = Math.round(box.height * dpr);
    stage.appendChild(cv);
    const x = cv.getContext('2d'); x.scale(dpr, dpr);
    const css = getComputedStyle(stage);
    const colors = [css.getPropertyValue('--x-accent').trim() || '#a60000', '#ffffff', '#f2c14e', '#e9e4da'];
    const ox = b.left - box.left + b.width / 2; const oy = b.top - box.top + b.height / 2;
    const u = box.width / 100; // sizes follow the card's width, as the cards' cqw units do
    const bits = Array.from({ length: 110 }, () => {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 0.9;
      const v = (0.9 + Math.random() * 1.1) * u * 1.6;
      return { x: ox + (Math.random() - 0.5) * b.width * 0.6, y: oy, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 1.3,
        w: u * (1 + Math.random() * 1.2), h: u * (0.5 + Math.random() * 0.6), r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.35,
        c: colors[Math.floor(Math.random() * colors.length)], wob: Math.random() * Math.PI * 2 };
    });
    const t0 = performance.now(); let last = t0;
    const frame = (now) => {
      if (!cv.isConnected) return;
      const dt = Math.min(2.5, (now - last) / 16.7); last = now;
      const age = (now - t0) / CONFETTI_MS;
      if (age >= 1) { cv.remove(); return; }
      x.clearRect(0, 0, box.width, box.height);
      x.globalAlpha = age > 0.7 ? (1 - age) / 0.3 : 1;
      bits.forEach((p) => {
        p.vx *= Math.pow(0.985, dt); p.vy = p.vy * Math.pow(0.985, dt) + 0.09 * u * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.wob += 0.12 * dt;
        x.save(); x.translate(p.x, p.y); x.rotate(p.r);
        x.fillStyle = p.c; x.fillRect(-p.w / 2, -p.h / 2 * Math.abs(Math.cos(p.wob)), p.w, p.h * Math.abs(Math.cos(p.wob)));
        x.restore();
      });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  function onKey(e) {
    if (!state) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      if (menuOpen()) { closeMenu(); state.root.querySelector('[data-act="share"]').focus(); } else close();
      return;
    }
    if (e.target && e.target.closest && e.target.closest('.gw-overlay select')) return; // arrows pick a hall there
    if (e.target && e.target.closest && e.target.closest('.gw-overlay button') && (e.key === ' ' || e.key === 'Enter')) return;
    if (!state.vm) return;
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(state.idx + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(state.idx - 1); }
  }

  // ===== 7. share menu: copy or download the current card as a 1080x1920 image ============
  const menuOpen = () => state && !state.root.querySelector('.gw-menu').hidden;
  function toggleMenu() {
    const menu = state.root.querySelector('.gw-menu');
    const btn = state.root.querySelector('[data-act="share"]');
    menu.hidden = !menu.hidden;
    btn.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) { holdStory(); menu.querySelector('button').focus(); shareJob(); } // render while they choose
    else resumeStory();
  }
  function closeMenu() {
    if (!state) return;
    const menu = state.root.querySelector('.gw-menu');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    state.root.querySelector('[data-act="share"]').setAttribute('aria-expanded', 'false');
    resumeStory();
  }

  // The current card's PNG, started when the share menu opens so Copy and Download find it
  // ready (or nearly). Kept while the same card is showing; a picker change drops it.
  function shareJob() {
    const idx = state.idx;
    if (state.shareJob && state.shareJob.idx === idx) return state.shareJob.blob;
    const sl = state.slides[idx];
    const t0 = performance.now();
    const blob = (async () => {
      // The card exactly as it is on screen; the hand-drawn layout only if that fails.
      let canvas;
      try { canvas = await snapshotCard(sl); } catch (err) {
        log('snapshot failed, using the drawn layout', { message: err && err.message });
        canvas = sl.name === 'summary' ? await renderStory(state.vm) : await drawCard(state.vm, sl.share(state.vm));
      }
      const png = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      log('share image ready', { card: sl.name, ms: Math.round(performance.now() - t0) });
      return png;
    })();
    blob.catch(() => { if (state && state.shareJob && state.shareJob.blob === blob) state.shareJob = null; });
    state.shareJob = { idx, blob };
    return blob;
  }

  // The record goes to the background worker, which signs it; the link opens in a new tab.
  // The record rides after '#', so it never reaches the site's server logs in a URL.
  async function compareOnline(btn) {
    const text = btn.textContent;
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      // The worker holds the record and opens the consent page in a new tab; nothing leaves the
      // browser until the student agrees there.
      const res = await new Promise((r) => chrome.runtime.sendMessage({ type: 'wrapped-link', record: state.record }, (x) => r(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : x)));
      if (!res || !res.consent) throw new Error(res && res.error === 'unavailable' ? 'Not available in this build' : 'Could not open');
      btn.textContent = 'Opened';
      log('compare online', { ok: true });
    } catch (err) {
      btn.textContent = err.message;
      log('compare online failed', { message: err && err.message });
    }
    setTimeout(() => { if (btn.isConnected) { btn.disabled = false; btn.textContent = text; } }, 1600);
  }

  async function shareImage(how, btn) {
    const text = btn.textContent;
    const sl = state.slides[state.idx];
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      const blob = await shareJob();
      if (how === 'copy') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        btn.textContent = 'Copied';
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = `gcc-wrapped-${state.vm.fileId}-${sl.name}.png`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        btn.textContent = 'Saved';
      }
      log('share', { how, card: sl.name });
    } catch (err) {
      btn.textContent = how === 'copy' ? 'Copy failed. Use download.' : 'Export failed';
      log('share failed', { how, message: err && err.message });
    }
    setTimeout(() => { if (btn.isConnected) { btn.disabled = false; btn.textContent = text; closeMenu(); } }, 1400);
  }

  // ---- snapshot: the visible card, copied with its computed styles into an SVG
  // foreignObject, fonts embedded, drawn onto a 1080x1920 story image ----
  const fontCache = new Map(); // font url -> data: URL
  const toDataUrl = (buf, type) => {
    let bin = ''; const bytes = new Uint8Array(buf);
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return `data:${type};base64,${btoa(bin)}`;
  };
  // @font-face rules for the families the card uses, with each file inlined. Only
  // fonts.gstatic.com files (GCCX.safeUrl 'font'); any other source is left out.
  async function embeddedFonts(families) {
    const want = new Set([...families].map((f) => f.toLowerCase()));
    // @font-face rules as text: the extension's fonts.css (on myGCC it is injected by the
    // manifest and invisible to document.styleSheets, so the background worker reads it),
    // plus any readable page sheet (the demo links the same file).
    const texts = [];
    try { texts.push(await new Promise((r) => chrome.runtime.sendMessage({ type: 'font-css' }, (t) => r((!chrome.runtime.lastError && typeof t === 'string') ? t : '')))); } catch (e) { /* not in the extension */ }
    for (const sheet of document.styleSheets) {
      let list; try { list = sheet.cssRules; } catch (e) { continue; }
      for (const r of list) if (r.type === CSSRule.FONT_FACE_RULE) texts.push(r.cssText);
    }
    const seen = new Set(); const out = [];
    for (const rule of texts.join('\n').match(/@font-face\s*\{[^}]*\}/g) || []) {
      const fam = ((/font-family:\s*([^;]+);/.exec(rule) || [])[1] || '').replace(/["']/g, '').trim().toLowerCase();
      if (!want.has(fam)) continue;
      const m = /url\(["']?([^"')]+)["']?\)/.exec(rule);
      const url = m && window.GCCX && GCCX.safeUrl ? GCCX.safeUrl(m[1], 'font') : null;
      if (!url || seen.has(url)) continue;
      seen.add(url);
      if (!fontCache.has(url)) {
        const res = await fetch(url, { credentials: 'omit' }).catch(() => null);
        if (!res || !res.ok) continue;
        fontCache.set(url, toDataUrl(await res.arrayBuffer(), 'font/woff2'));
      }
      out.push(rule.replace(m[0], `url("${fontCache.get(url)}")`));
    }
    log('share fonts', { want: [...want], embedded: out.length });
    return out.join('\n');
  }
  // A copy of `el` with every computed style written inline, frozen (no animation).
  function frozenCopy(el, families) {
    const copy = el.cloneNode(true);
    const walk = (src, dst) => {
      if (src.nodeType !== 1) return;
      const cs = getComputedStyle(src);
      let css = '';
      for (let i = 0; i < cs.length; i++) { const k = cs[i]; css += `${k}:${cs.getPropertyValue(k)};`; }
      // Boxes that hold text size to that text in the image, so a different font cannot
      // overflow a width or height measured on screen.
      const hasText = [...src.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (hasText) css += 'width:auto;height:auto;min-width:0;min-height:0;block-size:auto;inline-size:auto;';
      dst.setAttribute('style', `${css}animation:none;transition:none;`);
      (cs.fontFamily || '').split(',').forEach((f) => families.add(f.replace(/["']/g, '').trim()));
      if (src.tagName === 'SELECT') { // a picker shows as plain text with its current choice
        const span = document.createElement('span');
        span.setAttribute('style', dst.getAttribute('style'));
        span.style.display = 'inline-flex'; span.style.alignItems = 'center';
        span.textContent = src.options[src.selectedIndex] ? src.options[src.selectedIndex].text : '';
        dst.replaceWith(span);
        return;
      }
      for (let i = 0; i < src.children.length; i++) walk(src.children[i], dst.children[i]);
    };
    walk(el, copy);
    // Buttons are not part of the image (with the reveal wrapper around them, so no gap is left).
    copy.querySelectorAll('.gw-actions, .gw-cta, .gw-thanks, .gw-thanks-wrap').forEach((n) => (n.closest('.gw-r--block') || n).remove());
    return copy;
  }
  async function snapshotCard(sl) {
    const stage = state.stage;
    const slide = stage.querySelector(`.gw-slides .gw-slide[data-name="${sl.name}"]`);
    // The menu can open while the card is still revealing: let that finish first, so the
    // image is not caught mid-move (looping animations never finish, so they are skipped).
    await Promise.all(slide.getAnimations({ subtree: true })
      .filter((a) => a.effect && a.effect.getComputedTiming().iterations !== Infinity)
      .map((a) => a.finished.catch(() => null)));
    // The card is 9:16, so the image is the card itself, edge to edge, at 1080x1920.
    const r = stage.getBoundingClientRect();
    const w = Math.round(r.width); const h = Math.round(r.height);
    const families = new Set();
    const card = frozenCopy(slide, families);
    card.style.margin = '0';
    const frame = document.createElement('div');
    frame.setAttribute('style', `position:relative;width:${w}px;height:${h}px;overflow:hidden;background-color:${getComputedStyle(slide).backgroundColor};`);
    card.style.position = 'absolute'; card.style.inset = '0'; card.style.visibility = 'visible'; card.style.clipPath = 'none'; card.style.opacity = '1'; card.style.transform = 'none';
    // Story safe margin: Instagram and Snapchat cover the top and bottom of a 1080x1920 story
    // with their own bars, so the image keeps content clear of both (1080 px = 100cqw).
    const cq = w / 100;
    const SAFE_TOP = 22; const SAFE_BOTTOM = 22; // cqw: about 240 px top and bottom
    card.style.paddingTop = `${cq * SAFE_TOP}px`;
    if (sl.name === 'summary') {
      // The summary card's edge may cross the line; its text (4cqw inside) stays clear.
      card.style.paddingTop = `${cq * (SAFE_TOP - 4)}px`;
      card.style.paddingBottom = `${cq * (SAFE_BOTTOM - 4)}px`;
      const inner = card.querySelector('.gw-card'); if (inner) inner.style.gap = `${cq * 2.4}px`;
    }
    else { // the summary card carries its own byline
      // Byline above the bottom safe line, in the card's own colour; content moves up to make room.
      const lines = [`${state.vm.termTitle} · Generated by aBetterMyGCC`, 'Search “mygcc” on the Chrome Web Store'];
      card.style.paddingBottom = `${cq * (SAFE_BOTTOM + 3.9 * lines.length + 2)}px`;
      card.style.gap = `${cq * 3}px`; // the margins take the room the head-to-body gap had
      const by = document.createElement('div');
      by.setAttribute('style', `position:absolute;left:0;right:0;bottom:${cq * SAFE_BOTTOM}px;margin:0;text-align:center;font:500 ${cq * 2.6}px/1.5 ${getComputedStyle(slide).fontFamily};color:inherit;opacity:.72;`);
      by.innerHTML = lines.map(esc).join('<br>');
      card.appendChild(by);
    }
    frame.appendChild(card);
    const fonts = await embeddedFonts(families);
    const xhtml = new XMLSerializer().serializeToString(frame);
    // Rendered at the export size (not the on-screen size, then stretched) so it stays sharp.
    const W = 1080; const H = 1920;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${fonts}</style>${xhtml}</div></foreignObject></svg>`;
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('card image did not load')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    cv.getContext('2d').drawImage(img, 0, 0, W, H);
    return cv;
  }

  // Light palette, always: the overlay pins these tokens (wrapped.css), so read them there.
  function tokens() {
    const cs = getComputedStyle(state ? state.root : document.documentElement);
    const v = (name, fallback) => (cs.getPropertyValue(name) || '').trim() || fallback;
    return {
      bg: v('--x-bg', '#f5f5f6'), surface: v('--x-surface', '#ffffff'), ink: v('--x-ink', '#1e1e1e'),
      muted: v('--x-muted', '#504f54'), rule: v('--x-rule', '#e1e1e4'), tone: v('--x-ground-muted', '#efeff1'),
      accent: v('--x-accent', '#a60000'), accentInk: v('--x-accent-ink', '#ffffff'), accentSoft: v('--x-accent-soft', '#f7e8e8'),
      display: v('--x-display', 'Georgia, serif'), sans: v('--x-sans', 'system-ui, sans-serif'),
    };
  }

  async function canvasKit() {
    const T = tokens();
    if (document.fonts) {
      await Promise.all([`600 100px ${T.display}`, `500 40px ${T.sans}`, `600 40px ${T.sans}`].map((f) => document.fonts.load(f).catch(() => null)));
    }
    const W = 1080; const H = 1920;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    const font = (f) => { x.font = f; };
    const text = (t, px, py, color, align = 'left') => { x.fillStyle = color; x.textAlign = align; x.textBaseline = 'alphabetic'; x.fillText(String(t), px, py); };
    const fit = (t, maxW, size, family, weight) => {
      let px = size; font(`${weight} ${px}px ${family}`);
      while (x.measureText(t).width > maxW && px > 24) { px -= 2; font(`${weight} ${px}px ${family}`); }
      return px;
    };
    // Text that must stay inside maxW: shrink it, then cut it short with an ellipsis.
    const clip = (t, maxW) => { let out = String(t); if (x.measureText(out).width <= maxW) return out; while (out.length > 1 && x.measureText(`${out}…`).width > maxW) out = out.slice(0, -1); return `${out.trimEnd()}…`; };
    const wrap = (t, maxW) => {
      const words = String(t).split(/\s+/); const lines = []; let line = '';
      words.forEach((w) => { const next = line ? `${line} ${w}` : w; if (x.measureText(next).width > maxW && line) { lines.push(line); line = w; } else line = next; });
      if (line) lines.push(line);
      return lines;
    };
    const rr = (rx, ry, w, h, r, fill, stroke) => {
      x.beginPath(); x.roundRect(rx, ry, w, h, r);
      if (fill) { x.fillStyle = fill; x.fill(); }
      if (stroke) { x.strokeStyle = stroke; x.lineWidth = 2; x.stroke(); }
    };
    const M = 72; const cw = W - M * 2;
    // Content is drawn from y = 0 on its own canvas; finish() centers it on the card.
    return { T, W, H, cv, x, font, text, fit, clip, wrap, rr, M, cw, L: M + 64, inner: cw - 128, room: H - 240 - 120 - 190 };
  }
  // The finished image: page ground, the card, the content a little above center, footer.
  function finish(k, contentH, footer) {
    const { T, W, H, M, cw } = k;
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const x = out.getContext('2d');
    x.fillStyle = T.bg; x.fillRect(0, 0, W, H);
    x.beginPath(); x.roundRect(M, 120, cw, H - 240, 48); x.fillStyle = T.surface; x.fill(); x.strokeStyle = T.rule; x.lineWidth = 2; x.stroke();
    const top = 120 + 110; const slack = Math.max(0, k.room - contentH);
    x.drawImage(k.cv, 0, Math.round(top + slack * 0.42));
    x.textAlign = 'center'; x.fillStyle = T.muted; x.textBaseline = 'alphabetic';
    footer.forEach((line, i) => { x.font = `500 ${i ? 22 : 28}px ${T.sans}`; x.fillText(line, W / 2, H - 172 + i * 36); });
    return out;
  }

  // A card's image: label, big figure, a line, an optional map, then labeled rows.
  async function drawCard(vm, spec) {
    const k = await canvasKit();
    const { T, x, font, text, fit, clip, wrap, rr, L, inner } = k;
    let y = 40;
    if (spec.title) {
      font(`600 112px ${T.display}`);
      spec.title.forEach((t, i) => { fit(t, inner, 112, T.display, '600'); text(t, L, y + 40 + i * 118, i ? T.accent : T.ink); });
      y += 40 + spec.title.length * 118 + 40;
    } else {
      font(`500 38px ${T.sans}`); text(spec.label, L, y, T.muted);
      y += 40;
      const size = spec.small ? 150 : 300;
      const px = fit(spec.value, inner - (spec.unit ? 200 : 0), size, T.display, '600');
      text(spec.value, L, y + px * 0.86, T.ink);
      if (spec.unit) { const vw = x.measureText(spec.value).width; font(`600 ${Math.round(px * 0.3)}px ${T.display}`); text(spec.unit, L + vw + 18, y + px * 0.86, T.accent); }
      y += px * 0.86 + (spec.small ? 90 : 70);
      if (spec.sub) {
        font(`500 44px ${T.sans}`);
        wrap(spec.sub, inner).slice(0, 3).forEach((ln, i) => text(ln, L, y + i * 58, T.muted));
        y += Math.min(3, wrap(spec.sub, inner).length) * 58 + 30;
      }
    }
    if (spec.map && window.GCCXCampusMap) {
      const mw = inner; const mh = Math.round(inner * 0.62);
      const svg = mapSVG(spec.map, 320, Math.round(320 * 0.62))
        .replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${mw}" height="${mh}" `)
        .replace('</svg>', `<style>${MAP_CSS(T)}</style></svg>`);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
      rr(L, y, mw, mh, 28, T.tone);
      x.save(); x.beginPath(); x.roundRect(L, y, mw, mh, 28); x.clip(); x.drawImage(img, L, y, mw, mh); x.restore();
      y += mh + 30;
    }
    const rows = (spec.rows || []).filter((r) => r && r[1] != null);
    if (rows.length) {
      const rh = 96; const n = Math.min(rows.length, Math.max(0, Math.floor((k.room - y - 20) / rh)));
      if (n) {
        rr(L, y, inner, n * rh + 20, 28, T.tone);
        rows.slice(0, n).forEach(([kk, v, hot], i) => {
          const ry = y + 10 + i * rh;
          if (hot) rr(L + 10, ry + 4, inner - 20, rh - 8, 20, T.accent);
          else if (i && !rows[i - 1][2]) { x.fillStyle = T.rule; x.fillRect(L + 36, ry, inner - 72, 2); }
          font(`${hot ? 600 : 500} 36px ${T.sans}`); const kw = Math.min(x.measureText(kk).width, inner * 0.5); text(clip(kk, inner * 0.5), L + 36, ry + 60, hot ? T.accentInk : T.muted);
          const room = inner - 72 - kw - 40; fit(v, room, 38, T.sans, '600'); text(clip(v, room), L + inner - 36, ry + 60, hot ? T.accentInk : T.ink, 'right');
        });
        y += n * rh + 20;
      }
    }
    const footer = [`${vm.termTitle} · Generated by aBetterMyGCC`, 'Search “mygcc” on the Chrome Web Store'];
    if (spec.map) footer.push('Map data © OpenStreetMap contributors');
    return finish(k, y, footer);
  }
  // The map's own styles, inlined when it is drawn into an image.
  const MAP_CSS = (T) => `.gw-map__roads path{fill:none;stroke:#e6e4df;stroke-linecap:round;stroke-linejoin:round}
    .gw-map__paths path{fill:none;stroke:#cfccc4;stroke-linecap:round;stroke-linejoin:round}
    .gw-map__blds path{fill:#d9d5cc;stroke:#bdb7ab;stroke-width:.7}.gw-map__blds path.is-hot{fill:#ecc4c4;stroke:${T.accent};stroke-width:1.2}
    .gw-map__route{fill:none;stroke:${T.accent};stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
    .gw-map__pin circle{fill:#fff;stroke:${T.accent};stroke-width:2}.gw-map__pin.is-home circle{fill:${T.ink};stroke:#fff}
    .gw-map__pin text{font:700 10px ${T.sans};fill:${T.ink};text-anchor:middle;paint-order:stroke;stroke:#fff;stroke-width:3.5px;stroke-linejoin:round}
    .gw-map__osm{font:500 6px ${T.sans};fill:${T.muted};text-anchor:end}`;

  // The summary card's image.
  async function renderStory(vm) {
    const k = await canvasKit();
    const { T, x, font, text, fit, clip, rr, L, inner } = k;
    const s = vm.s;
    let y = 90;
    font(`600 96px ${T.display}`);
    const first = `${s.student.first}'s semester,`;
    fit(first, inner, 96, T.display, '600');
    text(first, L, y, T.ink);
    font(`600 96px ${T.display}`);
    text('wrapped.', L, y + 106, T.accent);
    y += 170;

    const gap = 24; const tw = (inner - gap) / 2; const th = 290;
    const tileAt = (tx, ty, kk, v, n) => {
      rr(tx, ty, tw, th, 28, T.tone);
      font(`500 30px ${T.sans}`); text(kk, tx + 36, ty + 62, T.muted);
      fit(v, tw - 72, 120, T.display, '600');
      text(clip(v, tw - 72), tx + 36, ty + 184, T.ink);
      if (n) { fit(n, tw - 72, 28, T.sans, '500'); text(clip(n, tw - 72), tx + 36, ty + th - 38, T.muted); }
    };
    tileAt(L, y, 'In class', num(s.hours.total), `${num(s.hours.eightAMs)} at 8:00 AM`);
    tileAt(L + tw + gap, y, 'Walking distance', `${num(s.marathon.miles, 1)} mi`, routeBuildings(s.marathon));
    tileAt(L, y + th + gap, 'Primary building', s.buildings.top, `${num(s.buildings.topPct)}% of class time`);
    tileAt(L + tw + gap, y + th + gap, 'Chapel credits', cap(s.chapel.missing ? 'UNRANKED' : s.chapel.tier),
      s.chapel.missing ? 'No record' : `${num(s.chapel.attended)} of ${num(s.chapel.required)}`);
    y += th * 2 + gap * 2;

    // Pain index: label left, score and band right, bar under them (as on the card).
    const ph = 200;
    rr(L, y, inner, ph, 28, T.accent);
    font(`500 30px ${T.sans}`); text('Schedule pain index', L + 40, y + 84, T.accentInk);
    // right to left: band, then "/ 100", then the score
    let rx = L + inner - 40;
    font(`500 30px ${T.sans}`); text(s.pain.band, rx, y + 84, T.accentInk, 'right');
    rx -= x.measureText(s.pain.band).width + 32;
    text('/ 100', rx, y + 84, T.accentInk, 'right');
    rx -= x.measureText('/ 100').width + 10;
    font(`600 72px ${T.display}`); text(num(s.pain.score), rx, y + 88, T.accentInk, 'right');
    x.globalAlpha = 0.3; rr(L + 40, y + ph - 64, inner - 80, 14, 7, T.accentInk); x.globalAlpha = 1;
    rr(L + 40, y + ph - 64, Math.max(14, (inner - 80) * (s.pain.score / 100)), 14, 7, T.accentInk);
    y += ph + gap;

    // Rows: most-seen professor (when there is one), then degree progress.
    const rows = [...(s.faculty.top ? [['Most-seen professor', facultyHead(s.faculty).value]] : []), ['Degree progress', `${num(s.build.percentDone)}%`]];
    const rh = 120;
    rr(L, y, inner, rh * rows.length, 28, T.tone);
    rows.forEach(([kk, v], i) => {
      const ry = y + rh * i;
      if (i) { x.globalAlpha = 0.12; x.fillStyle = T.ink; x.fillRect(L + 40, ry, inner - 80, 2); x.globalAlpha = 1; }
      font(`500 30px ${T.sans}`); text(kk, L + 40, ry + 72, T.muted);
      const room = inner - 80 - x.measureText(kk).width - 40;
      font(`600 56px ${T.display}`); fit(v, room, 56, T.display, '600');
      text(clip(v, room), L + inner - 40, ry + 80, T.ink, 'right');
    });
    y += rh * (rows.length - 1);
    return finish(k, y + 120, [`${vm.termTitle} · Generated by aBetterMyGCC · Unofficial`, 'Search “mygcc” on the Chrome Web Store']);
  }

  // ===== 8. the tab: "Wrapped", right after D2L in the top nav ===========================
  function mountTab() {
    const html = document.documentElement;
    const nav = document.getElementById('main-nav');
    let li = document.getElementById(TAB_ID);
    if (!available()) { if (li) li.remove(); if (state) close(); return; }
    if (!html.classList.contains('gccx') || !nav) { if (li && !html.classList.contains('gccx')) li.remove(); return; }
    const d2l = document.getElementById('gccx-d2l-tab');
    if (li && nav.contains(li) && (d2l ? d2l.nextElementSibling === li : true)) return;
    if (!li) {
      li = document.createElement('li');
      li.id = TAB_ID;
      li.className = 'gccx-wrapped-tab';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gccx-wrapped-btn';
      btn.setAttribute('aria-haspopup', 'dialog');
      btn.innerHTML = '<span class="gccx-wrapped-label">Wrapped</span>';
      btn.addEventListener('click', () => open({ opener: btn }));
      li.appendChild(btn);
    }
    if (d2l) d2l.after(li); else nav.appendChild(li);
  }

  function initTab() {
    let pending = false;
    const schedule = () => {
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; try { mountTab(); } catch (e) { /* nav not ready */ } }, 120);
    };
    mountTab();
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  }
  if (document.body) initTab();
  else document.addEventListener('DOMContentLoaded', initTab, { once: true });

  window.GCCXWrapped = { open, close, go: (i) => go(i), record: () => (state && state.record ? JSON.parse(JSON.stringify(state.record)) : null), MOCK_STUDENT, renderStory, drawCard, viewModel, SLIDES, AVAILABILITY };
})();
