// GCC Wrapped: a story-style recap of the term, opened from a "Wrapped" tab after D2L.
//
// Flow: tab click -> "compiling" screen while the data is gathered and the numbers are
// worked out -> seven slides -> a summary card that downloads as a 1080x1920 PNG.
//
// Data comes from the dashboard's cached records (chrome.storage.local `schedule`, `chapel`,
// `standing`); the schedule is fetched from myGCC if it is not cached. Nothing is sent
// anywhere. Swap the source by calling GCCXWrapped.open({ raw }) with the shape described
// at the top of wrapped-stats.js (MOCK_STUDENT below is a full example).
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
    { from: '12-01', until: '01-09' }, // end of the fall term through the start of January
  ];
  const available = () => window.GCCXWrappedStats.isAvailable(AVAILABILITY);

  const TAB_ID = 'gccx-wrapped-tab';
  const SCHEDULE_URL = '/ICS/Academics/Home.jnz?portlet=Student_Schedule';

  // ===== 2. helpers =====================================================================
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const decimals = (n) => (Math.round(n) === n ? 0 : 1);
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const sleep = (ms) => new Promise((r) => setTimeout(r, reduced() ? Math.min(ms, 60) : ms));
  const log = (msg, data) => { try { if (window.GCCX && GCCX.log) GCCX.log('info', 'wrapped', msg, data); } catch (e) { /* logging is optional */ } };
  const cap = (s) => String(s).toLowerCase().replace(/(^|\s|-)([a-z])/g, (m, a, b) => a + b.toUpperCase());

  // A line that slides up out of a mask. `d` is its stagger step.
  const R = (html, d = 0, cls = '') => `<span class="gw-r ${cls}"><span class="gw-r__in" style="--d:${d * 70}ms">${html}</span></span>`;
  const label = (text, d = 0) => `<div class="gw-label">${R(text, d)}</div>`;
  const tile = (name, value, note = '') => `<div class="gw-tile"><span class="gw-tile__k">${name}</span><b class="gw-tile__v${String(value).replace(/<[^>]*>/g, '').length > 8 ? ' gw-tile__v--long' : ''}">${value}</b>${note ? `<span class="gw-tile__n">${note}</span>` : ''}</div>`;
  const tiles = (items, d, cols = 2) => R(`<div class="gw-tiles" style="--cols:${cols}">${items.join('')}</div>`, d, 'gw-r--block');

  // ===== 3. inline SVG art ==============================================================
  const TIERS = ['UNRANKED', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'DIAMOND', 'GRANDMASTER'];
  function emblemSVG(tier) {
    const lvl = Math.max(0, TIERS.indexOf(tier));
    let pips = '';
    for (let i = 0; i < 6; i++) pips += `<circle cx="${50 + i * 20}" cy="182" r="4" class="${i < lvl ? 'gw-em-on' : 'gw-em-off'}"/>`;
    return `<svg class="gw-emblem" viewBox="0 0 200 196" role="img" aria-label="${esc(cap(tier))} rank">
      <path d="M100 14 L166 50 L166 118 L100 158 L34 118 L34 50 Z" class="gw-em-ring"/>
      <path d="M100 34 L148 60 L148 108 L100 138 L52 108 L52 60 Z" class="gw-em-in"/>
      <path d="M100 56 L122 86 L100 116 L78 86 Z" class="gw-em-gem"/>
      ${pips}
    </svg>`;
  }

  function routeSVG(route) {
    const W = 320; const H = 132; const padX = 34; const base = 100;
    const elevs = route.map((r) => r.elev);
    const lo = Math.min(...elevs) - 10; const hi = Math.max(...elevs) + 10;
    const n = route.length;
    const pts = route.map((r, i) => ({
      ...r,
      x: n === 1 ? W / 2 : padX + (i * (W - padX * 2)) / (n - 1),
      y: 34 + (1 - (r.elev - lo) / (hi - lo || 1)) * 46,
    }));
    const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const area = `${line} L${pts[pts.length - 1].x.toFixed(1)} ${base} L${pts[0].x.toFixed(1)} ${base} Z`;
    const nodes = pts.map((p, i) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="6" class="gw-rt-node" style="--d:${300 + i * 200}ms"/>
      <text x="${p.x.toFixed(1)}" y="${(p.y - 13).toFixed(1)}" class="gw-rt-elev">${esc(p.elev)} ft</text>
      <text x="${p.x.toFixed(1)}" y="${base + 22}" class="gw-rt-label">${esc(p.code)}</text>`).join('');
    return `<svg class="gw-route" viewBox="0 0 ${W} ${H}" role="img" aria-label="Route ${esc(route.map((r) => r.code).join(' to '))}">
      <path d="${area}" class="gw-rt-area"/>
      <line x1="8" y1="${base}" x2="${W - 8}" y2="${base}" class="gw-rt-axis"/>
      <path d="${line}" class="gw-rt-path" pathLength="100"/>
      ${nodes}
    </svg>`;
  }

  // ===== 4. slides ======================================================================
  // Each slide: { theme, name, render(vm, i) }. Themes: surface (the portal card), ink and
  // crimson (full-bleed pacing slides), summary. Add, remove or reorder freely.
  // Copy: deadpan registrar. No exclamation marks, no emoji, captions of ten words or fewer.
  const SLIDES = [
    { theme: 'surface', name: 'cover', render: (vm) => `
      <div class="gw-top">
        <div class="gw-title gw-title--cover" role="heading" aria-level="1">${R(`${esc(vm.termTitle)},`, 1)}${R('<em>unofficial transcript.</em>', 2)}</div>
        <p class="gw-sub">${R('Compiled from your myGCC records. Nothing leaves this browser.', 3)}</p>
      </div>
      ${R(`<dl class="gw-rows">
        <div><dt>Student</dt><dd>${esc(vm.s.student.first)}</dd></div>
        <div><dt>Term</dt><dd>${esc(vm.termTitle)}</dd></div>
        <div><dt>Teaching days</dt><dd>${num(vm.s.term.teachingDays)}</dd></div>
        <div><dt>Status</dt><dd>Pending review</dd></div>
      </dl>`, 4, 'gw-r--block')}
      <button class="ux-btn is-primary gw-cta" data-act="next" type="button">Open the record <span aria-hidden="true">→</span></button>` },

    { theme: 'ink', name: 'hours', render: (vm) => {
      const h = vm.s.hours;
      return `
      <div class="gw-top">
        ${label('Recorded hours')}
        <div class="gw-hero">${R(`<span class="gw-count" data-count="${h.total}">${num(h.total)}</span><span class="gw-unit">hrs</span>`, 1)}</div>
        <p class="gw-sub">${R(`Roughly <em>${num(h.straightDays, 1)} uninterrupted days.</em>`, 2)}</p>
      </div>
      ${tiles([
        tile('8:00 AM meetings', num(h.eightAMs)),
        tile('Friday afternoons', num(h.fridayPMs)),
        h.longestDay ? tile('Longest day', `${num(h.longestDay.hours, 1)} hrs`, cap(h.longestDay.weekday)) : tile('Longest day', '—'),
        tile('Weekly load', `${num(h.weekly, 1)} hrs`, `${num(h.meetings)} meetings`),
      ], 3)}` ;
    } },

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
      ${R(`<div class="gw-panel"><div class="gw-bars">${rows}</div><p class="gw-note">Most frequented room: ${esc(b.topRoom)}</p></div>`, 3, 'gw-r--block')}`;
    } },

    { theme: 'surface', name: 'walking', render: (vm) => {
      const m = vm.s.marathon;
      return `
      <div class="gw-top">
        ${label('Walking distance')}
        <div class="gw-hero">${R(`<span class="gw-count" data-count="${m.miles}" data-dec="${decimals(m.miles)}">${num(m.miles, decimals(m.miles))}</span><span class="gw-unit">mi</span>`, 1)}</div>
        <p class="gw-sub">${R(m.comparison ? `Walked between consecutive classes. Equivalent: <em>${esc(m.comparison)}.</em>` : 'No consecutive classes required a walk.', 2)}</p>
      </div>
      ${R(`<div class="gw-panel gw-panel--fig"><div class="gw-panel__head"><span>Walking route, ${esc(cap(m.routeDay || ''))}</span><span>${m.route.map((r) => esc(r.code)).join(' → ')}</span></div>${routeSVG(m.route)}</div>`, 3, 'gw-r--block')}
      ${tiles([tile('Feet', num(m.feet)), tile('Marathons', num(m.marathons, 1)), tile('Peak day', esc(cap(m.routeDay || '—')))], 4, 3)}`;
    } },

    { theme: 'crimson', name: 'chapel', render: (vm) => {
      const c = vm.s.chapel;
      const tier = c.missing ? 'UNRANKED' : c.tier;
      return `
      <div class="gw-top">
        ${label(`Chapel standing · ${esc(vm.termTitle)}`)}
      </div>
      <div class="gw-rank">
        ${R(emblemSVG(tier), 1)}
        <div class="gw-title gw-rank__tier">${R(esc(cap(tier)), 2)}</div>
        ${R(`<span class="gw-chip gw-chip--light"><em>${esc(c.missing ? 'No record on file' : cap(c.archetype))}</em></span>`, 3)}
        <p class="gw-sub gw-rank__line">${R(esc(c.missing ? 'Chapel data was not available to the extension.' : c.line), 4)}</p>
      </div>
      ${tiles([tile('Completed', c.missing ? '—' : `${num(c.attended)} of ${num(c.required)} required`)], 5, 1)}`;
    } },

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
        <div class="gw-panel__head"><span>This term's distribution</span><span>${esc(cap(b.title))}</span></div>
        ${b.mix.length ? `<span class="gw-mix">${segs}</span><div class="gw-keys">${list}</div>` : '<p class="gw-note">No credit-bearing courses on file.</p>'}
      </div>`, 4, 'gw-r--block')}`;
    } },

    { theme: 'ink', name: 'pain', render: (vm) => {
      const p = vm.s.pain;
      const rows = p.parts.map((x, k) => `
        <div class="gw-pp">
          <span class="gw-pp__k">${esc(x.label)}<small>${esc(x.raw)} · ${esc(x.rule)}</small></span>
          <span class="gw-pp__v">${num(x.points)}<small>/${num(x.cap)}</small></span>
          <span class="gw-pp__track"><span class="gw-pp__you" style="--w:${(x.points / x.cap) * 100}%;--d:${400 + k * 90}ms"></span></span>
        </div>`).join('');
      return `
      <div class="gw-top">
        ${label('Schedule pain index')}
        <div class="gw-hero gw-hero--sm">${R(`<span class="gw-count" data-count="${p.score}">${num(p.score)}</span><span class="gw-unit">/100</span>`, 1)}</div>
        <p class="gw-sub">${R(`Classification: <em>${esc(p.band)}.</em> Points per typical week.`, 2)}</p>
      </div>
      ${R(`<div class="gw-panel gw-panel--pp">${rows}</div>`, 3, 'gw-r--block')}`;
    } },

    { theme: 'surface', name: 'compare', render: (vm) => {
      const p = vm.s.pain;
      const rows = p.parts.map((x) => `
        <div class="gw-cmp" data-part="${esc(x.key)}">
          <span class="gw-cmp__k">${esc(x.label)}</span>
          <span class="gw-cmp__you">${num(x.points)}</span>
          <span class="gw-cmp__them">—</span>
        </div>`).join('');
      return `
      <div class="gw-top">
        ${label('Comparison')}
        <div class="gw-title" role="heading" aria-level="2">Your code: <em class="gw-code">${esc(p.code)}</em></div>
        <p class="gw-sub">${R('Six scores, no names. Computed locally. Nothing is uploaded.', 1)}</p>
      </div>
      ${R(`<div class="gw-compare">
        <div class="gw-compare__row"><button class="ux-btn is-small" data-act="copy" type="button">Copy code</button></div>
        <div class="gw-compare__row"><input class="gw-compare__in" placeholder="Paste a classmate's code" autocomplete="off" spellcheck="false" maxlength="16" aria-label="Classmate's compare code"><button class="ux-btn is-small is-primary" data-act="compare" type="button">Compare</button></div>
      </div>`, 2, 'gw-r--block')}
      ${R(`<div class="gw-panel gw-panel--cmp">
        <div class="gw-cmp gw-cmp--head"><span class="gw-cmp__k">Part</span><span class="gw-cmp__you">You</span><span class="gw-cmp__them">Them</span></div>
        ${rows}
        <div class="gw-cmp gw-cmp--total"><span class="gw-cmp__k">Index</span><span class="gw-cmp__you">${num(p.score)}</span><span class="gw-cmp__them">—</span></div>
        <p class="gw-note gw-compare__out" aria-live="polite">No code entered.</p>
      </div>`, 3, 'gw-r--block')}`;
    } },

    { theme: 'summary', name: 'summary', render: (vm) => {
      const s = vm.s;
      return `
      <div class="gw-card" data-export="story">
        <div class="gw-title gw-card__title" role="heading" aria-level="2">${esc(s.student.first)}'s semester, <em>on record.</em></div>
        <div class="gw-tiles" style="--cols:2">
          ${tile('Recorded hours', num(s.hours.total), `${num(s.hours.eightAMs)} at 8:00 AM`)}
          ${tile('Walking distance', `${num(s.marathon.miles, 1)} mi`, esc(s.marathon.route.map((r) => r.code).join(' → ')))}
          ${tile('Primary building', esc(s.buildings.top), `${num(s.buildings.topPct)}% of class time`)}
          ${tile('Chapel standing', esc(cap(s.chapel.missing ? 'UNRANKED' : s.chapel.tier)), s.chapel.missing ? 'No record' : `${num(s.chapel.attended)} of ${num(s.chapel.required)}`)}
        </div>
        <div class="gw-pain">
          <span class="gw-tile__k">Schedule pain index</span>
          <b>${num(s.pain.score)}<small> / 100</small></b>
          <span class="gw-tile__n">${esc(vm.painLine)}</span>
          <span class="gw-pain__bar"><span style="width:${s.pain.score}%"></span></span>
        </div>
        <div class="gw-card__foot"><span>Degree progress</span><b>${num(s.build.percentDone)}%</b></div>
        <p class="gw-card__by">${esc(vm.termTitle)} · Generated by aBetterMyGCC</p>
      </div>
      <div class="gw-actions">
        <button class="ux-btn is-primary" data-act="download" type="button">Download story PNG</button>
        <button class="ux-btn" data-act="replay" type="button">Replay</button>
      </div>`;
    } },
  ];

  function viewModel(raw) {
    const s = window.GCCXWrappedStats.compute(raw);
    const m = /'(\d\d)/.exec(s.term.label);
    const year = m ? `20${m[1]}` : String(new Date().getFullYear());
    const season = (s.term.label.split(/\s+/)[0] || 'TERM').replace(/[^A-Z]/gi, '').toUpperCase();
    return {
      s,
      termTitle: s.term.label.replace(/^(\w)(\w*)/, (x, a, b) => a + b.toLowerCase()), // FALL '26 -> Fall '26
      fileId: `${season}-${year}`.toLowerCase(),
      painLine: `${s.pain.band}. Compare code ${s.pain.code}`,
    };
  }

  // ===== 5. gathering data (the "compiling" screen) ======================================
  const storageGet = (k) => new Promise((r) => {
    try { chrome.storage.local.get(k, (o) => r(o ? o[k] : undefined)); } catch (e) { r(undefined); }
  });
  const hasStorage = () => { try { return !!(window.chrome && chrome.storage && chrome.storage.local); } catch (e) { return false; } };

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
    const X = window.GCCX || {};
    const user = (X.parseUser && X.parseUser(document)) || {};
    const mine = (hit) => (hit && hit.data != null && (!user.name || !hit.user || hit.user === user.name) ? hit.data : null);
    const c = {};

    await step('Requesting schedule', async () => {
      c.schedule = mine(await storageGet('schedule'));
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
    const advance = () => { done++; const p = Math.round((done / total) * 100); bar.style.width = `${p}%`; pct.textContent = `${p}%`; };
    const step = async (label, work) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="gw-log__dot" aria-hidden="true"></span><span class="gw-log__l">${esc(label)}</span><b class="gw-log__v"></b>`;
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
    let vm;
    await step('Counting meetings', async () => { vm = viewModel(input); return num(vm.s.hours.meetings); });
    await step('Locating buildings', async () => vm.s.buildings.list.slice(0, 3).map((b) => b.code).join(', ') || 'none');
    await step('Measuring walks', async () => `${num(vm.s.marathon.miles, 1)} mi`);
    await step('Scoring schedule', async () => `${num(vm.s.pain.score)}/100`);
    await step('Typesetting', async () => 'done');
    await sleep(380);
    return vm;
  }

  // ===== 6. the overlay =================================================================
  let state = null;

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
      <div class="gw-stage" tabindex="-1" data-gccx-state="compiling" data-theme="surface">
        <button class="gw-close" data-act="close" type="button" aria-label="Close">×</button>
        <section class="gw-compile gw-slide gw-slide--surface is-active">
          <div class="gw-top">
            <div class="gw-title" role="heading" aria-level="2">Compiling <em>your record.</em></div>
            <p class="gw-sub">Reading your myGCC data. Nothing leaves this browser.</p>
          </div>
          <ol class="gw-log" aria-live="polite"></ol>
          <div class="gw-compile__meter"><span class="gw-compile__bar"><i></i></span><span class="gw-compile__pct">0%</span></div>
        </section>
      </div>`;
    (opts.mount || document.body).appendChild(root);
    const stage = root.querySelector('.gw-stage');
    state = { root, stage, idx: -1, vm: null, opener: opts.opener || document.activeElement };
    state.onKey = onKey;
    stage.addEventListener('click', onTap);
    root.addEventListener('click', (e) => { if (e.target === root) close(); });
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

  function showStory(vm) {
    const stage = state.stage;
    state.vm = vm;
    const html = `
      <div class="gw-progress" aria-hidden="true">${SLIDES.map(() => '<span><i></i></span>').join('')}</div>
      <div class="gw-slides">
        ${SLIDES.map((sl, i) => `<section class="gw-slide gw-slide--${sl.theme}" data-name="${sl.name}" aria-hidden="true" aria-label="Slide ${i + 1} of ${SLIDES.length}">${sl.render(vm, i)}</section>`).join('')}
      </div>
      <p class="gw-live" aria-live="polite"></p>`;
    const compileEl = stage.querySelector('.gw-compile');
    stage.insertAdjacentHTML('beforeend', html);
    compileEl.classList.add('is-leaving');
    setTimeout(() => compileEl.remove(), 700);
    log('ready', { slides: SLIDES.length });
    go(0);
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

  function go(i) {
    if (!state || !state.vm) return;
    const n = SLIDES.length;
    i = Math.max(0, Math.min(n - 1, i));
    if (i === state.idx) return;
    const slides = state.stage.querySelectorAll('.gw-slides .gw-slide');
    const back = i < state.idx;
    const prev = slides[state.idx];
    slides.forEach((el) => el.classList.remove('is-prev'));
    if (prev) {
      prev.classList.add('is-prev');
      clearTimeout(state.prevTimer);
      state.prevTimer = setTimeout(() => prev.classList.remove('is-prev'), 720);
    }
    slides.forEach((el, k) => {
      el.classList.toggle('is-active', k === i);
      el.classList.toggle('is-back', back && k === i);
      el.setAttribute('aria-hidden', k === i ? 'false' : 'true');
      el.querySelectorAll('button').forEach((b) => { if (k === i) b.removeAttribute('tabindex'); else b.tabIndex = -1; });
    });
    state.stage.querySelectorAll('.gw-progress span').forEach((el, k) => {
      el.classList.toggle('is-done', k < i);
      el.classList.toggle('is-now', k === i);
    });
    state.idx = i;
    state.stage.dataset.gccxState = `slide-${i + 1}`;
    state.stage.dataset.theme = SLIDES[i].theme;
    state.stage.querySelector('.gw-live').textContent = `Slide ${i + 1} of ${n}: ${SLIDES[i].name}`;
    countUp(slides[i]);
  }

  function countUp(slide) {
    slide.querySelectorAll('[data-count]').forEach((el) => {
      const to = Number(el.dataset.count); const d = Number(el.dataset.dec || 0);
      if (reduced() || !Number.isFinite(to)) { el.textContent = num(to, d); return; }
      const t0 = performance.now(); const dur = 1100;
      const tick = (t) => {
        const p = Math.min(1, (t - t0) / dur);
        el.textContent = num(to * (1 - Math.pow(1 - p, 4)), d);
        if (p < 1 && el.isConnected) requestAnimationFrame(tick);
      };
      el.textContent = num(0, d);
      requestAnimationFrame(tick);
    });
  }

  function onTap(e) {
    const btn = e.target.closest('[data-act]');
    if (btn) {
      e.stopPropagation();
      const act = btn.dataset.act;
      if (act === 'next') go(state.idx + 1);
      else if (act === 'close') close();
      else if (act === 'replay') { state.idx = -1; go(0); }
      else if (act === 'download') download(btn);
      else if (act === 'copy') copyCode(btn);
      else if (act === 'compare') compare(btn.closest('.gw-slide'));
      return;
    }
    if (e.target.closest('.gw-compare')) return; // typing a code is not a tap to advance
    if (!state.vm) return; // still compiling
    const r = state.stage.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    go(state.idx + (x < 0.3 ? -1 : 1));
  }

  function onKey(e) {
    if (!state) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.target && e.target.closest && e.target.closest('.gw-overlay input')) {
      if (e.key === 'Enter') { e.preventDefault(); compare(e.target.closest('.gw-slide')); }
      return;
    }
    if (e.target && e.target.closest && e.target.closest('.gw-overlay button') && (e.key === ' ' || e.key === 'Enter')) return;
    if (!state.vm) return;
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(state.idx + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(state.idx - 1); }
  }

  // ===== compare (local only) ==============================================================
  function copyCode(btn) {
    const code = state.vm.s.pain.code;
    const done = (t) => { const was = btn.textContent; btn.textContent = t; setTimeout(() => { if (btn.isConnected) btn.textContent = was; }, 1500); };
    try { navigator.clipboard.writeText(code).then(() => done('Copied'), () => done(code)); } catch (e) { done(code); }
  }

  function compare(slide) {
    const S = window.GCCXWrappedStats;
    const me = state.vm.s.pain;
    const out = slide.querySelector('.gw-compare__out');
    const them = S.decodePain(slide.querySelector('.gw-compare__in').value);
    if (!them) { out.textContent = 'Code not recognized. Check for typos.'; log('compare', { ok: false }); return; }
    them.parts.forEach((x) => {
      const row = slide.querySelector(`.gw-cmp[data-part="${x.key}"]`);
      if (!row) return;
      const mine = me.parts.find((y) => y.key === x.key).points;
      row.querySelector('.gw-cmp__them').textContent = num(x.points);
      row.dataset.lead = mine > x.points ? 'you' : mine < x.points ? 'them' : '';
    });
    const tot = slide.querySelector('.gw-cmp--total');
    tot.querySelector('.gw-cmp__them').textContent = num(them.score);
    const d = me.score - them.score;
    tot.dataset.lead = d > 0 ? 'you' : d < 0 ? 'them' : '';
    const term = them.term !== me.code.slice(0, 3) ? ' Different terms on file.' : '';
    out.textContent = (d > 0 ? `Your schedule exceeds theirs by ${d} points.`
      : d < 0 ? `Their schedule exceeds yours by ${-d} points.`
      : 'Identical difficulty. Statistically improbable.') + term;
    log('compare', { ok: true });
  }

  // ===== 7. PNG export (1080x1920), drawn on a canvas from the live theme tokens ==========
  async function download(btn) {
    const text = btn.textContent;
    btn.disabled = true; btn.textContent = 'Preparing…';
    try {
      const canvas = await renderStory(state.vm);
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `gcc-wrapped-${state.vm.fileId}.png`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      btn.textContent = 'Saved';
    } catch (err) {
      btn.textContent = 'Export failed';
      log('export failed', { message: err && err.message });
    }
    setTimeout(() => { if (btn.isConnected) { btn.disabled = false; btn.textContent = text; } }, 1800);
  }

  function tokens() {
    const cs = getComputedStyle(document.documentElement);
    const v = (name, fallback) => (cs.getPropertyValue(name) || '').trim() || fallback;
    return {
      bg: v('--x-bg', '#f5f5f6'), surface: v('--x-surface', '#ffffff'), ink: v('--x-ink', '#1e1e1e'),
      muted: v('--x-muted', '#504f54'), rule: v('--x-rule', '#e1e1e4'), tone: v('--x-ground-muted', '#efeff1'),
      accent: v('--x-accent', '#a60000'), accentInk: v('--x-accent-ink', '#ffffff'), accentSoft: v('--x-accent-soft', '#f7e8e8'),
      display: v('--x-display', 'Georgia, serif'), sans: v('--x-sans', 'system-ui, sans-serif'),
    };
  }

  async function renderStory(vm) {
    const T = tokens();
    if (document.fonts) {
      await Promise.all([`600 100px ${T.display}`, `italic 600 100px ${T.display}`, `500 40px ${T.sans}`, `600 40px ${T.sans}`]
        .map((f) => document.fonts.load(f).catch(() => null)));
    }
    const W = 1080; const H = 1920; const s = vm.s;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const x = cv.getContext('2d');
    const font = (f) => { x.font = f; };
    const text = (t, px, py, color, align = 'left') => { x.fillStyle = color; x.textAlign = align; x.textBaseline = 'alphabetic'; x.fillText(String(t), px, py); };
    const fit = (t, maxW, size, family, weight) => {
      let px = size; font(`${weight} ${px}px ${family}`);
      while (x.measureText(t).width > maxW && px > 20) { px -= 4; font(`${weight} ${px}px ${family}`); }
      return px;
    };
    const rr = (rx, ry, w, h, r, fill, stroke) => {
      x.beginPath(); x.roundRect(rx, ry, w, h, r);
      if (fill) { x.fillStyle = fill; x.fill(); }
      if (stroke) { x.strokeStyle = stroke; x.lineWidth = 2; x.stroke(); }
    };

    x.fillStyle = T.bg; x.fillRect(0, 0, W, H);
    const M = 72; const cw = W - M * 2;
    rr(M, 120, cw, H - 240, 48, T.surface, T.rule);

    const L = M + 64; const inner = cw - 128;
    let y = 120 + 88;
    // title
    y += 90;
    font(`600 96px ${T.display}`);
    const first = `${s.student.first}'s semester,`;
    fit(first, inner, 96, T.display, '600');
    text(first, L, y, T.ink);
    font(`italic 600 96px ${T.display}`);
    text('on record.', L, y + 106, T.accent);
    y += 170;

    // tiles
    const gap = 24; const tw = (inner - gap) / 2; const th = 290;
    const tileAt = (tx, ty, k, v, n) => {
      rr(tx, ty, tw, th, 28, T.tone);
      font(`500 30px ${T.sans}`); text(k, tx + 36, ty + 62, T.muted);
      fit(v, tw - 72, 120, T.display, '600');
      text(v, tx + 36, ty + 184, T.ink);
      if (n) { fit(n, tw - 72, 28, T.sans, '500'); text(n, tx + 36, ty + th - 38, T.muted); }
    };
    tileAt(L, y, 'Recorded hours', num(s.hours.total), `${num(s.hours.eightAMs)} at 8:00 AM`);
    tileAt(L + tw + gap, y, 'Walking distance', `${num(s.marathon.miles, 1)} mi`, s.marathon.route.map((r) => r.code).join(' → '));
    tileAt(L, y + th + gap, 'Primary building', s.buildings.top, `${num(s.buildings.topPct)}% of class time`);
    tileAt(L + tw + gap, y + th + gap, 'Chapel standing', cap(s.chapel.missing ? 'UNRANKED' : s.chapel.tier),
      s.chapel.missing ? 'No record' : `${num(s.chapel.attended)} of ${num(s.chapel.required)}`);
    y += th * 2 + gap * 2;

    // pain
    const ph = 400;
    rr(L, y, inner, ph, 28, T.accent);
    font(`500 30px ${T.sans}`); text('Schedule pain index', L + 40, y + 64, T.accentInk);
    const big = `${num(s.pain.score)} / 100`;
    const ppx = fit(big, inner - 80, 150, T.display, '600');
    text(big, L + 40, y + 90 + ppx * 0.9, T.accentInk);
    fit(vm.painLine, inner - 80, 30, T.sans, '500'); text(vm.painLine, L + 40, y + ph - 76, T.accentInk);
    x.globalAlpha = 0.3; rr(L + 40, y + ph - 52, inner - 80, 14, 7, T.accentInk); x.globalAlpha = 1;
    rr(L + 40, y + ph - 52, Math.max(14, (inner - 80) * (s.pain.score / 100)), 14, 7, T.accentInk);
    y += ph + gap;

    // degree progress row
    rr(L, y, inner, 120, 28, T.tone);
    font(`500 30px ${T.sans}`); text('Degree progress', L + 40, y + 72, T.muted);
    font(`600 56px ${T.display}`); text(`${num(s.build.percentDone)}%`, L + inner - 40, y + 80, T.ink, 'right');

    // footer
    font(`500 28px ${T.sans}`);
    text(`${vm.termTitle} · Generated by aBetterMyGCC · Unofficial`, W / 2, H - 172, T.muted, 'center');
    return cv;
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

  window.GCCXWrapped = { open, close, go: (i) => go(i), MOCK_STUDENT, renderStory, viewModel, SLIDES };
})();
