// aBetterMyGCC content script. Runs on every my.gcc.edu/ICS page for whoever is
// signed in. All data is read from the user's own myGCC pages and kept in
// chrome.storage.local on this computer.
(function () {
  'use strict';
  const X = window.GCCX;
  const root = document.documentElement;

  const DEFAULTS = { enabled: true, theme: 'auto', designTheme: 'gcc', holidayThemes: true, dashboard: true, hidePromos: true, hideGpa: true, hall: 'hicks-cafe' };
  const TTL = { schedule: 6 * 3600e3, degree: 24 * 3600e3, chapel: 3 * 3600e3, balance: 6 * 3600e3, nav: 7 * 24 * 3600e3, pageIndex: 7 * 24 * 3600e3, // the search index: menus and page text rarely change
    standing: 24 * 3600e3, registration: 6 * 3600e3, nextSchedule: 6 * 3600e3 };

  // Pages the redesign does not handle well fall back to stock myGCC: no `gccx` class means
  // every theme rule and every page script (GCCX.onLook) stays out of the way.
  // Add a matcher here instead of shipping a broken page.
  const STOCK_PAGES = [
    // full-page Public Events Calendar (list/month/week/day views); the Home card is unaffected
    (u) => /events?_calendar/i.test(u.searchParams.get('portlet') || '') && u.searchParams.has('screen'),
  ];
  const stockPage = (() => {
    try { const u = new URL(location.href); return STOCK_PAGES.some((m) => m(u)); } catch (e) { return false; }
  })();

  // ---- apply look synchronously (mirrored to localStorage to avoid a flash) ----
  let settings = { ...DEFAULTS, ...safeJSON(localStorage.getItem('gccx-settings')) };
  applyLook();

  chrome.storage.local.get('settings', ({ settings: s }) => {
    settings = { ...DEFAULTS, ...(s || {}) };
    localStorage.setItem('gccx-settings', JSON.stringify(settings));
    applyLook();
  });
  chrome.storage.onChanged.addListener((ch) => {
    if (ch.settings) {
      settings = { ...DEFAULTS, ...(ch.settings.newValue || {}) };
      localStorage.setItem('gccx-settings', JSON.stringify(settings));
      applyLook();
      renderDashboard();
    }
    if (ch.chapel) renderDashboard();
  });

  // Home (the school page). Runs before X.loc() is guaranteed, so it only needs location.
  function onHomePath() {
    try {
      const L = (X && X.loc) ? X.loc() : location;
      const p = L.pathname.replace(/\/+$/, '').toLowerCase();
      return ['/ics', '/ics/portal_homepage.jnz', '/ics/default.aspx'].includes(p) && !/portlet=|[?&]tool=/i.test(L.search);
    } catch (e) { return false; }
  }

  function applyLook() {
    const on = settings.enabled; // stock pages keep colours, fonts, banner hiding; only layout rules step aside
    root.classList.toggle('gccx', on);
    root.classList.toggle('gccx-stock-page', settings.enabled && stockPage);
    const dark = settings.theme === 'dark' || (settings.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    root.classList.toggle('gccx-dark', on && dark);
    // promos always show (redesigned) on Home; "Hide promos" applies everywhere else
    root.classList.toggle('gccx-nobanner', on && settings.hidePromos && !onHomePath());
    window.GCCXThemes?.apply(settings);
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyLook);

  // ---------------- storage helpers ----------------
  const store = {
    get: (k) => new Promise((r) => { try { chrome.storage.local.get(k, (o) => r(o ? o[k] : undefined)); } catch (e) { r(undefined); } }),
    set: (k, v) => new Promise((r) => { try { chrome.storage.local.set({ [k]: v }, () => r()); } catch (e) { r(); } }),
  };
  // Returns the same data as always. cached.info[key] adds how the last call got it:
  //   {}                   fresh from myGCC, or a saved copy still within its time limit
  //   { stale: true, ts }  the refresh failed (or came back empty), so the saved copy from `ts` was returned
  //   { failed: true }     the refresh failed and there was no saved copy to fall back to
  async function cached(key, loader, force) {
    const hit = await store.get(key);
    const user = currentUserKey();
    cached.info[key] = {};
    if (!force && hit && hit.user === user && Date.now() - hit.ts < TTL[key]) return hit.data;
    const saved = hit && hit.user === user && hit.data != null ? hit : null;
    try {
      const data = await loader();
      if (data != null) await store.set(key, { ts: Date.now(), user, data });
      else if (saved) cached.info[key] = { stale: true, ts: saved.ts };
      return data ?? (hit && hit.user === user ? hit.data : null);
    } catch (e) {
      if (window.GCCX && GCCX.alive()) GCCX.log('warn', 'content', `Couldn't refresh ${key}: ${e.message || e}`); // e.g. page left mid-request; cached copy is used
      cached.info[key] = saved ? { stale: true, ts: saved.ts } : { failed: true };
      return hit && hit.user === user ? hit.data : null;
    }
  }
  cached.info = {};
  // cache is keyed to the signed-in person so shared computers never mix data
  function currentUserKey() {
    const u = X.parseUser(document);
    return u ? u.name : null;
  }
  async function getDoc(url, init) {
    const res = await fetch(url, { credentials: 'include', ...init });
    if (!res.ok) throw new Error(res.status + ' ' + url);
    return new DOMParser().parseFromString(await res.text(), 'text/html');
  }

  // ---------------- loaders ----------------
  const SCHEDULE_URL = '/ICS/Academics/Home.jnz?portlet=Student_Schedule';
  const DEGREE_URL = '/ICS/Academics/Home.jnz?portlet=My_Degree_Progress';
  const CHAPEL_URL = '/ICS/My_Info/Student.jnz?portlet=Universal_Portlet';
  // myGCC's SSO hand-off into CashNet (student account payments and CrimsonCash deposits)
  const CASHNET_URL = '/ICS/Portlets/CRM/Student/Portlet.CASHNetAccountInfo/CashNetLink.aspx';
  const REG_URL = '/ICS/Academics/Home.jnz?portlet=AddDrop_Courses';

  // Post an ASP.NET form the way the browser would (optionally firing a postback).
  function postForm(doc, url, extra) {
    const form = doc.querySelector('form');
    if (!form) return null;
    const body = new URLSearchParams();
    form.querySelectorAll('input[name], select[name]').forEach((i) => {
      if (['submit', 'button', 'image', 'checkbox', 'radio'].includes(i.type)) return;
      body.set(i.name, i.value || '');
    });
    Object.entries(extra || {}).forEach(([k, v]) => body.set(k, v));
    const action = new URL(form.getAttribute('action') || url, location.origin + url).href;
    return getDoc(action, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const portletText = (doc) => [...doc.querySelectorAll('.portlet')].map((p) => p.textContent).join(' ');

  // The schedule page opens on whichever term myGCC last showed. Pick the CURRENT
  // term from today's date (same start dates as terms.js) and ask for it explicitly.
  const TERM_START = { 10: [7, 15, 0], 15: [11, 20, 0], 20: [11, 20, 0], 30: [0, 8, 1], 40: [4, 8, 1], 50: [5, 1, 1], 55: [6, 1, 1] };
  function termStart(o) {
    const m = /^(\d{4});(\d{2})$/.exec(o.value);
    if (m) { const t = TERM_START[+m[2]]; return t ? { key: +m[1] * 100 + +m[2], start: new Date(+m[1] + t[2], t[0], t[1]) } : null; }
    const label = o.textContent || '';
    const y = /(\d{4})/.exec(label);
    const code = /fall/i.test(label) ? 10 : /winter/i.test(label) ? 15 : /spring/i.test(label) ? 30 : /may/i.test(label) ? 40 : /early summer/i.test(label) ? 50 : /summer/i.test(label) ? 55 : null;
    if (!y || code == null) return null;
    const t = TERM_START[code], year = +y[1] - (code >= 30 ? 1 : 0);
    return { key: year * 100 + code, start: new Date(year + t[2], t[0], t[1]) };
  }
  // latest term that has already started
  function currentTermOption(sel) {
    const now = new Date();
    let best = null;
    [...sel.options].forEach((o) => { const t = termStart(o); if (t && t.start <= now && (!best || t.key > best.key)) best = { key: t.key, o }; });
    return best && best.o;
  }
  const covers = (s) => s && s.courses.some((c) => c.start && c.end && Date.now() >= new Date(c.start) && Date.now() <= +new Date(c.end) + 864e5);
  const loadSchedule = (f) => cached('schedule', async () => {
    let doc = await getDoc(SCHEDULE_URL);
    const first = X.parseSchedule(doc);
    const sel = [...doc.querySelectorAll('select')].find((s) => [...s.options].some((o) => /semester|term|summer|winter/i.test(o.textContent)));
    if (!sel || !sel.name) return first;
    const cur = currentTermOption(sel);
    const post = async (o) => {
      const btn = doc.querySelector('.portlet input[type=submit][name$="btnSearch"]');
      const extra = btn ? { [sel.name]: o.value, [btn.name]: btn.value, __EVENTTARGET: '', __EVENTARGUMENT: '' } : { [sel.name]: o.value, __EVENTTARGET: sel.name, __EVENTARGUMENT: '' };
      const d = await postForm(doc, SCHEDULE_URL, extra);
      return d ? { d, s: X.parseSchedule(d) } : null;
    };
    // 1) the term dated "now", explicitly, unless the page already shows it
    if (cur && !cur.selected) {
      const r = await post(cur);
      if (r && r.s) return r.s;
      if (r) doc = r.d;
    } else if (cur && first) return first;
    // 2) fallback: any other recent term whose dates cover today
    if (covers(first)) return first;
    const now = new Date();
    const cands = [...sel.options].filter((o) => o !== cur && !o.selected && new RegExp(`${now.getFullYear()}|${now.getFullYear() - 1}`).test(o.textContent)).slice(0, 4);
    for (const o of cands) {
      const r = await post(o);
      if (r && covers(r.s)) return r.s;
      if (r) doc = r.d;
    }
    return first;
  }, f);
  // Next term's schedule: the soonest term that has not started yet and whose name says
  // "Semester" (so not May or summer sessions). Null when there is none, or when nothing is
  // registered for it yet.
  const loadNextSchedule = (f) => cached('nextSchedule', async () => {
    const doc = await getDoc(SCHEDULE_URL);
    const sel = [...doc.querySelectorAll('select')].find((s) => [...s.options].some((o) => /semester|term|summer|winter/i.test(o.textContent)));
    if (!sel || !sel.name) return null;
    const now = new Date();
    const next = [...sel.options].map((o) => ({ o, t: termStart(o) }))
      .filter((x) => x.t && x.t.start > now && /semester/i.test(x.o.textContent) && /fall|spring/i.test(x.o.textContent))
      .sort((a, b) => a.t.start - b.t.start)[0];
    if (!next) return null;
    let s = null;
    if (next.o.selected) s = X.parseSchedule(doc);
    else {
      const btn = doc.querySelector('.portlet input[type=submit][name$="btnSearch"]');
      const extra = btn ? { [sel.name]: next.o.value, [btn.name]: btn.value, __EVENTTARGET: '', __EVENTARGUMENT: '' } : { [sel.name]: next.o.value, __EVENTTARGET: sel.name, __EVENTARGUMENT: '' };
      const d = await postForm(doc, SCHEDULE_URL, extra);
      s = d ? X.parseSchedule(d) : null;
    }
    // `asked` is the term asked for: fromCache drops a schedule whose own term differs (the
    // page can fall back to another term when the asked-for one is empty).
    const label = X.clean(next.o.textContent);
    return s ? { ...s, asked: label } : { term: label, asked: label, courses: [] };
  }, f);
  const loadDegree = (f) => cached('degree', async () => X.parseDegree(await getDoc(DEGREE_URL)), f);

  // GPA, credits earned and hours needed for the command-center hero bar.
  const loadStanding = (f) => cached('standing', async () => {
    let doc = await getDoc(DEGREE_URL);
    if (!doc.querySelector('[id$="dgRequirementSummary"]')) {
      const btn = doc.querySelector('[id$="btnViewDetails"]');
      const m = /__doPostBack\('([^']+)'/.exec(btn?.getAttribute('href') || '');
      if (!m) return null;
      doc = await postForm(doc, DEGREE_URL, { __EVENTTARGET: m[1], __EVENTARGUMENT: '' });
      if (!doc) return null;
    }
    const text = portletText(doc);
    const num = (s) => { const v = parseFloat(s); return Number.isNaN(v) ? null : v; };
    const grab = (re) => num((re.exec(text) || [])[1]);
    const gpa = grab(/Overall GPA:\s*([\d.]+)/i);
    const earned = grab(/Credits Earned:\s*([\d.]+)/i);
    let needed = null, inProgress = null, totalCredits = null;
    const tbl = doc.querySelector('[id$="dgRequirementSummary"]');
    const rows = tbl ? [...tbl.querySelectorAll('tr')] : [];
    const total = rows.filter((r) => /^Total Credits/i.test(X.clean(r.cells[0]?.textContent))).pop();
    if (total) {
      const hdr = rows.find((r) => r.querySelector('th'));
      const H = hdr ? [...hdr.cells].map((c) => X.clean(c.textContent)) : [];
      const col = (re, dflt) => { const i = H.findIndex((h) => re.test(h)); return i >= 0 ? i : dflt; };
      needed = num(X.clean(total.cells[col(/hours needed/i, 3)]?.textContent));
      // The row says the program total itself: "Total Credits = 128".
      totalCredits = num((/=\s*([\d.]+)/.exec(X.clean(total.cells[0]?.textContent)) || [])[1]);
      inProgress = num(X.clean(total.cells[col(/in progress/i, 5)]?.textContent));
    }
    // Class level, when the page labels it ("Classification: Junior", "Class Level: Junior").
    // UNVERIFIED on live myGCC: Wrapped falls back to an estimate from credits without it.
    const lvl = /Class(?:ification)?(?:\s+Level)?:\s*(Freshman|Sophomore|Junior|Senior)\b/i.exec(text);
    const classLevel = lvl ? lvl[1][0].toUpperCase() + lvl[1].slice(1).toLowerCase() : null;
    if (gpa == null && earned == null && needed == null) return null;
    return { gpa, earned, needed, inProgress, classLevel, totalCredits };
  }, f);
  // GCC Wrapped (wrapped.js) uses the same loaders, so it gets the right term and a fresh
  // GPA even when the dashboard has not run. Each returns the data or null; same cache.
  X.loaders = { schedule: (force) => loadSchedule(force), nextSchedule: (force) => loadNextSchedule(force), standing: (force) => loadStanding(force) };

  // Registration is open when the Add/Drop portlet for a later term says "Add Period Open".
  const findOpenTerm = async () => {
    const doc = await getDoc(REG_URL);
    const sel = doc.querySelector('select[id$="ddlTerm"]');
    if (!sel || !sel.name) return null;
    const termKey = (v) => { const m = /^(\d{4});(\d{2})$/.exec(v || ''); return m ? +m[1] * 100 + +m[2] : null; };
    const cur = termKey(sel.value) ?? -Infinity;
    const next = [...sel.options]
      .map((o) => ({ value: o.value, term: X.clean(o.textContent), k: termKey(o.value) }))
      .filter((o) => o.k != null && o.k > cur)
      .sort((a, b) => b.k - a.k)
      .slice(0, 2);
    let found = null;
    try {
      for (const o of next) {
        const d = await postForm(doc, REG_URL, { [sel.name]: o.value, __EVENTTARGET: sel.name, __EVENTARGUMENT: '' });
        if (d && /Add Period Open/i.test(portletText(d))) { found = { term: o.term, value: o.value }; break; }
      }
    } finally {
      // leave myGCC on its default view after the term postbacks
      if (next.length) await getDoc(REG_URL).catch(() => null);
    }
    return found;
  };
  // Cache a wrapper so "nothing open" is a stored result, not a null that cached() would replace with a stale hit.
  const loadRegistration = async (f) => {
    const hit = await cached('registration', async () => ({ open: await findOpenTerm() }), f);
    return (hit && hit.open) || null;
  };

  // Chapel numbers live in a frame on custom.gcc.edu; chapel.js reads that frame.
  async function loadChapel(force) {
    const hit = await store.get('chapel');
    const user = currentUserKey();
    const fresh = hit && hit.user === user && Date.now() - hit.ts < TTL.chapel;
    const saved = hit && hit.user === user && hit.data != null ? hit : null;
    cached.info.chapel = {};
    if (!fresh || force) {
      try {
        const doc = await getDoc(CHAPEL_URL);
        const src = doc.querySelector('iframe[src*="chapel"]')?.getAttribute('src');
        if (src && !document.getElementById('gccx-chapel-frame')) {
          await X.handoff.put('local', 'chapelPending', { user }, 60000); // chapel.js in the frame takes it
          const f = document.createElement('iframe');
          f.id = 'gccx-chapel-frame';
          f.src = src;
          f.setAttribute('aria-hidden', 'true');
          f.tabIndex = -1;
          document.body.appendChild(f);
          setTimeout(() => f.remove(), 20000);
        } else if (!src && !hit) {
          await store.set('chapel', { ts: Date.now(), user, data: null });
        }
      } catch (e) {
        // "Failed to fetch" means the request never finished (page left mid-load, offline,
        // sign-in expired). Cached numbers stay; the next page load tries again.
        if (e instanceof TypeError) console.debug('[aBetterMyGCC] chapel fetch interrupted', e.message);
        else console.warn('[aBetterMyGCC] chapel', e);
        cached.info.chapel = saved ? { stale: true, ts: saved.ts } : { failed: true };
      }
    }
    return hit && hit.user === user ? hit.data : null;
  }

  // Opportunistic scraping: whenever the user opens one of these pages
  // themselves, refresh the cache from what is on screen.
  function scrapeCurrentPage() {
    const user = currentUserKey();
    if (!user) return;
    const L = X.loc(); // the page's myGCC URL (same as location except in the demo)
    const p = (L.pathname + L.search).toLowerCase();
    if (p.includes('student_schedule')) { const d = X.parseSchedule(document); if (d && d.courses.length && covers(d)) store.set('schedule', { ts: Date.now(), user, data: d }); }
    if (p.includes('my_degree_progress')) { const d = X.parseDegree(document); if (d) store.set('degree', { ts: Date.now(), user, data: d }); }
    if (document.querySelector('iframe[src*="chapel.aspx"]')) X.handoff.put('local', 'chapelPending', { user }, 60000);
  }

  // ---------------- dashboard ----------------
  // Data per source, plus one status machine per source: loading | ready | empty | stale | error
  // (table GCCX.machines.card in machines.js; docs/STATE_MACHINES.md). Loading, "nothing to show"
  // and "could not load" used to look the same (null); the cards now say which it is.
  const state = { schedule: null, degree: null, standing: null, registration: null, chapel: null, balance: null, menu: null, forums: null };
  const M = X.machines;
  const cards = Object.fromEntries(M.CARDS.map((k) => [k, X.machine('card ' + k, { initial: 'loading', states: M.card })]));
  const savedAt = {}; // key -> ts of the saved copy a stale card is showing
  const st = (...keys) => M.cardsStatus(keys.map((k) => cards[k].state));
  const move = (key, event, data) => { if (cards[key].can(event)) cards[key].send(event, data); };
  // a load finished: keep its data and move the card (STALE / FAILED come from cached.info)
  function settle(key, data) {
    state[key] = data;
    const info = (key !== 'menu' && cached.info[key]) || {};
    if (info.stale) savedAt[key] = info.ts; else delete savedAt[key];
    move(key, M.cardEvent(key, data, info), info.stale ? { savedAt: info.ts } : undefined);
  }
  const staleNote = (...keys) => {
    const ts = keys.filter((k) => cards[k].state === 'stale' && savedAt[k]).map((k) => savedAt[k]);
    return ts.length ? `<p class="ux-state" data-kind="stale">Couldn't refresh · showing info from ${esc(M.ago(Math.min(...ts)))}</p>` : '';
  };

  function isHome() {
    const L = X.loc();
    const p = L.pathname.replace(/\/+$/, '').toLowerCase();
    // The dashboard lives on My Info only; Home is for school content (home.js)
    const homes = ['/ics/my_info', '/ics/my_info/default_page.jnz', '/ics/my_info/student.jnz', '/ics/my_info/default.aspx'];
    return homes.includes(p) && !/portlet=|[?&]tool=/i.test(L.search);
  }

  async function initDashboard(force) {
    if (!isHome() || !currentUserKey()) return;
    const load = (key, p) => p.then((d) => settle(key, d), (e) => { cached.info[key] = { failed: true }; X.log('warn', 'content', `Couldn't load ${key}: ${e.message || e}`); settle(key, null); });
    const tasks = [
      load('schedule', loadSchedule(force)),
      load('degree', loadDegree(force)),
      load('standing', loadStanding(force)),
      load('registration', loadRegistration(force)),
      load('chapel', loadChapel(force)),
      load('menu', loadMenu()),
    ];
    // forum posts come from the shared module (campusfeed.js); without it the card just stays empty
    const viaFeed = (key, k) => {
      if (!X.feed || !X.feed.load) { cached.info[key] = {}; return Promise.resolve(null); }
      return X.feed.load(k, force).then((r) => { cached.info[key] = (r && r.info) || {}; return r ? r.data : null; });
    };
    tasks.push(load('forums', viaFeed('forums', 'forums')));
    // Money is in CashNet, not myGCC: the dashboard no longer reads the account balance page.
    cached.info.balance = {}; settle('balance', null);
    renderDashboard();
    await Promise.allSettled(tasks.map((t) => t.then(renderDashboard)));
    renderDashboard();
  }

  function loadMenu() {
    return new Promise((resolve) => {
      try { chrome.runtime.sendMessage({ type: 'menu', hall: settings.hall }, (r) => resolve(chrome.runtime.lastError ? null : r)); } catch (e) { resolve(null); }
    });
  }

  async function renderDashboard() {
    if (!isHome()) return;
    const host = document.querySelector('#portlet-grid');
    if (!settings.enabled || !settings.dashboard || !host) {
      document.getElementById('gccx-dash')?.remove();
      root.classList.remove('gccx-home');
      document.getElementById('gccx-more')?.remove();
      document.querySelectorAll('[data-gccx-hidden]').forEach((e) => { e.hidden = false; e.removeAttribute('data-gccx-hidden'); });
      return;
    }
    const chapelHit = await store.get('chapel');
    if (chapelHit && chapelHit.user === currentUserKey()) {
      state.chapel = chapelHit.data;
      // chapel numbers arrive from the frame (chapel.js) after the loader has finished
      if (chapelHit.data != null && Date.now() - chapelHit.ts < TTL.chapel) { delete savedAt.chapel; move('chapel', 'ARRIVED'); }
    }

    // Look up after the await: several renders can be in flight at once
    const old = document.getElementById('gccx-dash');
    root.classList.add('gccx-home');
    const el = old || Object.assign(document.createElement('section'), { id: 'gccx-dash' });
    el.setAttribute('aria-label', 'Your day');
    el.className = 'ux-page';
    el.dataset.uxPage = 'me';
    el.innerHTML = dashboardHTML();
    if (!old) {
      // myinfo.js may already have put its records section (#gccx-page) above the portal grid: the dashboard goes first
      host.parentNode.insertBefore(el, document.getElementById('gccx-page') || host);
      // Decorative portlets that add nothing once the dashboard exists
      document.querySelectorAll('.portlet').forEach((p) => {
        if (/pi_Welcome|pi_Free_form_Content\b/.test(p.className) && /welcome|instagram/i.test(p.querySelector('h3')?.textContent || '')) {
          p.hidden = true; p.setAttribute('data-gccx-hidden', '');
        }
      });
      const pt = document.querySelector('#PageBar_pageTitle'); if (pt) { pt.hidden = true; pt.setAttribute('data-gccx-hidden', ''); }
    }
    el.querySelector('[data-refresh]')?.addEventListener('click', () => {
      ['schedule', 'nextSchedule', 'degree', 'standing', 'registration', 'chapel', 'balance', 'forums'].forEach((k) => chrome.storage.local.remove(k));
      M.CARDS.forEach((k) => move(k, 'REFRESH'));
      initDashboard(true);
    });
    el.querySelectorAll('[data-hall]').forEach((b) => b.addEventListener('click', async () => {
      settings.hall = b.dataset.hall;
      await store.set('settings', settings);
      move('menu', 'REFRESH');
      settle('menu', await loadMenu());
      renderDashboard();
    }));
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // "Academic progress" disclosure in the Degree section: GPA (press and hold), credits. A figure is left out when its data is missing.
  let progressOpen = false;
  document.addEventListener('toggle', (e) => { if (e.target && e.target.classList && e.target.classList.contains('x-progress')) progressOpen = e.target.open; }, true);
  function progressHTML() {
    const rows = [];
    const sg = state.standing;
    if (sg && sg.gpa != null) {
      const locked = settings.hideGpa && !gpaShown;
      rows.push(['GPA', `<span class="x-gpa-stat${locked ? ' x-gpa-locked' : ''}"${locked ? ' title="Press and hold to show your GPA" aria-label="GPA hidden. Press and hold to show."' : ''}><span class="x-gpa-val"><span class="x-gpa-mask">•.••</span><span class="x-gpa-real">${esc(sg.gpa.toFixed(2))}</span><span class="x-gpa-ring" aria-hidden="true"></span></span>${locked ? '<span class="x-gpa-hint" aria-hidden="true">Click and hold to reveal</span>' : ''}</span>`]);
    }
    if (sg && sg.earned != null) rows.push(['Credits earned', `${esc(sg.earned)}${sg.needed > 0 ? ` <span class="ux-muted">of ${esc(sg.needed)}</span>` : ''}`]);
    if (sg && sg.inProgress != null) rows.push(['Credits in progress', esc(sg.inProgress)]);
    if (state.schedule && state.schedule.courses.length) {
      const credits = state.schedule.courses.reduce((n, c) => n + (c.credits || 0), 0);
      rows.push(['Credits registered this term', esc(credits)]);
    }
    if (!rows.length) return `<a class="ux-link" href="${DEGREE_URL}">See academic progress</a>`;
    return `<details class="ux-more x-progress"${progressOpen ? ' open' : ''}><summary>Academic progress</summary><div><dl class="ux-facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>${staleNote('standing', 'schedule')}</div></details>`;
  }

  // GPA privacy: hidden until pressed and held; hides again when the pointer leaves.
  let gpaShown = false;
  (() => {
    const HOLD = 700;
    let timer = null;
    const cancel = (el) => { clearTimeout(timer); timer = null; el && el.classList.remove('x-gpa-holding'); };
    document.addEventListener('pointerdown', (e) => {
      const el = e.target.closest?.('.x-gpa-locked');
      if (!el) return;
      e.preventDefault();
      el.classList.add('x-gpa-holding');
      timer = setTimeout(() => {
        timer = null;
        gpaShown = true;
        el.classList.remove('x-gpa-holding', 'x-gpa-locked');
        el.classList.add('x-gpa-revealed');
        el.removeAttribute('aria-label');
        el.dataset.justRevealed = '1';
      }, HOLD);
    }, true);
    ['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => cancel(document.querySelector('.x-gpa-holding')), true));
    document.addEventListener('pointerout', (e) => {
      const el = e.target.closest?.('.x-gpa-stat, .gx-gpa');
      if (!el || el.contains(e.relatedTarget)) return;
      if (el.classList.contains('x-gpa-holding')) cancel(el);
      if (el.classList.contains('x-gpa-revealed') && settings.hideGpa) {
        gpaShown = false;
        el.classList.remove('x-gpa-revealed');
        el.classList.add('x-gpa-locked');
      }
    }, true);
    document.addEventListener('click', (e) => {
      const el = e.target.closest?.('.x-gpa-stat');
      if (!el) return;
      if (el.classList.contains('x-gpa-locked') || el.dataset.justRevealed) { e.preventDefault(); delete el.dataset.justRevealed; }
    }, true);
  })();

  // A kit card as an HTML string. title and aside are markup the caller has already escaped.
  function kcard(title, o = {}) {
    return `<div class="ux-card"${o.state ? ` data-gccx-state="${o.state}"` : ''}><div class="ux-card-head"><h3 class="ux-card-title">${title}</h3>${o.aside ? `<div class="ux-card-aside">${o.aside}</div>` : ''}</div>${o.sub ? `<p class="ux-card-sub">${o.sub}</p>` : ''}<div class="ux-card-body">${o.body || ''}</div></div>`;
  }
  const sectionHTML = (title, inner, id) => `<section class="ux-section"${id ? ` id="${id}"` : ''}><div class="ux-section-head"><h2 class="ux-section-title">${esc(title)}</h2></div>${inner}</section>`;

  function dashboardHTML() {
    const now = new Date();
    const dateStr = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
    // registration open -> the one primary action; "could not check" is reported by the footer, not a card
    const r = state.registration;
    const actions = (r ? `<a class="ux-btn is-primary" href="${REG_URL}">Plan ${esc(r.term)}</a>` : '')
      + `<a class="ux-btn" href="${CASHNET_URL}" target="_blank" rel="noopener">CashNet</a>`;
    const lead = heroLead(now);
    const hero = `<header class="ux-hero"><div class="ux-hero-text"><div class="ux-hero-eyebrow">${esc(dateStr)}</div>
      <h2 class="ux-hero-title">${lead.title}</h2>
      ${lead.lead ? `<p class="ux-hero-lead" data-gccx-state="${cards.schedule.state}">${lead.lead}</p>` : ''}</div><div class="ux-hero-actions">${actions}</div></header>`;

    const today = todayCard(now), dining = diningCard(now);
    const dayHTML = [today.html, dining].filter(Boolean);
    const daySection = dayHTML.length ? sectionHTML(today.html ? today.title : 'Dining', `<div class="ux-grid${dayHTML.length > 1 ? ' is-wide-narrow' : ''}">${dayHTML.join('')}</div>`) : '';
    const campus = [buildingsCard(), forumsCard()].filter(Boolean);
    const campusSection = sectionHTML('Around campus', `<div class="ux-grid${campus.length > 1 ? ' is-even' : ''}">${campus.join('')}</div>`);
    const degree = degreeSection();
    return `${hero}${statsHTML(now)}${daySection}${campusSection}${degree}
      ${footHTML()}`;
  }

  // Says nothing while everything is current; shows progress, or a way to retry after a failure.
  function footHTML() {
    const f = M.cardsFooter(M.CARDS.map((k) => cards[k].state));
    const say = { loading: 'Updating…', problem: 'Some info couldn\'t be refreshed' }[f];
    return say ? `<p class="ux-note me-foot" data-gccx-state="${st(...M.CARDS)}"><span>${say}</span>${f === 'problem' ? '<button type="button" class="ux-link" data-refresh>Refresh</button>' : ''}</p>` : '';
  }

  // Degree: what is still open (met ones are counted, not listed), plus the "Academic progress" disclosure.
  function degreeSection() {
    const dg = state.degree && state.degree.reqs.length ? state.degree : null;
    if (!dg && !state.standing) return '';
    let body = '';
    if (dg) {
      const open = dg.reqs.filter((r) => !r.met);
      const met = dg.reqs.length - open.length;
      body += `<p class="ux-muted">${met} of ${dg.reqs.length} requirements met${open.length ? '. Still open:' : '. All requirements are met.'}</p>`;
      if (open.length) body += `<div class="ux-chips">${open.map((r) => `<span class="ux-chip">${esc(r.name.replace(/\s*=\s*/, ' '))}</span>`).join('')}</div>`;
    }
    body += `<div data-gccx-state="${st('standing', 'schedule')}">${progressHTML()}</div>${staleNote('degree')}`;
    return sectionHTML('Degree', kcard('Requirements', { aside: `<a class="ux-link" href="${DEGREE_URL}">Degree progress</a>`, state: st('degree', 'standing'), body: `<div class="me-stack">${body}</div>` }));
  }

  // ---- forum posts (data from GCCX.feed). Announcements and the campus calendar stay on Home
  // (user's choice, 2026-11-09); My Info keeps the personal cards plus forum posts. ----
  function forumsHref() {
    try { return X.feed && X.feed.forumsUrl ? X.feed.forumsUrl(document) : '/ICS/Campus_Life/Forums.jnz?portlet=Forums'; } catch (e) { return '/ICS/Campus_Life/Forums.jnz?portlet=Forums'; }
  }
  function forumsCard() {
    const f = state.forums, c = cards.forums.state, title = 'Forum posts';
    const aside = `<a class="ux-link" href="${esc(forumsHref())}">All forums</a>`;
    if (!f && c === 'loading') return kcard(title, { aside, state: 'loading', body: '<p class="ux-state" data-kind="loading">Loading forum posts…</p>' });
    if (!f && c === 'error') return kcard(title, { aside, state: 'error', body: `<p class="ux-state" data-kind="error" role="alert">Couldn't load forum posts. Try Refresh below.</p>` });
    const list = (Array.isArray(f) ? f : []).slice(0, 5);
    if (!list.length) return '';
    const rows = list.map((p) => `<div class="ux-row me-plain"><div class="ux-row-main">${p.href ? `<a class="ux-row-title" href="${esc(p.href)}">${esc(p.title)}</a>` : `<div class="ux-row-title">${esc(p.title)}</div>`}
      <div class="ux-row-sub">${[p.forum ? esc(p.forum) : '', p.by ? 'by ' + esc(p.by) : '', esc(p.when)].filter(Boolean).join(' &middot; ')}</div></div></div>`).join('');
    return kcard(title, { aside, state: c, body: `<div class="ux-list">${rows}</div>${staleNote('forums')}` });
  }

  function inTerm(c, d) {
    if (!c.start || !c.end) return true;
    const t = d.getTime();
    return t >= new Date(c.start).getTime() && t <= new Date(c.end).getTime() + 864e5;
  }
  function classesOn(d) {
    const s = state.schedule;
    if (!s) return [];
    const dow = d.getDay();
    const list = [];
    for (const c of s.courses) {
      if (!inTerm(c, d)) continue;
      for (const m of c.meetings) if (m.days.includes(dow)) list.push({ c, m });
    }
    return list.sort((a, b) => a.m.start - b.m.start);
  }
  function courseHref(code) {
    const parts = code.split(/\s+/); // "COMP 222 B"
    const a = [...document.querySelectorAll('a[href*="/ICS/Academics/"]')].find((x) => x.textContent.trim().toUpperCase().startsWith(code.toUpperCase()));
    return a ? a.href : parts.length >= 2 ? null : null;
  }

  // Which class is on, which is next, and what to say about it, most urgent first. The heading
  // carries the answer; the lead gives the course, time and room.
  function heroLead(now) {
    const s = state.schedule, c = cards.schedule.state;
    if (!s) return c === 'loading' ? { title: 'Today', lead: 'Checking your schedule…' }
      : { title: 'Today', lead: c === 'error' ? "Couldn't load your schedule from myGCC." : 'No schedule found for this term.' };
    if (!s.courses.length) return { title: 'No classes on your schedule yet', lead: '' };
    const mins = now.getHours() * 60 + now.getMinutes();
    const items = classesOn(now);
    const at = (m) => (m.room ? ` in ${esc(m.room)}` : '');
    const cur = items.find((x) => x.m.start <= mins && mins < x.m.end);
    if (cur) return { title: `In class until ${esc(X.fmtTime(cur.m.end))}`, lead: `<strong>${esc(cur.c.title)}</strong>${at(cur.m)}.` };
    const nxt = items.find((x) => x.m.start > mins);
    if (nxt) return { title: `Next class in ${dur(nxt.m.start - mins)}`, lead: `<strong>${esc(nxt.c.title)}</strong> at ${esc(X.fmtTime(nxt.m.start))}${at(nxt.m)}.` };
    for (let i = 1; i <= 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i);
      const l = classesOn(d);
      if (l.length) {
        const when = i === 1 ? 'tomorrow' : 'on ' + d.toLocaleDateString(undefined, { weekday: 'long' });
        return { title: items.length ? 'No more classes today' : 'No classes today', lead: `<strong>${esc(l[0].c.title)}</strong> at ${esc(X.fmtTime(l[0].m.start))} ${when}${at(l[0].m)}.` };
      }
    }
    return { title: 'No classes this week', lead: '' };
  }

  function todayCard(now) {
    const s = state.schedule;
    if (!s && cards.schedule.state === 'loading') return { title: 'Today', html: kcard('Today', { state: 'loading', body: '<p class="ux-state" data-kind="loading">Loading your schedule…</p>' }) };
    if (!s && cards.schedule.state === 'error') return { title: 'Today', html: kcard('Today', { state: 'error', body: `<p class="ux-state" data-kind="error" role="alert">Couldn't load your schedule from myGCC. Try Refresh below.</p>` }) };
    if (!s || !s.courses.length) return { title: 'Today', html: '' };
    const mins = now.getHours() * 60 + now.getMinutes();
    const list = classesOn(now);
    let heading = 'Today';
    let showDay = null;
    if (!list.length || list.every((x) => x.m.end <= mins)) {
      // Nothing left today: show the next day that has classes
      for (let i = 1; i <= 7; i++) {
        const d = new Date(now); d.setDate(d.getDate() + i);
        const l = classesOn(d);
        if (l.length) { showDay = d; heading = i === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long' }); break; }
      }
    }
    const rows = [];
    let nextMarked = false;
    const day = showDay || now;
    const items = showDay ? classesOn(showDay) : list;
    for (const { c, m } of items) {
      let cls = '', when = '';
      if (!showDay) {
        if (m.end <= mins) cls = ' is-past';
        else if (m.start <= mins) { cls = ' is-now'; when = `Ends in ${dur(m.end - mins)}`; }
        else if (!nextMarked) { cls = ' is-next'; when = `In ${dur(m.start - mins)}`; nextMarked = true; }
      }
      const href = courseHref(c.code);
      rows.push(`<div class="ux-row${cls}"><div class="ux-row-lead">${esc(X.fmtTime(m.start))}${when ? `<small>${esc(when)}</small>` : ''}</div>
        <div class="ux-row-main">${href ? `<a class="ux-row-title" href="${esc(href)}">${esc(c.title)}</a>` : `<div class="ux-row-title">${esc(c.title)}</div>`}
          <div class="ux-row-sub">${esc(c.code)}${c.instructor ? ', ' + esc(shortName(c.instructor)) : ''}</div></div>
        <div class="ux-row-end">${esc(m.room)}</div></div>`);
    }
    const online = s.courses.filter((c) => c.online && inTerm(c, day));
    const onlineNote = online.length ? `<div class="ux-card-foot">Online, no set meeting time: ${online.map((c) => esc(c.title)).join(', ')}</div>` : '';
    const body = rows.length ? `<div class="ux-list">${rows.join('')}</div>` : `<p class="ux-state" data-kind="empty">No classes this week.</p>`;
    return { title: heading, html: kcard('Classes', { aside: `<a class="ux-link" href="${SCHEDULE_URL}">Full schedule</a>`, state: cards.schedule.state, body: body + onlineNote + staleNote('schedule') }) };
  }
  function dur(m) {
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60), r = m % 60;
    return r ? `${h} hr ${r} min` : `${h} hr`;
  }
  function shortName(s) {
    // "Wolfe, Dr. Britton D." -> "Dr. Wolfe"
    const first = s.split(';')[0];
    const m = /^([^,]+),\s*(Dr\.|Prof\.|Mr\.|Mrs\.|Ms\.)?/.exec(first);
    return m ? `${m[2] ? m[2] + ' ' : ''}${m[1].trim()}` : first;
  }

  // ---------------- building hours ----------------
  // Student-facing SharePoint schedules, published July 17, verified November 6, 2026.
  const FAC_URL = window.GCCXFacilities.source;
  const BUILDINGS = window.GCCXFacilities.buildings;
  const hm = (h, m = 0) => h * 60 + m;
  const { easternNow, facilityStatus } = X; // hours logic (buildingStatus, facilityStatus) lives in lib.js so tests can run it
  // Presentation only: rewords buildingStatus() text ("opens tomorrow 7 AM" -> "Opens 7 AM tomorrow").
  function bldPhrase(t, cap = true) {
    if (!t) return '';
    const m = /^opens (tomorrow|Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday) (.+)$/.exec(t);
    if (m) t = `opens ${m[2]} ${m[1] === 'tomorrow' ? 'tomorrow' : m[1]}`;
    return cap ? t.charAt(0).toUpperCase() + t.slice(1) : t;
  }
  function buildingsCard() {
    const now = new Date();
    // rank: 0 open, 1 open by keycard only (still open for students), 2 closed, 3 no hours to read
    const info = (b) => {
      let f = null;
      try { f = facilityStatus(b, now); } catch (e) { /* hours unreadable: "Hours vary" */ }
      return { b, f, rank: !f ? 3 : !f.open ? 2 : f.keycard ? 1 : 0 };
    };
    const KEYCARD_TAG = '<span class="ux-badge is-info is-plain is-tag" title="Keycard required">Keycard</span>';
    const row = ({ b, f, rank }) => {
      const { day, min } = easternNow(now);
      const restricted = b.name === 'Pew Fine Arts Center' && day === 0 && min >= hm(13, 30) && min < hm(16, 30);
      // Open is the normal state and gets no badge; only keycard-only, closed and unknown are marked.
      const badge = rank === 0 ? '' : rank === 1 ? KEYCARD_TAG
        : f ? '<span class="ux-badge is-plain">Closed</span>' : '<span class="ux-badge is-plain">Hours vary</span>';
      const subs = [];
      if (rank === 1) {
        subs.push(`${restricted ? 'Music students only. ' : ''}Keycard required, ${bldPhrase(f.text, false)}`);
        if (f.pub) subs.push(`Public: ${bldPhrase(f.pub.text, false)}`);
      } else if (f) {
        if (f.pub) subs.push(bldPhrase(f.pub.text));
        if (f.card) subs.push(`Keycard: ${bldPhrase(f.card.text, false)}`);
      }
      const sub = subs.map((t) => `<div class="ux-row-sub">${esc(t)}</div>`).join('')
        + (f ? '' : `<div class="ux-row-sub"><a class="ux-link" href="${esc(b.url)}" target="_blank" rel="noopener">Check hours</a></div>`)
        + (b.accessNote ? `<div class="ux-row-sub">${esc(b.accessNote)}</div>` : '');
      const res = b.reserve ? `<div class="ux-row-end"><a class="ux-link" href="${esc(b.reserve)}" target="_blank" rel="noopener" aria-label="Reserve a room in ${esc(b.name)}">Reserve a room</a></div>` : '';
      return `<div class="ux-row is-flat"><div class="ux-row-main"><a class="ux-row-title" href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.name)}</a>${badge ? ` ${badge}` : ''}${sub}</div>${res}</div>`;
    };
    const all = BUILDINGS.map(info);
    const openCount = all.filter(x => x.rank <= 1).length; // keycard-only counts as open
    const byOpen = (list) => list.map((x, i) => [x, i]).sort((p, q) => p[0].rank - q[0].rank || p[1] - q[1]).map(p => p[0]);
    const TOP = ['Buhl Library', 'Staley Hall of Arts and Letters (SHAL)', 'STEM Hall'];
    const top = all.filter(x => TOP.includes(x.b.name)), rest = all.filter(x => !TOP.includes(x.b.name));
    const more = ['Academic', 'Administrative', 'Athletic', 'Dining'].map(group => {
      const items = byOpen(rest.filter(x => x.b.group === group));
      const n = items.filter(x => x.rank <= 1).length;
      return `<h4 class="me-group">${group} <span>${n} of ${items.length} open</span></h4><div class="ux-list">${items.map(row).join('')}</div>`;
    }).join('');
    return kcard('Buildings', { aside: `<a class="ux-link" href="${FAC_URL}" target="_blank" rel="noopener">All hours</a>`, state: 'ready',
      body: `<div class="ux-list">${top.map(row).join('')}</div>
        <details class="ux-more"><summary>All campus facility hours (${BUILDINGS.length}) &middot; ${openCount} open now</summary><div><p class="ux-note">Open places are listed first in each group.</p>${more}</div></details>
        <p class="ux-note">Breaks and athletic events may change access.</p>` });
  }

  // ---- stats row: what changes during a day (next class, dining, chapel, library). Term-long numbers
  // (degree, credits) live in the Degree section below; money lives in CashNet, not here. ----
  const statHTML = (o) => {
    const tag = o.href ? 'a' : 'div';
    return `<${tag} class="ux-stat${o.tone ? ' is-' + o.tone : ''}"${o.href ? ` href="${esc(o.href)}"${o.external ? ' target="_blank" rel="noopener"' : ''}` : ''} data-gccx-state="${o.state}">
      <div class="ux-stat-label">${esc(o.label)}</div>
      <div class="ux-stat-value">${o.value}${o.small ? `<small> ${esc(o.small)}</small>` : ''}</div>
      ${o.meter != null ? `<div class="ux-meter"><i style="width:${Math.max(0, Math.min(100, o.meter))}%"></i></div>` : ''}
      ${o.note ? `<div class="ux-stat-note">${esc(o.note)}</div>` : ''}</${tag}>`;
  };

  // The class in session, else the next one today, else the first one on the next day that has classes.
  function nextClass(now) {
    const s = state.schedule;
    if (!s || !s.courses.length) return null;
    const mins = now.getHours() * 60 + now.getMinutes();
    const today = classesOn(now);
    const live = today.find((x) => x.m.start <= mins && x.m.end > mins);
    if (live) return { ...live, kind: 'now', left: live.m.end - mins };
    const next = today.find((x) => x.m.start > mins);
    if (next) return { ...next, kind: 'today', wait: next.m.start - mins };
    for (let i = 1; i <= 7; i++) {
      const d = new Date(now); d.setDate(d.getDate() + i);
      const l = classesOn(d);
      if (l.length) return { ...l[0], kind: 'later', day: i === 1 ? 'tomorrow' : d.toLocaleDateString(undefined, { weekday: 'long' }) };
    }
    return null;
  }

  function statsHTML(now) {
    const tiles = [];
    // a source that could not be loaded and has no saved copy: say so instead of leaving it out
    const failed = (key, label, href) => tiles.push(statHTML({ label, href, state: cards[key].state, value: '&ndash;', note: "Couldn't load" }));

    const nc = nextClass(now);
    if (nc) {
      const where = [nc.c.title, nc.m.room].filter(Boolean).join(' · ');
      if (nc.kind === 'now') tiles.push(statHTML({ label: 'In class now', href: SCHEDULE_URL, state: cards.schedule.state, value: esc(X.fmtTime(nc.m.end)), small: `ends, ${dur(nc.left)} left`, note: where }));
      else tiles.push(statHTML({ label: 'Next class', href: SCHEDULE_URL, state: cards.schedule.state, value: esc(X.fmtTime(nc.m.start)), small: nc.kind === 'today' ? `in ${dur(nc.wait)}` : nc.day, note: where }));
    } else if (cards.schedule.state === 'error') failed('schedule', 'Next class', SCHEDULE_URL);

    const m = state.menu;
    if (m) {
      const hall = settings.hall === 'map-cafe' ? 'MAP' : 'Hicks';
      if (m.closed) tiles.push(statHTML({ label: `Dining · ${hall}`, state: cards.menu.state, value: 'Closed', note: m.message || 'Closed right now' }));
      else if (m.meal) tiles.push(statHTML({ label: `Dining · ${hall}`, state: cards.menu.state, value: esc(m.meal), small: m.later ? 'later today' : m.until ? `until ${m.until}` : '', note: m.later ? 'Not serving right now' : 'Serving now' }));
    }

    const ch = state.chapel;
    if (ch && ch.required != null) {
      const done = (ch.attended || 0) + (ch.special || 0);
      const need = (ch.required || 0) + (ch.rollover || 0);
      const rem = ch.remaining ?? Math.max(0, need - done);
      tiles.push(statHTML({ label: 'Chapel', href: CHAPEL_URL, state: cards.chapel.state, value: esc(done), small: `of ${need}`,
        meter: need ? Math.min(100, Math.round((done / need) * 100)) : 100, tone: rem > 0 ? '' : 'ok',
        note: rem > 0 ? `${rem} more this semester` : 'Complete for this semester' }));
    } else if (cards.chapel.state === 'error') failed('chapel', 'Chapel', CHAPEL_URL);

    const lib = BUILDINGS.find((b) => /library/i.test(b.name));
    if (lib) {
      let f = null;
      try { f = facilityStatus(lib, now); } catch (e) { /* hours unreadable: no tile */ }
      // open: "Open until 5 PM" (keycard-only hours say so on the note line). Closed: the reopening time (and keycard access, if any)
      // goes on the note line so it never wraps beside the figure.
      if (f) tiles.push(statHTML({ label: 'Library', href: lib.url, external: true, state: 'ready', tone: f.open ? 'ok' : '', value: f.open ? 'Open' : 'Closed', small: f.open ? bldPhrase(f.text, false) : '',
        note: f.open ? (f.keycard ? 'Buhl Library · keycard required' : 'Buhl Library')
          : [bldPhrase(f.text), f.card && f.pub ? `keycard access ${bldPhrase(f.card.text, false)}` : ''].filter(Boolean).join(' · ') }));
    }

    if (!tiles.length) return st('schedule', 'menu', 'chapel') === 'loading' ? '<p class="ux-state" data-kind="loading">Loading your day…</p>' : '';
    return `<div class="ux-stats">${tiles.join('')}</div>${staleNote('schedule', 'chapel')}`;
  }

  function diningCard(now) {
    const m = state.menu;
    const halls = [['hicks-cafe', 'Hicks'], ['map-cafe', 'MAP']];
    const seg = `<div class="ux-seg" role="group" aria-label="Dining hall">${halls.map(([slug, label]) => `<button type="button" data-hall="${slug}" aria-pressed="${settings.hall === slug}">${label}</button>`).join('')}</div>`;
    const wrap = (stateName, sub, body) => kcard('Dining', { aside: seg, state: stateName, sub, body });
    if (!m) return cards.menu.state === 'error' ? wrap('error', '', `<p class="ux-state" data-kind="error" role="alert">Couldn't load the menu. Try Refresh below.</p>`) : '';
    let body;
    if (m.closed) body = `<p class="ux-state" data-kind="empty">${esc(m.message || 'Closed right now.')}</p>`;
    else if (!m.stations || !m.stations.length) body = `<p class="ux-state" data-kind="empty">No menu posted.</p>`;
    else body = `<div class="me-stations">${m.stations.slice(0, 6).map((s) => `<div><div class="ux-row-title">${esc(s.name)}</div><div class="ux-row-sub">${s.items.slice(0, 5).map(esc).join(', ')}</div></div>`).join('')}</div>`;
    const sub = m.meal ? `${esc(m.meal)}${m.until ? ' until ' + esc(m.until) : ''}${m.later ? ', later today' : ''}` : '';
    const phone = `<div class="ux-card-foot"><a class="ux-link" href="https://plate.mccants.link" target="_blank" rel="noopener noreferrer">Check the menu on your phone</a></div>`;
    return wrap(cards.menu.state, sub, body + phone);
  }

  // ---------------- search palette (Ctrl/Cmd+K or /) ----------------
  let navIndex = null;
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  // Set the moment you click to another page, so background reading stops and your page goes first.
  let leaving = false;
  addEventListener('beforeunload', () => { leaving = true; });
  addEventListener('pagehide', () => { leaving = true; });
  addEventListener('pageshow', () => { leaving = false; }); // back button can restore this page
  addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('a[href]')) leaving = true; }, true); // a link press comes just before the click
  async function buildIndex() {
    if (navIndex) return navIndex;
    const base = X.parseNav(document, location.href);
    const extra = await cached('nav', async () => {
      const tabs = [...document.querySelectorAll('#main-nav > li > a')].map((a) => ({ href: a.href, label: a.textContent.trim() }));
      // Tabs read so far are kept under 'navDraft', so the next page carries on from there.
      const user = currentUserKey();
      const draft = await store.get('navDraft');
      const resume = draft && draft.user === user && Date.now() - draft.ts < TTL.nav && draft.total === tabs.length;
      const all = resume ? draft.all : [];
      for (let i = resume ? draft.next : 0; i < tabs.length; i++) { // one tab at a time, not all 11 at once
        if (leaving) throw new Error('left the page; progress saved'); // don't save a half list of tabs as the index
        const t = tabs[i];
        try {
          const d = await getDoc(t.href);
          d.querySelectorAll('#this-context-pages a, #contextPages a').forEach((a) => {
            const raw = a.getAttribute('href');
            const label = X.clean(a.textContent);
            const href = raw && label && !raw.startsWith('#') ? X.safeUrl(raw, 'nav', location.origin) : null; // http(s) only
            if (href) all.push({ label, href, group: t.label });
          });
        } catch (e) { if (leaving) throw e; /* skip tab */ }
        await store.set('navDraft', { ts: resume ? draft.ts : Date.now(), user, total: tabs.length, next: i + 1, all });
        await pause(250);
      }
      await store.set('navDraft', null);
      return all;
    });
    const seen = new Set();
    navIndex = [...base, ...(extra || [])].filter((l) => {
      const k = l.label.toLowerCase() + '|' + l.href.replace(/[#].*$/, '');
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    return navIndex;
  }

  // ---- content index: visible text of each page, built quietly in the background ----
  const PAGE_MAX = 120, PAGE_TEXT = 1500, PAGE_BYTES = 250000;
  const pageKey = (href) => String(href).replace(/#.*$/, '');
  const idxState = { running: false, done: 0, total: 0 };
  let pageMap = new Map(); // page key -> text
  let pagePromise = null;
  function pageText(doc, max) {
    const el = doc.querySelector('#portlets');
    if (!el) return '';
    const c = el.cloneNode(true);
    c.querySelectorAll('script, style, noscript, template, select').forEach((n) => n.remove());
    return (c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  // Saved progress lives under 'pageIndexDraft' so clicking to another page resumes instead of starting over.
  // Pages are read one at a time, and reading stops as soon as you click a link, so your page never waits in line.
  async function crawlPages(nav) {
    const seen = new Set();
    const list = [];
    for (const l of nav) {
      // fetched in the background as the student: same-origin /ICS/ pages only, nothing that acts (GCCX.safeUrl)
      const k = X.safeUrl(l.href, 'crawl');
      if (!k || seen.has(k)) continue;
      seen.add(k);
      list.push({ title: l.label, href: k, group: l.group || '' });
      if (list.length >= PAGE_MAX) break;
    }
    const user = currentUserKey();
    const draft = await store.get('pageIndexDraft');
    const resume = draft && draft.user === user && Date.now() - draft.ts < TTL.pageIndex && draft.total === list.length;
    let next = resume ? draft.next : 0;
    const out = resume ? draft.out : [];
    let bytes = resume ? draft.bytes : 0;
    idxState.running = true; idxState.done = next; idxState.total = list.length;
    refreshPalette();
    while (next < list.length) {
      if (leaving) throw new Error('left the page; progress saved'); // nothing new starts once you click away
      const it = list[next];
      try {
        if (bytes < PAGE_BYTES) {
          const text = pageText(await getDoc(it.href), PAGE_TEXT);
          if (text) { out.push({ ...it, text }); bytes += text.length + it.title.length + it.href.length; }
        }
      } catch (e) { if (leaving) throw e; /* skip page */ }
      next++;
      idxState.done = next;
      await store.set('pageIndexDraft', { ts: resume ? draft.ts : Date.now(), user, total: list.length, next, out, bytes });
      refreshPalette();
      await pause(250); // a short breather so myGCC is free if you click
    }
    await store.set('pageIndexDraft', null);
    return out.length ? out : null;
  }
  function ensurePageIndex() {
    if (!pagePromise) {
      pagePromise = (async () => {
        const nav = await buildIndex();
        const data = (await cached('pageIndex', () => crawlPages(nav))) || [];
        pageMap = new Map(data.map((p) => [pageKey(p.href), p.text]));
        idxState.running = false;
        refreshPalette(true);
        return data;
      })();
    }
    return pagePromise;
  }
  function refreshPalette(redraw) {
    const p = document.getElementById('gccx-palette');
    if (!p || !p._hint) return;
    p._hint();
    if (redraw) p._draw();
  }

  // ---- ranking ----
  const STOP = new Set('a an the to of for and or in on at is are was be i my me we do does did how can what where when who why which should it this that with about'.split(' '));
  function tokenize(q) {
    const all = String(q).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    const keep = all.filter((t) => !STOP.has(t) && t.length > 1);
    return [...new Set(keep.length ? keep : all)];
  }
  function countIn(hay, t, cap) {
    let n = 0, i = hay.indexOf(t);
    while (i >= 0 && n < cap) { n++; i = hay.indexOf(t, i + t.length); }
    return n;
  }
  // item: {label, group, text}. Title matches beat body matches; matching every word beats matching some.
  function score(item, q) {
    if (!q) return 1;
    const toks = tokenize(q);
    if (!toks.length) return 0;
    const l = item.label.toLowerCase(), g = (item.group || '').toLowerCase(), body = (item.text || '').toLowerCase();
    let s = 0, hit = 0;
    if (l.startsWith(q)) s += 40; else if (l.includes(q)) s += 20;
    for (const t of toks) {
      let w = l.startsWith(t) || l.includes(' ' + t) ? 12 : l.includes(t) ? 8 : g.includes(t) ? 4 : 0;
      const n = body ? countIn(body, t, 5) : 0;
      if (n) w = w ? w + 1 : 3 + n * 0.5;
      if (w) hit++;
      s += w;
    }
    if (hit === toks.length) return s + 100;
    if (hit) return s;
    // typo-tolerant fallback: loose subsequence match on the title
    const c = q.replace(/\s+/g, '');
    if (c.length < 3) return 0;
    let i = 0;
    for (const ch of l) if (ch === c[i]) i++;
    return i === c.length ? 2 : 0;
  }
  function entries() {
    return (navIndex || []).map((l) => ({ label: l.label, href: l.href, group: l.group || '', text: pageMap.get(pageKey(l.href)) || '' }));
  }
  function searchEntries(q, limit) {
    const best = new Map();
    for (const it of entries()) {
      const s = score(it, q);
      const k = pageKey(it.href);
      if (s > 0 && (!best.has(k) || best.get(k).s < s)) best.set(k, { it, s });
    }
    return [...best.values()].sort((a, b) => b.s - a.s).slice(0, limit);
  }
  function markHTML(text, toks) {
    const alt = toks.slice().sort((a, b) => b.length - a.length).map((t) => t.replace(/[^a-z0-9]/g, '')).filter(Boolean).join('|');
    if (!alt) return esc(text);
    return text.split(new RegExp('(' + alt + ')', 'gi')).map((part, i) => (i % 2 ? `<mark>${esc(part)}</mark>` : esc(part))).join('');
  }
  // a short window of the page text around the first matching word
  function snippetAround(text, toks, len) {
    if (!text) return { s: '', hit: false };
    const low = text.toLowerCase();
    let at = -1;
    for (const t of toks) { const i = low.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
    if (at < 0) return { s: text.slice(0, len), hit: false };
    const start = Math.max(0, at - Math.round(len / 3));
    let s = text.slice(start, start + len);
    if (start > 0) s = '…' + s.replace(/^\S+\s/, '');
    if (start + len < text.length) s += '…';
    return { s, hit: true };
  }
  const snippetHTML = (text, toks) => {
    const r = snippetAround(text, toks, 120);
    return r.hit && toks.length ? markHTML(r.s, toks) : '';
  };

  // ---- Ask AI ----
  const looksLikeQuestion = (q) => /\?\s*$/.test(q) || /^(how|where|when|what|who|can|do|does|is|why)\b/i.test(q.trim());
  const wordCount = (q) => q.trim().split(/\s+/).filter(Boolean).length;
  const askStatus = () => new Promise((r) => { try { chrome.runtime.sendMessage({ type: 'ai-status' }, (x) => r(chrome.runtime.lastError ? null : x)); } catch (e) { r(null); } });
  const askChat = (payload) => new Promise((r) => { try { chrome.runtime.sendMessage({ type: 'ai-chat', ...payload }, (x) => r(chrome.runtime.lastError ? { error: chrome.runtime.lastError.message } : x)); } catch (e) { r({ error: 'The extension was reloaded. Refresh this page.' }); } });
  const ASK_TOOLS = [
    {
      name: 'search_pages',
      description: 'Search the text of myGCC pages (titles and page content). Returns up to 8 pages with title, url and a snippet of matching text. Use plain keywords, for example "transcript" or "chapel excuse".',
      parameters: { type: 'object', properties: { query: { type: 'string', description: 'Keywords to look for' } }, required: ['query'], additionalProperties: false },
    },
    {
      name: 'read_page',
      description: 'Read one myGCC page by URL (use a url returned by search_pages or by an earlier read_page). Returns the page text and up to 30 links found on it.',
      parameters: { type: 'object', properties: { url: { type: 'string', description: 'Full my.gcc.edu URL' } }, required: ['url'], additionalProperties: false },
    },
  ];
  const ASK_SYSTEM = `You answer a Grove City College student's question about myGCC, the college's student portal.
Use your tools: search_pages to find relevant pages, then read_page on the one or two most relevant ones. Don't answer facts from memory.
Answer in one to four short plain sentences. Then list the one to three most useful pages, each on its own line in exactly this form, with no bullets or markdown:
Link: Page title | https://full-url
For "how do I" and "where is" questions you can't answer fully, don't refuse: give what you know and link the closest helpful page. Only if nothing relevant exists, say so plainly and name the office most likely to help. Never invent URLs, deadlines, dates or policies. Only link pages you saw in tool results or the known resources below.

Known resources (official; you may link these without searching, but read_page can't open them):
- Major and program requirements, status sheets (a checklist for every major, by the year the student entered): https://www.gcc.edu/Utility/Offices/Registrar/Degree-Requirements . Use for "major requirements", "what classes do I need for X", "status sheet", minors, AP/CLEP/IB credit. Also mention the student's own Degree Progress in myGCC and their advisor.
- List of all majors and departments: https://www.gcc.edu/Home/Academics/Majors-Departments
- College Catalog (official course descriptions, degree programs, academic policies): https://www.gcc.edu/Home/Academics/Majors-Departments/College-Catalog . Use for course descriptions, prerequisites, graduation rules, policies.
- Registrar office: https://www.gcc.edu/Utility/Offices/Registrar
- The Crimson Student Handbook (student life policies: conduct, dress code, residence life, alcohol and drugs, health and wellness, student employment, SGA): https://www.gcc.edu/thecrimson . The 2025-26 PDF is https://www.gcc.edu/Portals/0/Crimson_2025-26.pdf . Use for conduct, dress, visitation, residence and student-life rules. read_page can't open it, so point students to the right section and link it.
- Academic advising: https://www.gcc.edu/Home/Academics/Academic-Resource-Center/Academic-Advising`;
  // curated links the model may cite even though they are not myGCC pages (anything else off-site is dropped)
  const ASK_KNOWN = new Set([
    'https://www.gcc.edu/utility/offices/registrar/degree-requirements',
    'https://www.gcc.edu/home/academics/majors-departments',
    'https://www.gcc.edu/home/academics/majors-departments/college-catalog',
    'https://www.gcc.edu/utility/offices/registrar',
    'https://www.gcc.edu/thecrimson',
    'https://www.gcc.edu/portals/0/crimson_2025-26.pdf',
    'https://www.gcc.edu/home/academics/academic-resource-center/academic-advising',
  ]);
  const ASK_STEPS = 10;
  const FINAL_NOTE = '\n\nYou have used all your lookups. Answer now with what you found, in the required format, even if it is incomplete. Say what is missing and link the closest page.';
  let askSeq = 0, askRun = null;
  async function searchPagesTool(query) {
    await ensurePageIndex();
    const toks = tokenize(query);
    // Page text goes to the AI service only for pages read_page may open: never financial or GPA pages
    // (README, Privacy). Other matches keep their title and url so the answer can still link them.
    const sendable = (href) => !!X.safeUrl(href, 'ai', { has: () => true });
    return searchEntries(String(query || '').toLowerCase().trim(), 8).map(({ it }) => (sendable(it.href)
      ? { title: it.label, url: pageKey(it.href), snippet: snippetAround(it.text, toks, 400).s }
      : { title: it.label, url: pageKey(it.href), snippet: '', note: 'read_page cannot open this page; link it for the student instead' }));
  }
  // The model picks this URL, and it reads page text other people wrote (prompt injection), so the
  // URL must pass GCCX.safeUrl in 'ai' mode: a page this run has already seen, never one that acts
  // (sign out, delete, register...) or holds money or GPA. The refusal does not say which rule hit.
  async function readPageTool(url, seenUrls) {
    const href = X.safeUrl(url, 'ai', seenUrls);
    if (!href) throw new Error('That page is not allowed. Use a url from search_pages or from the links of a page you already read, or link it for the student instead.');
    const u = new URL(href);
    const doc = await getDoc(u.href);
    if (!doc.querySelector('#portlets')) throw new Error('That page has no readable content (it may need a form submitted or a new sign-in). Try another page.');
    const links = [], seen = new Set();
    doc.querySelectorAll('#portlets a[href]').forEach((a) => {
      const h = a.getAttribute('href'), t = X.clean(a.textContent);
      if (links.length >= 30 || !h || !t || /^(#|javascript:|mailto:)/i.test(h)) return;
      let abs; try { abs = new URL(h, u.href).href; } catch (e) { return; }
      if (seen.has(abs)) return;
      seen.add(abs);
      links.push({ text: t.slice(0, 120), href: abs });
    });
    return { url: pageKey(u.href), text: pageText(doc, 6000) || '(no readable text on this page)', links };
  }
  function parseAnswer(text, seen) {
    const links = [], lines = [];
    for (const raw of String(text || '').split('\n')) {
      const line = raw.trim();
      const m = line.match(/^Link:\s*(.+?)\s*\|\s*(\S+)\s*$/i);
      if (!m) { lines.push(line.replace(/^[#>*\-\s]+/, '').replace(/\*\*/g, '')); continue; }
      try {
        const u = new URL(m[2], location.origin);
        const known = ASK_KNOWN.has(pageKey(u.href).toLowerCase().replace(/\/+$/, ''));
        // same-site links must also pass the deny-list (no sign-out / delete / drop... links offered to click)
        if (((u.origin === location.origin && seen.has(pageKey(u.href)) && X.safeUrl(u.href, 'crawl')) || known) && !links.some((l) => pageKey(l.href) === pageKey(u.href)) && links.length < 3) links.push({ title: m[1].replace(/\*\*/g, ''), href: u.href });
      } catch (e) { /* drop bad link */ }
    }
    return { text: lines.join('\n').replace(/\n{2,}/g, '\n').trim(), links };
  }
  async function runAsk(run) {
    const alive = () => askSeq === run.id;
    // Stop pressed (state stopping) or the question was replaced or closed: end at the next check
    const halted = () => !alive() || run.m.state === 'stopping';
    const end = (event, data) => { if (run.m.can(event)) run.m.send(event, data); if (alive()) document.getElementById('gccx-palette')?._draw(); };
    const update = () => { if (alive()) document.getElementById('gccx-palette')?._draw(); };
    const step = (t) => { run.steps.push(t); X.log('info', 'ask', t); update(); };
    const seenUrls = new Set((navIndex || []).map((l) => pageKey(l.href)));
    const messages = [{ role: 'user', text: run.q }];
    X.log('info', 'ask', 'Question: ' + run.q);
    try {
      for (let turn = 0; turn < ASK_STEPS; turn++) {
        const last = turn === ASK_STEPS - 1; // final turn: no tools, answer with what we have
        const r = await askChat({
          src: 'ask', system: last ? ASK_SYSTEM + FINAL_NOTE : ASK_SYSTEM,
          tools: ASK_TOOLS, messages, noTools: last,
        });
        if (halted()) return end('STOPPED');
        if (!r || r.error) { run.error = X.aiErrorText(r); X.log('error', 'ask', run.error, r); break; }
        const out = r.ok;
        if (out.stop === 'refusal') { run.error = 'The AI service declined to answer this question. Try rephrasing it.'; break; }
        if (out.stop === 'max') { run.error = 'The AI answer was cut off before it finished. Try a shorter or simpler question.'; break; }
        if (out.stop !== 'tool' || !out.toolCalls.length) {
          const a = parseAnswer(out.text, seenUrls);
          run.text = a.text || 'I could not find an answer in myGCC.';
          run.links = a.links;
          X.log('info', 'ask', 'Answer', { text: run.text, links: run.links });
          break;
        }
        if (last) { run.error = 'The AI kept searching and never gave an answer. Try a more specific question.'; break; }
        messages.push({ role: 'assistant', native: out.native });
        const results = [];
        for (const call of out.toolCalls) {
          if (halted()) return end('STOPPED'); // do not read another page after Stop
          let content, isError = false;
          try {
            const a = call.input || {};
            if (a.__invalid !== undefined) throw new Error('Arguments were not valid JSON.');
            if (call.name === 'search_pages') {
              if (typeof a.query !== 'string' || !a.query.trim()) throw new Error('query is required');
              step(`Searching “${a.query.trim()}”…`);
              const found = await searchPagesTool(a.query);
              found.forEach((f) => seenUrls.add(pageKey(f.url)));
              content = JSON.stringify(found);
            } else if (call.name === 'read_page') {
              if (typeof a.url !== 'string' || !a.url.trim()) throw new Error('url is required');
              const hit = (navIndex || []).find((l) => pageKey(l.href) === pageKey(a.url));
              step(`Reading ${hit ? hit.label : 'page'}…`);
              const page = await readPageTool(a.url, seenUrls);
              seenUrls.add(pageKey(page.url));
              page.links.forEach((l) => seenUrls.add(pageKey(l.href)));
              content = JSON.stringify(page);
            } else throw new Error('Unknown tool ' + call.name);
          } catch (e) { content = String(e.message || e); isError = true; }
          X.log(isError ? 'warn' : 'info', 'ask', `Tool ${call.name} ${isError ? 'failed' : 'result'}`, { input: call.input, result: content });
          results.push({ id: call.id, name: call.name, content, isError });
        }
        messages.push({ role: 'tool', results });
        if (halted()) return end('STOPPED');
      }
      if (!run.text && !run.error) run.error = 'The AI could not finish looking that up. Try rephrasing the question.';
    } catch (e) {
      run.error = 'Something went wrong while asking AI: ' + (e.message || e);
      X.log('error', 'ask', run.error, { stack: e.stack });
    }
    end(run.error ? 'FAIL' : 'FINISH', run.error ? { error: run.error } : undefined);
  }

  function openPalette() {
    let p = document.getElementById('gccx-palette');
    if (!p) {
      p = document.createElement('div');
      p.id = 'gccx-palette';
      p.innerHTML = `<div class="x-box" role="dialog" aria-label="Search myGCC"><input type="text" aria-label="Search myGCC"><div class="x-answer" aria-live="polite" hidden></div><ul role="listbox"></ul><div class="x-hint"></div></div>`;
      document.body.appendChild(p);
      p.addEventListener('mousedown', (e) => { if (e.target === p) closePalette(); });
      const input = p.querySelector('input');
      const hint = p.querySelector('.x-hint');
      const ansBox = p.querySelector('.x-answer');
      const list = p.querySelector('ul[role=listbox]');
      let active = 0, results = [], aiReady = false, aiSetup = 'none', drawSeq = 0, askTimer = 0;
      const startAsk = (raw) => {
        if (!aiReady || !raw) return;
        clearTimeout(askTimer);
        // one state per run: idle | running | stopping | done | error (GCCX.machines.aiRun)
        const run = askRun = { id: ++askSeq, q: raw, steps: [], text: '', links: [], error: '' };
        run.m = X.machine('ask-ai', { initial: 'idle', states: X.machines.aiRun, el: () => (askRun === run ? ansBox : null) });
        run.m.send('START');
        draw();
        runAsk(run);
      };
      // typing a new question or closing the palette: the old run is told to stop and is no longer shown
      const cancelAsk = () => { clearTimeout(askTimer); if (askRun && askRun.m.can('STOP')) askRun.m.send('STOP'); askSeq++; askRun = null; ansBox.dataset.gccxState = 'idle'; };
      ansBox.dataset.gccxState = 'idle';
      // Stop button in the answer box: feedback at once, the run ends at its next check
      ansBox.addEventListener('click', (e) => {
        if (!e.target.closest('[data-ask-stop]') || !askRun || !askRun.m.can('STOP')) return;
        askRun.m.send('STOP');
        askRun.text = 'Stopped.';
        draw();
        input.focus();
      });
      p._hint = () => {
        hint.textContent = (idxState.running ? `Indexing myGCC… (${idxState.done} of ${idxState.total}). ` : '') + '↑ ↓ to move, Enter to open, Esc to close' + (aiReady ? ', Tab to ask AI' : '');
        input.placeholder = aiReady ? 'Search myGCC or ask a question' : 'Search myGCC';
      };
      const draw = async () => {
        const my = ++drawSeq;
        const raw = input.value.trim(), q = raw.toLowerCase();
        await buildIndex();
        if (my !== drawSeq) return;
        const toks = tokenize(q);
        const run = askRun && askRun.q === raw ? askRun : null;
        const rows = [];
        const rs = run ? run.m.state : 'idle';
        if (run && rs === 'done' && run.links.length) run.links.forEach((l) => rows.push({ label: l.title, href: l.href, group: '' }));
        else if (aiReady && wordCount(raw) >= 3 && (!run || rs === 'error')) rows.push({ ask: true, label: `Ask AI: “${raw}”`, href: '#', group: 'Tab' });
        if (q) searchEntries(q, 20).forEach(({ it }) => rows.push({ ...it, snip: snippetHTML(it.text, toks) }));
        else entries().slice(0, 40).forEach((it) => rows.push(it));
        if (q) rows.push({ label: `Search all of myGCC for “${raw}”`, href: '#', group: '', siteSearch: raw });
        results = rows;
        active = Math.min(active, Math.max(0, results.length - 1));
        if (run) {
          const latest = run.steps[run.steps.length - 1] || 'Thinking…';
          ansBox.innerHTML = rs === 'error' ? `<p class="x-err">${esc(run.error)}</p>`
            : rs === 'done' ? (run.text || 'Stopped.').split('\n').map((l) => `<p>${esc(l)}</p>`).join('')
            : rs === 'stopping' ? X.pulseHTML('Stopping after this step…', esc)
            : X.pulseHTML(latest, esc) + '<button type="button" class="x-ask-stop" data-ask-stop>Stop</button>';
          ansBox.dataset.gccxState = rs;
        } else ansBox.innerHTML = '';
        ansBox.hidden = !run;
        const note = !aiReady && looksLikeQuestion(raw) ? `<li class="x-note">${esc(X.aiSetupText(aiSetup) || 'Add an AI key from the toolbar icon to ask questions')}</li>` : '';
        list.innerHTML = results.map((r, i) => `<li class="${i === active ? 'is-active' : ''}${r.ask ? ' x-ask' : ''}" role="option" data-i="${i}"><a href="${esc(r.href)}"><b class="x-t">${esc(r.label)}</b><span class="x-g">${esc(r.group || '')}</span>${r.snip ? `<em class="x-s">${r.snip}</em>` : ''}</a></li>`).join('') + note || `<li><a>Nothing matches</a></li>`;
        list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
      };
      input.addEventListener('input', () => {
        active = 0;
        cancelAsk();
        draw();
        const raw = input.value.trim();
        if (aiReady && wordCount(raw) >= 3 && looksLikeQuestion(raw)) askTimer = setTimeout(() => { if (input.value.trim() === raw) startAsk(raw); }, 900);
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { active = Math.min(active + 1, results.length - 1); draw(); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); draw(); e.preventDefault(); }
        else if (e.key === 'Tab' && aiReady && input.value.trim()) { e.preventDefault(); startAsk(input.value.trim()); }
        else if (e.key === 'Enter' && results[active]) { go(results[active]); }
        else if (e.key === 'Escape') closePalette();
      });
      list.addEventListener('click', (e) => {
        const li = e.target.closest('li[data-i]');
        const r = li && results[+li.dataset.i];
        if (r && (r.siteSearch || r.ask)) { e.preventDefault(); go(r); }
      });
      const go = (r) => {
        if (r.ask) { startAsk(input.value.trim()); input.focus(); return; }
        if (!r.siteSearch) { X.go(r.href); return; }
        const box = document.getElementById('siteNavBar_searchBox_tbSearch');
        const btn = document.getElementById('siteNavBar_searchBox_lbSearch');
        if (box && btn) {
          box.value = r.siteSearch;
          // The search button is a javascript:__doPostBack link, which does not run from a content script:
          // fill the form's two postback fields and submit it, as postBack() in academics.js does.
          const m = /__doPostBack\('([^']*)'\s*,\s*'([^']*)'\)/.exec(btn.getAttribute('href') || '');
          const form = box.form || document.forms[0];
          if (m && form) {
            const field = (name) => form.elements[name] || form.appendChild(Object.assign(document.createElement('input'), { type: 'hidden', name }));
            field('__EVENTTARGET').value = m[1];
            field('__EVENTARGUMENT').value = m[2];
            closePalette();
            HTMLFormElement.prototype.submit.call(form);
          } else {
            closePalette();
            btn.click();
          }
        }
      };
      p._draw = draw;
      p._cancel = cancelAsk;
      p._setReady = (v, state) => { aiReady = v; aiSetup = state || (v ? 'ready' : 'none'); p._hint(); };
    }
    p.classList.add('is-open');
    const input = p.querySelector('input');
    input.value = '';
    p._cancel();
    p._hint();
    p._draw();
    askStatus().then((r) => { p._setReady(!!(r && r.ready), r && r.state); p._draw(); });
    ensurePageIndex();
    setTimeout(() => input.focus(), 0);
  }
  function closePalette() {
    const p = document.getElementById('gccx-palette');
    if (!p) return;
    p._cancel();
    p.classList.remove('is-open');
  }

  document.addEventListener('keydown', (e) => {
    if (!settings.enabled) return;
    const typing = /^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable;
    if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) {
      e.preventDefault();
      openPalette();
    }
  }, true);

  function addSearchButton() {
    if (document.getElementById('gccx-search-btn') || !document.body.classList.contains('logged-in')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.id = 'gccx-search-btn';
    b.innerHTML = `Search myGCC<kbd>${/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl'} K</kbd>`;
    b.addEventListener('click', openPalette);
    document.body.appendChild(b);
  }

  // ---------------- boot ----------------
  // Developer auto-reload heartbeat (does nothing in the Web Store build)
  function devPing() {
    try {
      chrome.runtime.sendMessage({ type: 'dev-ping' }, (r) => {
        if (chrome.runtime.lastError || !r || !r.dev) return;
        if (!window.__gccxDevPing) window.__gccxDevPing = setInterval(devPing, 20000);
      });
    } catch (e) { /* extension reloading */ }
  }

  function boot() {
    devPing();
    if (!settings.enabled) return;
    addSearchButton();
    scrapeCurrentPage();
    initDashboard(false);
    scheduleIndex();
  }
  // Build the search index quietly after install / when the cache has expired (no-op when cached).
  // Only once the student has stayed on a page for a while: myGCC handles one request per student
  // at a time, so a read still running when they click makes their next page wait for it.
  const INDEX_AFTER = 15000;
  function scheduleIndex() {
    if (!document.body.classList.contains('logged-in')) return;
    const go = () => { if (settings.enabled && !leaving) ensurePageIndex().catch((e) => X.log('error', 'content', 'Page index failed: ' + (e.message || e))); };
    setTimeout(() => (window.requestIdleCallback ? requestIdleCallback(go, { timeout: 15000 }) : go()), INDEX_AFTER);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
})();
