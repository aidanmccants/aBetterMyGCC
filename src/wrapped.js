// GCC Wrapped: a story-style recap of the term, opened from a "Wrapped" tab after D2L.
//
// Flow: tab click -> "compiling" screen while the data is gathered and the numbers are
// worked out -> the slides -> a summary card. Every card has a Share menu (copy or download
// a 1080x1920 image). The overlay closes only from its X button or Escape.
//
// Data comes from the dashboard's cached records (chrome.storage.local `schedule`, `chapel`,
// `standing`); missing ones are loaded with content.js's loaders (GCCX.loaders). Swap the source by calling GCCXWrapped.open({ raw }) with
// the shape described at the top of wrapped-stats.js (MOCK_STUDENT below is a full example).
// Everything drawn from data goes through esc() (AGENTS.md "Escape everything rendered").
(function () {
  'use strict';
  if (window.GCCXWrapped) return;

  // ===== 1. sample data: used only where there is no chrome.storage (a plain page) =====
  const MOCK_STUDENT = {
    student: { first: 'Jordan' },
    term: {
      label: "FALL '26", start: '2026-08-26', end: '2026-12-11', asOf: '2026-12-02',
      breaks: [['2026-10-16', '2026-10-19'], ['2026-11-25', '2026-11-29']],
    },
    classes: [
      { code: 'ECON 201 A', title: 'Principles of Macroeconomics', credits: 3, days: 'MWF', start: '08:00', end: '08:50', room: 'HAL 103' },
      { code: 'SPAN 201 B', title: 'Intermediate Spanish I', credits: 3, days: 'MWF', start: '09:00', end: '09:50', room: 'HAL 306' },
      { code: 'COMP 141 A', title: 'Computer Programming I', credits: 3, days: 'MWF', start: '10:00', end: '10:50', room: 'STEM 120' },
      { code: 'HUMA 202 C', title: 'Civilization and the Speculative Mind', credits: 3, days: 'MWF', start: '11:00', end: '11:50', room: 'HOYT 120' },
      { code: 'ECON 302 A', title: 'Intermediate Microeconomics', credits: 3, days: 'TR', start: '09:30', end: '10:45', room: 'HAL 103' },
      { code: 'ECON 290 L', title: 'Econometrics Lab', credits: 0, days: 'F', start: '13:00', end: '15:50', room: 'HAL 214' },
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
  const sleep = (ms) => new Promise((r) => setTimeout(r, reduced() ? Math.min(ms, 60) : ms));
  const log = (msg, data) => { try { if (window.GCCX && GCCX.log) GCCX.log('info', 'wrapped', msg, data); } catch (e) { /* logging is optional */ } };
  // Up to three class buildings from the busiest walking day, no repeats, no home hall.
  const routeBuildings = (m) => [...new Set(m.route.map((r) => r.code).filter((c) => c !== m.home))].slice(0, 3).join(', ');
  const cap = (s) => String(s).toLowerCase().replace(/(^|\s|-)([a-z])/g, (m, a, b) => a + b.toUpperCase());

  // A line that slides up out of a mask. `d` is its stagger step.
  const R = (html, d = 0, cls = '') => `<span class="gw-r ${cls}"><span class="gw-r__in" style="--d:${d * 70}ms">${html}</span></span>`;
  const label = (text, d = 0) => `<div class="gw-label">${R(text, d)}</div>`;
  const tile = (name, value, note = '') => `<div class="gw-tile"><span class="gw-tile__k">${name}</span><b class="gw-tile__v${String(value).replace(/<[^>]*>/g, '').length > 8 ? ' gw-tile__v--long' : ''}">${value}</b>${note ? `<span class="gw-tile__n">${note}</span>` : ''}</div>`;
  const tiles = (items, d, cols = 2) => R(`<div class="gw-tiles" style="--cols:${cols}">${items.join('')}</div>`, d, 'gw-r--block');

  // ===== 3. inline SVG art ==============================================================
  const TIERS = ['UNRANKED', 'BRONZE', 'SILVER', 'GOLD', 'DIAMOND', 'GRANDMASTER'];
  function emblemSVG(tier) {
    const lvl = Math.max(0, TIERS.indexOf(tier));
    let pips = '';
    for (let i = 0; i < 5; i++) pips += `<circle cx="${60 + i * 20}" cy="182" r="4" class="${i < lvl ? 'gw-em-on' : 'gw-em-off'}"/>`;
    return `<svg class="gw-emblem" viewBox="0 0 200 196" role="img" aria-label="${esc(cap(tier))} rank">
      <path d="M100 14 L166 50 L166 118 L100 158 L34 118 L34 50 Z" class="gw-em-ring"/>
      <path d="M100 34 L148 60 L148 108 L100 138 L52 108 L52 60 Z" class="gw-em-in"/>
      <path d="M100 56 L122 86 L100 116 L78 86 Z" class="gw-em-gem"/>
      ${pips}
    </svg>`;
  }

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

  // ===== 4. slides ======================================================================
  // Each slide: { theme, name, when?(vm), render(vm), share(vm) }. Themes: surface (the
  // portal card), ink and crimson (full-bleed pacing slides), summary. share() describes the
  // card's image for the Share menu (see drawCard); the summary draws its own.
  // Copy: deadpan registrar. No exclamation marks, no emoji, captions of ten words or fewer.
  const SLIDES = [
    { theme: 'surface', name: 'cover', render: (vm) => `
      <div class="gw-top">
        <div class="gw-title gw-title--cover" role="heading" aria-level="1">${R(`${esc(vm.termTitle)},`, 1)}${R('<em>unofficial transcript.</em>', 2)}</div>
        <p class="gw-sub">${R('Compiled from your myGCC records.', 3)}</p>
      </div>
      ${R(`<dl class="gw-rows">
        <div><dt>Student</dt><dd>${esc(vm.s.student.first)}</dd></div>
        <div><dt>Term</dt><dd>${esc(vm.termTitle)}</dd></div>
        <div><dt>Teaching days</dt><dd>${num(vm.s.term.teachingDays)}</dd></div>
      </dl>`, 4, 'gw-r--block')}
      <button class="ux-btn is-primary gw-cta" data-act="next" type="button">Open the record <span aria-hidden="true">→</span></button>`,
      share: (vm) => ({ title: [`${vm.termTitle},`, 'unofficial transcript.'], rows: [['Student', vm.s.student.first], ['Term', vm.termTitle], ['Teaching days', num(vm.s.term.teachingDays)]] }) },

    { theme: 'ink', name: 'hours', render: (vm) => {
      const h = vm.s.hours;
      return `
      <div class="gw-top">
        ${label('In class')}
        <div class="gw-hero">${R(`<span class="gw-count" data-count="${h.total}">${num(h.total)}</span><span class="gw-unit">hrs</span>`, 1)}</div>
        <p class="gw-sub">${R(`Roughly <em>${num(h.straightDays, 1)} uninterrupted days.</em>`, 2)}</p>
      </div>
      ${tiles([
        tile('8:00 AM meetings', num(h.eightAMs)),
        tile('Friday afternoons', num(h.fridayPMs)),
        h.busiestDay ? tile('Busiest day', `${num(h.busiestDay.classes)} classes`, `${cap(h.busiestDay.weekday)} · ${num(h.busiestDay.hours, 1)} hrs`) : tile('Busiest day', '—'),
        tile('Weekly load', `${num(h.weekly, 1)} hrs`, `${num(h.meetings)} meetings`),
      ], 3)}`;
    },
    share: (vm) => { const h = vm.s.hours; return { label: 'In class', value: num(h.total), unit: 'hrs', sub: `Roughly ${num(h.straightDays, 1)} uninterrupted days.`,
      rows: [['8:00 AM meetings', num(h.eightAMs)], ['Friday afternoons', num(h.fridayPMs)], ['Busiest day', h.busiestDay ? `${num(h.busiestDay.classes)} classes, ${cap(h.busiestDay.weekday)}` : '—'], ['Weekly load', `${num(h.weekly, 1)} hrs`]] }; } },

    { theme: 'surface', name: 'building', render: (vm) => {
      const b = vm.s.buildings;
      const rows = b.list.slice(0, 4).map((x, k) => `
        <div class="gw-bar">
          <span class="gw-bar__code">${esc(x.code)}</span>
          <span class="gw-bar__track"><span class="gw-bar__fill" style="--w:${x.pct}%;--d:${450 + k * 120}ms"></span></span>
          <span class="gw-bar__pct">${num(x.pct)}%</span>
        </div>`).join('');
      return `
      <div class="gw-top">
        ${label('Primary building')}
        <div class="gw-hero gw-hero--word" style="--fs:${Math.min(30, 96 / Math.max(3, b.top.length)).toFixed(1)}cqw">${R(esc(b.top), 1)}</div>
        <p class="gw-sub">${R(`<span class="gw-count" data-count="${b.topPct}">${num(b.topPct)}</span>% of your semester occurred inside <em>${esc(b.topName)}.</em>`, 2)}</p>
      </div>
      ${R(`<div class="gw-panel"><div class="gw-bars">${rows}</div><p class="gw-note">${b.tie ? `Most frequented rooms (tie, ${num(b.topRoomVisits)} visits per week):` : `Most frequented room (${num(b.topRoomVisits)} visits per week):`} ${b.topRooms.map((r) => `<b>${esc(r.room)}</b>${r.classes.length ? ` · ${r.classes.map(esc).join(', ')}` : ''}`).join('; ')}</p></div>`, 3, 'gw-r--block')}`;
    },
    share: (vm) => { const b = vm.s.buildings; return { label: 'Primary building', value: b.top, sub: `${num(b.topPct)}% of your semester occurred inside ${b.topName}.`,
      rows: [...b.list.slice(0, 3).map((x) => [x.name, `${num(x.pct)}%`]), ...(b.topRooms.length ? [[b.tie ? 'Top rooms (tie)' : 'Top room', b.topRooms.slice(0, 3).map((r) => r.room).join(', ')]] : [])] }; } },

    { theme: 'surface', name: 'walking', render: (vm) => {
      const m = vm.s.marathon;
      const halls = window.GCCXWrappedStats.homes();
      const picker = halls.length ? `
        <label class="gw-pick gw-home"><span>Where you live</span>
          <select class="gw-pick__select gw-home__select" data-pick="home" aria-label="Where you live">
            <option value=""${m.home ? '' : ' selected'}>Not counted</option>
            ${halls.map((h) => `<option value="${esc(h.code)}"${h.code === m.home ? ' selected' : ''}>${esc(h.name)}</option>`).join('')}
          </select></label>` : '';
      return `
      <div class="gw-top">
        ${label('Walking distance this semester')}
        <div class="gw-hero gw-hero--sm">${R(`<span class="gw-count" data-count="${m.miles}" data-dec="${decimals(m.miles)}">${num(m.miles, decimals(m.miles))}</span><span class="gw-unit">mi</span>`, 1)}</div>
        <p class="gw-sub">${R(esc(vm.walkLine), 2)}</p>
      </div>
      ${R(`<div class="gw-panel gw-panel--map"><div class="gw-panel__head"><span>Busiest walking day, ${esc(cap(m.routeDay || ''))}</span><span>${num(Math.max(0, m.route.length - 1))} legs</span></div>${mapSVG(m.route.map((r) => r.code), 320, 176)}${picker}</div>`, 3, 'gw-r--block')}
      ${tiles([tile('Feet', num(m.feet)), tile('Per week', `${num(m.weekMiles, 1)} mi`), tile('Equivalent', m.equiv ? num(m.equiv.n, decimals(m.equiv.n)) : '—', m.equiv ? esc(m.equiv.what) : '')], 4, 3)}`;
    },
    share: (vm) => { const m = vm.s.marathon; return { label: 'Walking distance this semester', value: num(m.miles, decimals(m.miles)), unit: 'mi',
      sub: vm.walkLine, map: m.route.map((r) => r.code),
      rows: [['Feet', num(m.feet)], ['Per week', `${num(m.weekMiles, 1)} mi`], ['Equivalent', m.comparison || '—']] }; } },

    { theme: 'crimson', name: 'chapel', render: (vm) => {
      const c = vm.s.chapel;
      const tier = c.missing ? 'UNRANKED' : c.tier;
      const ladder = window.GCCXWrappedStats.CHAPEL_TIERS.map((t) => `
        <div class="gw-ladder__row${t.tier === tier ? ' is-you' : ''}"><b>${esc(cap(t.tier))}</b><span>${esc(t.rule)}</span></div>`).join('');
      return `
      <div class="gw-top">
        ${label(`Chapel standing · ${c.missing ? 'no record' : `${num(c.attended)} of ${num(c.required)}`}`)}
      </div>
      <div class="gw-rank">
        ${R(emblemSVG(tier), 1)}
        <div class="gw-title gw-rank__tier">${R(esc(cap(tier)), 2)}</div>
        ${R(`<span class="gw-chip gw-chip--light">${esc(c.missing ? 'No record on file' : cap(c.archetype))}</span>`, 3)}
        <p class="gw-sub gw-rank__line">${R(esc(c.missing ? 'Chapel data was not available to the extension.' : c.line), 4)}</p>
      </div>
      ${R(`<div class="gw-ladder" aria-label="All chapel ranks">${ladder}</div>`, 5, 'gw-r--block')}`;
    },
    share: (vm) => { const c = vm.s.chapel; return { label: 'Chapel standing', value: c.missing ? 'Unranked' : cap(c.tier), small: true,
      sub: c.missing ? 'No record on file.' : `${cap(c.archetype)}. ${c.line} ${num(c.attended)} of ${num(c.required)}.`,
      rows: window.GCCXWrappedStats.CHAPEL_TIERS.map((t) => [cap(t.tier), t.rule, !c.missing && t.tier === c.tier]) }; } },

    { theme: 'surface', name: 'progress', render: (vm) => {
      const b = vm.s.build;
      const earnedW = Math.min(100, (b.earned / b.required) * 100);
      const termW = Math.min(100 - earnedW, (b.inProgress / b.required) * 100);
      const segs = b.mix.map((x, k) => `<span class="gw-mix__seg gw-mix__seg--${k % 4}" style="flex:${x.pct}" title="${esc(x.label)} ${num(x.pct)}%"></span>`).join('');
      const list = b.mix.map((x, k) => `<span class="gw-key"><i class="gw-mix__seg--${k % 4}"></i>${esc(x.label)} <b>${num(x.pct)}%</b></span>`).join('');
      return `
      <div class="gw-top">
        ${label('Degree progress')}
        <div class="gw-hero">${R(`<span class="gw-count" data-count="${b.percentDone}">${num(b.percentDone)}</span><span class="gw-unit">%</span>`, 1)}</div>
        <p class="gw-sub">${R(`Complete. <em>${num(b.creditsLeft)} credits outstanding.</em>`, 2)}</p>
      </div>
      ${R(`<div class="gw-panel">
        <div class="gw-panel__head"><span>Credits</span><span>${num(b.earned + b.inProgress)} of ${num(b.required)}</span></div>
        <span class="gw-meter" role="img" aria-label="${num(b.percentDone)} percent of credits"><span class="gw-meter__a" style="width:${earnedW}%"></span><span class="gw-meter__b" style="width:${termW}%"></span></span>
        <div class="gw-keys"><span class="gw-key"><i class="gw-k-a"></i>Earned <b>${num(b.earned)}</b></span><span class="gw-key"><i class="gw-k-b"></i>This term <b>${num(b.inProgress)}</b></span><span class="gw-key"><i class="gw-k-c"></i>Remaining <b>${num(b.creditsLeft)}</b></span></div>
      </div>`, 3, 'gw-r--block')}
      ${R(`<div class="gw-panel">
        <div class="gw-panel__head"><span>Credits by department, this term</span><span>${num(b.mix.length)} ${b.mix.length === 1 ? 'department' : 'departments'}</span></div>
        ${b.mix.length ? `<span class="gw-mix">${segs}</span><div class="gw-keys">${list}</div>` : '<p class="gw-note">No credit-bearing courses on file.</p>'}
      </div>`, 4, 'gw-r--block')}`;
    },
    share: (vm) => { const b = vm.s.build; return { label: 'Degree progress', value: num(b.percentDone), unit: '%', sub: `Complete. ${num(b.creditsLeft)} credits outstanding.`,
      rows: [['Earned', num(b.earned)], ['This term', num(b.inProgress)], ['Remaining', num(b.creditsLeft)], ...b.mix.slice(0, 3).map((x) => [x.label, `${num(x.pct)}%`])] }; } },

    { theme: 'surface', name: 'time', render: (vm) => {
      const t = vm.s.build.time;
      const opts = t.options.map((n) => `<option value="${n}"${n === t.semester ? ' selected' : ''}>${esc(['Freshman', 'Sophomore', 'Junior', 'Senior'][Math.ceil(n / 2) - 1])}</option>`).join('');
      return `
      <div class="gw-top">
        ${label('Time at Grove City')}
        <div class="gw-hero">${R(`<span class="gw-count" data-count="${t.percent}" data-dec="${decimals(t.percent)}">${num(t.percent, decimals(t.percent))}</span><span class="gw-unit">%</span>`, 1)}</div>
        <p class="gw-sub">${R('Of school complete after this term.', 2)}${R(`<em>${num(t.left)} ${t.left === 1 ? 'semester' : 'semesters'} left.</em>`, 3)}</p>
      </div>
      ${R(`<div class="gw-panel">
        <div class="gw-panel__head"><span>Four-year plan</span><span>Semester ${num(t.semester)} of 8</span></div>
        <span class="gw-sems" role="img" aria-label="${num(t.semester)} of 8 semesters">${Array.from({ length: 8 }, (_, k) => `<i class="${k < t.semester - 1 ? 'is-done' : k === t.semester - 1 ? 'is-now' : ''}"></i>`).join('')}</span>
        <label class="gw-pick"><span>Your year</span><select class="gw-pick__select" data-pick="semester" aria-label="Your year">${opts}</select></label>
        <p class="gw-note">${t.source === 'myGCC' ? 'Year from your myGCC record.' : t.source === 'picked' ? 'Year set by you.' : 'Estimated from credits. Change your year if it is off.'}</p>
      </div>`, 3, 'gw-r--block')}
      ${tiles([tile('Semesters left', num(t.left)), tile('Final term', t.finalTerm ? esc(t.finalTerm) : '—', t.left ? 'Expected' : 'This one')], 4, 2)}`;
    },
    share: (vm) => { const t = vm.s.build.time; return { label: 'Time at Grove City', value: num(t.percent, decimals(t.percent)), unit: '%',
      sub: `Of school complete after this term. ${num(t.left)} ${t.left === 1 ? 'semester' : 'semesters'} left.`,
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
      return `
      <div class="gw-top">
        ${label('Schedule pain index')}
        <div class="gw-hero gw-hero--sm">${R(`<span class="gw-count" data-count="${p.score}">${num(p.score)}</span><span class="gw-unit">/100</span>`, 1)}</div>
        <p class="gw-sub">${R(`<em>${esc(p.band)}.</em>`, 2)}</p>
      </div>
      ${R(`<div class="gw-panel gw-panel--pp">${rows}</div>`, 3, 'gw-r--block')}`;
    },
    share: (vm) => { const p = vm.s.pain; return { label: 'Schedule pain index', value: num(p.score), unit: '/100', sub: `${p.band}.`,
      rows: [...p.parts].sort((a, b) => b.points / b.cap - a.points / a.cap).map((x) => [x.label, `${num(x.points)} / ${num(x.cap)}`]) }; } },

    { theme: 'summary', name: 'summary', render: (vm) => {
      const s = vm.s;
      return `
      <div class="gw-card">
        <div class="gw-title gw-card__title" role="heading" aria-level="2">${esc(s.student.first)}'s semester, <em>on record.</em></div>
        <div class="gw-tiles" style="--cols:2">
          ${tile('In class', num(s.hours.total), `${num(s.hours.eightAMs)} at 8:00 AM`)}
          ${tile('Walking distance', `${num(s.marathon.miles, 1)} mi`, esc(routeBuildings(s.marathon)))}
          ${tile('Primary building', esc(s.buildings.top), `${num(s.buildings.topPct)}% of class time`)}
          ${tile('Chapel standing', esc(cap(s.chapel.missing ? 'UNRANKED' : s.chapel.tier)), s.chapel.missing ? 'No record' : `${num(s.chapel.attended)} of ${num(s.chapel.required)}`)}
        </div>
        <div class="gw-pain">
          <span class="gw-tile__k">Schedule pain index</span>
          <b>${num(s.pain.score)}<small> / 100</small></b>
          <span class="gw-tile__n">${esc(s.pain.band)}</span>
          <span class="gw-pain__bar"><span style="width:${s.pain.score}%"></span></span>
        </div>
        <div class="gw-card__foot"><span>Degree progress</span><b>${num(s.build.percentDone)}%</b></div>
        <p class="gw-card__by">${esc(vm.termTitle)} · Generated by aBetterMyGCC<br><span>Search “mygcc” on the Chrome Web Store</span></p>
      </div>
      <div class="gw-actions">
        <button class="ux-btn" data-act="replay" type="button">Replay</button>
      </div>`;
    } },
  ];

  function viewModel(raw, opts = {}) {
    const s = window.GCCXWrappedStats.compute(raw);
    const m = /'(\d\d)/.exec(s.term.label);
    const year = m ? `20${m[1]}` : String(new Date().getFullYear());
    const season = (s.term.label.split(/\s+/)[0] || 'TERM').replace(/[^A-Z]/gi, '').toUpperCase();
    return {
      s,
      termTitle: s.term.label.replace(/^(\w)(\w*)/, (x, a, b) => a + b.toLowerCase()), // FALL '26 -> Fall '26
      fileId: `${season}-${year}`.toLowerCase(),
      walkLine: s.marathon.home ? `Includes walks to and from ${s.marathon.homeName}.`
        : s.marathon.feet ? 'Back-to-back classes only. Dorm walks not counted.' : 'No back-to-back classes required a walk.',

    };
  }

  // ===== 5. gathering data (the "compiling" screen) ======================================
  const storageGet = (k) => new Promise((r) => {
    try { chrome.storage.local.get(k, (o) => r(o ? o[k] : undefined)); } catch (e) { r(undefined); }
  });
  const storageSet = (k, v) => new Promise((r) => { try { chrome.storage.local.set({ [k]: v }, () => r()); } catch (e) { r(); } });
  const hasStorage = () => { try { return !!(window.chrome && chrome.storage && chrome.storage.local); } catch (e) { return false; } };
  const currentUser = () => { const X = window.GCCX || {}; return (X.parseUser && X.parseUser(document)) || {}; };

  async function fetchSchedule() {
    const X = window.GCCX;
    const url = X && X.safeUrl ? X.safeUrl(SCHEDULE_URL, 'fetch') : null;
    if (!url || !X.parseSchedule) return null;
    const res = await fetch(url, { credentials: 'include' });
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
    if (!raw.classes.length) throw new Error('No scheduled class meetings on file.');
    return raw;
  }

  async function compile(stage, raw) {
    const list = stage.querySelector('.gw-log');
    const bar = stage.querySelector('.gw-compile__bar i');
    const pct = stage.querySelector('.gw-compile__pct');
    let done = 0; const total = 8;
    const advance = () => { done++; const p = Math.round((done / total) * 100); bar.style.setProperty('--p', String(p / 100)); pct.textContent = `${p}%`; };
    const step = async (text, work) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="gw-log__dot" aria-hidden="true"></span><span class="gw-log__l">${esc(text)}</span><b class="gw-log__v"></b>`;
      list.appendChild(li);
      const t0 = performance.now();
      let value;
      try { value = await work(); } catch (e) { li.classList.add('is-fail'); li.querySelector('b').textContent = 'Failed'; throw e; }
      await sleep(Math.max(0, 420 - (performance.now() - t0)));
      li.querySelector('b').textContent = String(value).replace(/^\w/, (ch) => ch.toUpperCase());
      li.classList.add('is-ok');
      advance();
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
    // Choices made last time on the cards (wrappedHome, wrappedSemester), unless the caller set them.
    const kept = async (k) => (hasStorage() ? (await storageGet(k)) || null : null);
    input = { ...input,
      home: input.home !== undefined ? input.home : await kept('wrappedHome'),
      semester: input.semester !== undefined ? input.semester : await kept('wrappedSemester') };
    if (state) state.raw = input;
    let vm;
    await step('Counting meetings', async () => { vm = viewModel(input); return num(vm.s.hours.meetings); });
    await step('Locating buildings', async () => vm.s.buildings.list.slice(0, 3).map((b) => b.code).join(', ') || 'none');
    await step('Measuring walks', async () => `${num(vm.s.marathon.miles, 1)} mi`);
    await step('Scoring schedule', async () => `${num(vm.s.pain.score)}/100`);
    await step('Typesetting', async () => 'done');
    const S = vm.s;
    log('compiled', {
      input: { term: input.term, classes: (input.classes || []).length, courses: input.courses, chapel: input.chapel, credits: input.credits,
        classLevel: input.classLevel || null, home: input.home || null, semesterPicked: input.semester || null },
      inClass: S.hours, buildings: S.buildings, walking: { ...S.marathon, route: S.marathon.route.map((r) => r.code) },
      chapel: S.chapel, degree: S.build, painIndex: S.pain, trace: S.trace,
    });
    await sleep(380);
    return vm;
  }

  // ===== 6. the overlay =================================================================
  let state = null;
  const ICON_SHARE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5v10M6 6.5l4-4 4 4M4 11v5.5h12V11" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_PREV = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const ICON_NEXT = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5 13 10l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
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
          <section class="gw-compile gw-slide gw-slide--surface is-active">
            <div class="gw-top">
              <div class="gw-title" role="heading" aria-level="2">Compiling <em>your record.</em></div>
              <p class="gw-sub">Reading your myGCC data.</p>
            </div>
            <ol class="gw-log" aria-live="polite"></ol>
            <div class="gw-compile__meter"><span class="gw-compile__bar"><i></i></span><span class="gw-compile__pct">0%</span></div>
          </section>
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
      if (e.target.matches('[data-pick="home"]')) setPick('home', e.target.value || null);
      else if (e.target.matches('[data-pick="semester"]')) setPick('semester', Number(e.target.value) || null);
    });
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('gw-lock');
    stage.focus({ preventScroll: true });
    log('compiling');

    const mine = state;
    compile(stage, opts.raw).then((vm) => {
      if (state !== mine) return;
      showStory(vm);
    }).catch((err) => {
      if (state !== mine) return;
      stage.dataset.gccxState = 'error';
      log('failed', { message: err && err.message });
      const c = stage.querySelector('.gw-compile');
      const note = document.createElement('p');
      note.className = 'gw-sub gw-error';
      note.innerHTML = `<b>Record incomplete.</b> ${esc((err && err.message) || 'Data unavailable.')} Open My Info once, then try again.`;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'ux-btn'; btn.dataset.act = 'close'; btn.textContent = 'Close';
      c.querySelector('.gw-compile__meter').replaceWith(note);
      note.after(btn);
      btn.focus();
    });
    return { close };
  }

  // Draws every card and progress segment once. A card whose when() says no stays in the
  // page, skipped, so a card can be turned on or off without redrawing the others.
  function renderSlides() {
    const { stage, vm } = state;
    stage.insertAdjacentHTML('beforeend', `
      <div class="gw-progress" aria-hidden="true">${SLIDES.map((sl) => `<span data-name="${sl.name}"><i></i></span>`).join('')}</div>
      <div class="gw-slides">
        ${SLIDES.map((sl) => `<section class="gw-slide gw-slide--${sl.theme}" data-name="${sl.name}" aria-hidden="true">${sl.render(vm)}</section>`).join('')}
      </div>`);
    applyVisibility();
    state.idx = -1;
    go(0);
  }
  function applyVisibility() {
    const { stage, vm } = state;
    state.slides = SLIDES.filter((sl) => !sl.when || sl.when(vm));
    const on = new Set(state.slides.map((sl) => sl.name));
    stage.querySelectorAll('.gw-progress span, .gw-slides .gw-slide').forEach((el) => el.classList.toggle('is-skip', !on.has(el.dataset.name)));
    state.slides.forEach((sl, i) => stage.querySelector(`.gw-slides .gw-slide[data-name="${sl.name}"]`).setAttribute('aria-label', `Card ${i + 1} of ${state.slides.length}`));
  }

  function showStory(vm) {
    const stage = state.stage;
    state.vm = vm;
    if (!stage.querySelector('.gw-live')) stage.insertAdjacentHTML('beforeend', '<p class="gw-live" aria-live="polite"></p>');
    const compileEl = stage.querySelector('.gw-compile');
    renderSlides();
    state.root.querySelector('.gw-share').hidden = false;
    if (compileEl) { compileEl.classList.add('is-leaving'); setTimeout(() => compileEl.remove(), 700); }
    log('ready', { slides: state.slides.length });
  }

  // A picker changed ("Where you live" or "Your semester"): work the numbers out again and
  // redraw only the cards that use it, in place, so nothing jumps. The choice is kept.
  const PICKS = {
    home: { key: 'wrappedHome', cards: ['walking', 'pain', 'summary'] },
    semester: { key: 'wrappedSemester', cards: ['time'] },
  };
  function setPick(which, value) {
    if (!state || !state.raw) return;
    const pick = PICKS[which];
    state.raw = { ...state.raw, [which]: value };
    if (hasStorage()) storageSet(pick.key, value);
    const vm = viewModel(state.raw);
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
    const sl = state.slides[i];
    const all = [...state.stage.querySelectorAll('.gw-slides .gw-slide')];
    const target = all.find((el) => el.dataset.name === sl.name);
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
    state.idx = i;
    state.stage.dataset.gccxState = `slide-${i + 1}`;
    state.stage.dataset.theme = sl.theme;
    state.root.querySelector('.gw-nav--prev').disabled = i === 0;
    state.root.querySelector('.gw-nav--next').disabled = i === n - 1;
    state.stage.querySelector('.gw-live').textContent = `Card ${i + 1} of ${n}: ${sl.name}`;
    if (!still) countUp(target);
  }
  function updateProgress(i) {
    const names = state.slides.map((sl) => sl.name);
    state.stage.querySelectorAll('.gw-progress span').forEach((el) => {
      const k = names.indexOf(el.dataset.name);
      el.classList.toggle('is-done', k >= 0 && k < i);
      el.classList.toggle('is-now', k === i);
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
      else if (act === 'share') toggleMenu();
      else if (act === 'copy-image') shareImage('copy', btn);
      else if (act === 'download-image') shareImage('download', btn);
      return;
    }
    if (!e.target.closest('.gw-menu, .gw-share')) closeMenu();
    // Taps on the card itself: left 30% back, the rest forward. The backdrop does nothing.
    if (!state.vm || !e.target.closest('.gw-stage') || e.target.closest('.gw-rows, .gw-pick')) return;
    const r = state.stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    go(state.idx + (x < 0.3 ? -1 : 1));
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
    if (!menu.hidden) menu.querySelector('button').focus();
  }
  function closeMenu() {
    if (!state) return;
    const menu = state.root.querySelector('.gw-menu');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    state.root.querySelector('[data-act="share"]').setAttribute('aria-expanded', 'false');
  }

  async function shareImage(how, btn) {
    const text = btn.textContent;
    const sl = state.slides[state.idx];
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      // The card exactly as it is on screen; the hand-drawn layout only if that fails.
      let canvas;
      try { canvas = await snapshotCard(sl); } catch (err) {
        log('snapshot failed, using the drawn layout', { message: err && err.message });
        canvas = sl.name === 'summary' ? await renderStory(state.vm) : await drawCard(state.vm, sl.share(state.vm));
      }
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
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
    const rules = [];
    for (const sheet of document.styleSheets) {
      let list; try { list = sheet.cssRules; } catch (e) { continue; }
      for (const r of list) if (r.type === CSSRule.FONT_FACE_RULE) rules.push(r);
    }
    const out = [];
    for (const r of rules) {
      const fam = (r.style.getPropertyValue('font-family') || '').replace(/["']/g, '').trim().toLowerCase();
      if (!want.has(fam)) continue;
      const m = /url\(["']?([^"')]+)["']?\)/.exec(r.style.getPropertyValue('src') || '');
      const url = m && window.GCCX && GCCX.safeUrl ? GCCX.safeUrl(m[1], 'font') : null;
      if (!url) continue;
      if (!fontCache.has(url)) {
        const res = await fetch(url, { credentials: 'omit' });
        if (!res.ok) continue;
        fontCache.set(url, toDataUrl(await res.arrayBuffer(), 'font/woff2'));
      }
      out.push(r.cssText.replace(m[0], `url("${fontCache.get(url)}")`));
    }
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
    copy.querySelectorAll('.gw-actions').forEach((n) => n.remove()); // Replay is not part of the card
    return copy;
  }
  async function snapshotCard(sl) {
    const stage = state.stage;
    const slide = stage.querySelector(`.gw-slides .gw-slide[data-name="${sl.name}"]`);
    const r = stage.getBoundingClientRect();
    const w = Math.round(r.width); const h = Math.round(r.height);
    const families = new Set();
    const card = frozenCopy(slide, families);
    const stageCs = getComputedStyle(stage);
    const frame = document.createElement('div');
    frame.setAttribute('style', `position:relative;width:${w}px;height:${h}px;overflow:hidden;border-radius:${stageCs.borderRadius};background:${getComputedStyle(slide).backgroundColor};`);
    card.style.position = 'absolute'; card.style.inset = '0'; card.style.visibility = 'visible'; card.style.clipPath = 'none'; card.style.opacity = '1'; card.style.transform = 'none';
    frame.appendChild(card);
    const fonts = await embeddedFonts(families);
    const xhtml = new XMLSerializer().serializeToString(frame);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml"><style>${fonts}</style>${xhtml.replace(/^<div /, '<div ')}</div></foreignObject></svg>`;
    const img = new Image();
    img.decoding = 'sync';
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('card image did not load')); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`; });
    // Story: the card scaled to 936 px wide on the page ground, byline and store line below.
    const T = tokens();
    const W = 1080; const H = 1920; const cw = 936; const ch = Math.round(cw * (h / w));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    x.fillStyle = T.bg; x.fillRect(0, 0, W, H);
    const top = Math.max(60, Math.round((H - ch - 200) / 2));
    x.save(); x.shadowColor = 'rgba(0,0,0,0.18)'; x.shadowBlur = 40; x.shadowOffsetY = 16;
    x.drawImage(img, (W - cw) / 2, top, cw, ch); x.restore();
    x.drawImage(img, (W - cw) / 2, top, cw, ch);
    if (document.fonts) await document.fonts.load(`500 30px ${T.sans}`).catch(() => null);
    x.textAlign = 'center'; x.fillStyle = T.muted; x.textBaseline = 'alphabetic';
    if (sl.name !== 'summary') { // the summary card carries its own byline
      x.font = `600 30px ${T.sans}`; x.fillText(`${state.vm.termTitle} · Generated by aBetterMyGCC`, W / 2, top + ch + 84);
      x.font = `500 26px ${T.sans}`; x.fillText('Search “mygcc” on the Chrome Web Store', W / 2, top + ch + 128);
    }
    if (sl.name === 'walking') { x.font = `500 20px ${T.sans}`; x.fillText('Map data © OpenStreetMap contributors', W / 2, top + ch + 164); }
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
    text('on record.', L, y + 106, T.accent);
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
    tileAt(L + tw + gap, y + th + gap, 'Chapel standing', cap(s.chapel.missing ? 'UNRANKED' : s.chapel.tier),
      s.chapel.missing ? 'No record' : `${num(s.chapel.attended)} of ${num(s.chapel.required)}`);
    y += th * 2 + gap * 2;

    const ph = 400;
    rr(L, y, inner, ph, 28, T.accent);
    font(`500 30px ${T.sans}`); text('Schedule pain index', L + 40, y + 64, T.accentInk);
    const big = `${num(s.pain.score)} / 100`;
    const ppx = fit(big, inner - 80, 150, T.display, '600');
    text(big, L + 40, y + 90 + ppx * 0.9, T.accentInk);
    const line = s.pain.band;
    fit(line, inner - 80, 30, T.sans, '500'); text(line, L + 40, y + ph - 76, T.accentInk);
    x.globalAlpha = 0.3; rr(L + 40, y + ph - 52, inner - 80, 14, 7, T.accentInk); x.globalAlpha = 1;
    rr(L + 40, y + ph - 52, Math.max(14, (inner - 80) * (s.pain.score / 100)), 14, 7, T.accentInk);
    y += ph + gap;

    rr(L, y, inner, 120, 28, T.tone);
    font(`500 30px ${T.sans}`); text('Degree progress', L + 40, y + 72, T.muted);
    font(`600 56px ${T.display}`); text(`${num(s.build.percentDone)}%`, L + inner - 40, y + 80, T.ink, 'right');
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

  window.GCCXWrapped = { open, close, go: (i) => go(i), MOCK_STUDENT, renderStory, drawCard, viewModel, SLIDES, AVAILABILITY };
})();
