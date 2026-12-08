// aBetterMyGCC — parsers. Pure functions over Documents/strings so they work for any
// signed-in user; nothing here is specific to one person.
(function (root) {
  'use strict';

  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

  // After the extension reloads or updates, scripts already on the page are orphaned:
  // chrome.runtime/storage throw "Extension context invalidated". Check before calling.
  const alive = () => { try { return !!(root.chrome && chrome.runtime && chrome.runtime.id); } catch (e) { return false; } };
  if (typeof window !== 'undefined') {
    window.addEventListener('unhandledrejection', (e) => {
      const m = String((e.reason && e.reason.message) || e.reason || '');
      if (!alive() || /Extension context invalidated/i.test(m)) e.preventDefault();
    });
  }

  // ---------- generic table helpers ----------
  function headerCells(table) {
    const head = table.tHead ? table.tHead.rows[0] : table.querySelector('tr');
    return head ? [...head.cells].map((c) => clean(c.textContent).toLowerCase()) : [];
  }
  function findTable(doc, ...needles) {
    // innermost tables only: JICS pages nest layout tables
    return [...doc.querySelectorAll('table')].filter((t) => !t.querySelector('table')).find((t) => {
      const h = headerCells(t).join('|');
      return needles.every((n) => h.includes(n));
    });
  }
  function bodyRows(table) {
    const rows = table.tBodies.length ? [...table.tBodies].flatMap((b) => [...b.rows]) : [...table.rows].slice(1);
    return rows.filter((r) => !r.querySelector('th') && r.cells.length > 1);
  }
  // cell text keeping <br>/<li> boundaries as newlines
  function cellLines(cell) {
    const c = cell.cloneNode(true);
    c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
    c.querySelectorAll('li').forEach((li) => li.append('\n'));
    return c.textContent.split('\n').map(clean).filter(Boolean);
  }

  // ---------- times ----------
  // "10:00" + "AM" -> minutes since midnight
  function toMin(t, mer) {
    const m = /(\d{1,2}):(\d{2})/.exec(t);
    if (!m) return null;
    let h = +m[1] % 12;
    if (/p/i.test(mer)) h += 12;
    return h * 60 + +m[2];
  }
  // Handles JICS quirks: "10:00 - 10:50 AM", "2:00 PM - 2:50", "11:00 AM - 12:15 PM"
  function parseRange(str) {
    const m = /(\d{1,2}:\d{2})\s*([AP]M)?\s*-\s*(\d{1,2}:\d{2})\s*([AP]M)?/i.exec(str);
    if (!m) return null;
    let [, s, sm, e, em] = m;
    if (!sm && !em) {
      // No AM/PM at all ("11:00 - 12:15"): classes run 7 AM to 10 PM, so
      // 7-11 is morning and 12-6 is afternoon.
      const h = +s.split(':')[0];
      sm = h >= 7 && h <= 11 ? 'AM' : 'PM';
    }
    if (!sm) {
      sm = em;
      if (toMin(s, sm) > toMin(e, em)) sm = 'AM';
    }
    if (!em) {
      em = sm;
      if (toMin(e, em) < toMin(s, sm)) em = 'PM';
    }
    return { start: toMin(s, sm), end: toMin(e, em) };
  }
  const DAY_LETTERS = { U: 0, M: 1, T: 2, W: 3, R: 4, F: 5, S: 6 };
  function parseDays(str) {
    const s = (str || '').toUpperCase().replace(/TH/g, 'R').replace(/SU/g, 'U').replace(/SA/g, 'S');
    if (!/^[MTWRFSU]+$/.test(s)) return null;
    return [...s].map((ch) => DAY_LETTERS[ch]);
  }
  function fmtTime(min) {
    const h = Math.floor(min / 60), m = min % 60;
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function parseDate(s) {
    const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s || '');
    return m ? new Date(+m[3], +m[1] - 1, +m[2]) : null;
  }

  // ---------- Student Schedule portlet ----------
  function parseSchedule(doc) {
    const table = findTable(doc, 'course', 'meets');
    if (!table) return null;
    const H = headerCells(table);
    const col = (name) => H.findIndex((h) => h === name || h.startsWith(name));
    const iCode = col('course'), iTitle = col('title'), iCred = col('credits'), iInst = col('course instructors') >= 0 ? col('course instructors') : col('instructor');
    const iMeets = col('meets'), iDates = col('dates'), iRoom = col('room'), iStatus = col('status');
    const termEl = doc.querySelector('select[id*="Term"] option[selected], select option[selected]');
    const caption = [...doc.querySelectorAll('h4, h3, caption, .groupedGrid caption')].map((e) => clean(e.textContent)).find((t) => /semester|term|summer|winter|spring|fall/i.test(t) && t.length < 80);
    const courses = bodyRows(table).map((r) => {
      const cell = (i) => (i >= 0 && r.cells[i] ? r.cells[i] : null);
      const meetLines = cell(iMeets) ? cellLines(cell(iMeets)) : [];
      // one entry per meeting pattern: <li> items if present, else the whole cell
      const roomCell = cell(iRoom);
      const roomLines = !roomCell ? [] : roomCell.querySelector('li') ? [...roomCell.querySelectorAll('li')].map((li) => clean(li.textContent)) : [clean(roomCell.textContent)];
      const meetings = [];
      // Lines alternate "MWF", "10:00 - 10:50 AM" (one pair per meeting pattern)
      for (let k = 0; k < meetLines.length; k++) {
        const days = parseDays(meetLines[k].replace(/\s/g, ''));
        const range = days && meetLines[k + 1] ? parseRange(meetLines[k + 1]) : null;
        if (days && range) {
          meetings.push({ days, ...range, room: prettyRoom(roomLines[meetings.length] || roomLines[0] || '') });
          k++;
        }
      }
      const dates = cell(iDates) ? cellLines(cell(iDates)).join(' ') : '';
      const [d1, d2] = dates.split('-').map(parseDate);
      const link = cell(iCode)?.querySelector('a');
      return {
        code: clean(cell(iCode)?.textContent),
        title: titleCase(clean(cell(iTitle)?.textContent)),
        credits: parseFloat(clean(cell(iCred)?.textContent)) || 0,
        status: clean(cell(iStatus)?.textContent),
        instructor: cell(iInst) ? cellLines(cell(iInst)).join('; ') : '',
        meetings,
        online: !meetings.length,
        room: prettyRoom(roomLines[0] || ''),
        start: d1 ? d1.toISOString() : null,
        end: d2 ? d2.toISOString() : null,
        linkId: link ? link.id : null,
      };
    }).filter((c) => c.code);
    return { term: caption || (termEl ? clean(termEl.textContent) : ''), courses };
  }
  function prettyRoom(s) {
    // "MAIN / STEM / 376" -> "STEM 376"; "MAIN / ONLNE /" -> "Online"
    const parts = s.split('/').map(clean).filter(Boolean);
    if (parts[0] && /^main$/i.test(parts[0])) parts.shift();
    if (/onl/i.test(parts.join(' '))) return 'Online';
    return parts.join(' ');
  }
  const SMALL = new Set(['and', 'of', 'the', 'in', 'to', 'for', 'a', 'an', '&']);
  function titleCase(s) {
    if (!s || s !== s.toUpperCase()) return s;
    return s.toLowerCase().split(' ').map((w, i) => {
      if (/^(i|ii|iii|iv)$/i.test(w)) return w.toUpperCase();
      if (i && SMALL.has(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ');
  }

  // ---------- Degree Progress portlet ----------
  function parseDegree(doc) {
    const table = findTable(doc, 'name', 'status');
    if (!table) return null;
    const reqs = bodyRows(table).map((r) => {
      const name = clean(r.cells[0].textContent);
      const st = clean(r.cells[1].textContent) || (r.cells[1].querySelector('img') ? r.cells[1].querySelector('img').alt || r.cells[1].querySelector('img').title : '');
      return { name, met: /^met$/i.test(clean(st)) || (/met/i.test(st) && !/not/i.test(st)), status: clean(st) };
    }).filter((r) => r.name);
    return reqs.length ? { reqs } : null;
  }

  // ---------- Chapel (custom.gcc.edu frame) ----------
  function parseChapel(doc) {
    const table = findTable(doc, 'required', 'remaining');
    if (!table) return null;
    const H = headerCells(table);
    const rows = bodyRows(table);
    if (!rows.length) return null;
    const r = rows[rows.length - 1];
    const get = (n) => {
      const i = H.indexOf(n);
      return i >= 0 ? parseFloat(clean(r.cells[i]?.textContent)) : null;
    };
    return {
      term: clean(r.cells[H.indexOf('term')]?.textContent),
      required: get('required'),
      rollover: get('rollover'),
      attended: get('attended'),
      special: get('special'),
      remaining: get('remaining'),
    };
  }

  // ---------- Account balances ----------
  function parseBalances(doc) {
    const text = clean((doc.querySelector('#portlets') || doc.body || doc).textContent);
    const out = [];
    const re = /(Accounts Receivable|Financial Aid|[A-Z][A-Za-z ]{2,40}?)\s+\$([\d,]+\.\d{2})\s+(Credit|Due)/g;
    let m;
    while ((m = re.exec(text))) out.push({ label: clean(m[1]), amount: parseFloat(m[2].replace(/,/g, '')), kind: m[3] });
    return out.length ? out : null;
  }

  // ---------- Navigation index for search ----------
  function parseNav(doc, baseHref) {
    const links = [];
    const add = (a, group) => {
      const raw = a.getAttribute('href');
      const label = clean(a.textContent);
      if (!raw || !label || raw.startsWith('#')) return;
      const href = safeUrl(raw, 'nav', baseHref); // http(s) only: drops javascript:, data:, mailto: in any letter case
      if (href) links.push({ label, href, group });
    };
    doc.querySelectorAll('#main-nav > li > a').forEach((a) => add(a, 'Tab'));
    doc.querySelectorAll('#this-context-pages a, #contextPages a, #pagePortlets a').forEach((a) => add(a, 'Page'));
    doc.querySelectorAll('#quick-links-menu a').forEach((a) => add(a, /\/ICS\/Academics\/[A-Z]+\/[A-Z]+_\d/.test(a.getAttribute('href') || '') ? 'Course' : 'Quick link'));
    return links;
  }

  // ---------- user / courses from chrome ----------
  function parseUser(doc) {
    const bar = doc.querySelector('#welcomeBackBar');
    if (!bar || !doc.body.classList.contains('logged-in')) return null;
    const txt = clean(bar.textContent);
    const m = /Welcome back\s+(.+?)\s+My profile/i.exec(txt);
    const full = m ? m[1] : '';
    return { name: full, first: full.split(' ')[0] || '' };
  }
  function parseCourseLinks(doc) {
    return [...doc.querySelectorAll('a[href*="/ICS/Academics/"]')]
      .filter((a) => /\/ICS\/Academics\/[A-Z]+\/[A-Z]+_\d+\/[^/]+\/?$/.test(a.getAttribute('href') || ''))
      .map((a) => ({ label: clean(a.textContent), href: a.href }))
      .filter((v, i, arr) => arr.findIndex((x) => x.href === v.href) === i);
  }

  // ---------- live log (nothing is stored; the background only forwards to an open log page) ----------
  function logSafe(d) {
    if (d === undefined) return undefined;
    try {
      return JSON.parse(JSON.stringify(d, (k, v) => (typeof v === 'string' && v.length > 20000 ? v.slice(0, 20000) + `… [${v.length - 20000} more chars]` : v)));
    } catch (e) { return String(d); }
  }
  // level: info | warn | error | ai ; source: ask | plan | content | background | state | prerender
  function log(level, source, message, data) {
    if (!alive()) return;
    try {
      chrome.runtime.sendMessage({ type: 'log', level, source, message: String(message), data: logSafe(data), ts: Date.now() }, () => { void chrome.runtime.lastError; });
    } catch (e) { /* extension reloading */ }
  }
  // Friendly, specific text for a failed AI call (kind comes from ai.js)
  function aiErrorText(r, what) {
    const raw = (r && r.error) || 'no response';
    // setup is not finished (no key, permission missing, no model): the background's own sentence says which
    if (r && r.state && r.state !== 'ready') return raw;
    switch (r && r.kind) {
      case 'auth': return 'Your AI key was rejected (invalid, expired or out of credit). Check it in the aBetterMyGCC popup.';
      case 'rate': return 'The AI service is rate-limiting this key. Wait a minute and try again.';
      case 'network': return 'Could not reach the AI service. Check your internet connection (or that the browser allowed access to it), then try again.';
      case 'server': return `The AI service had a problem (${raw}). Try again in a moment.`;
      default: return /reload|context invalidated/i.test(raw) ? 'The extension was updated or reloaded. Refresh this page.' : `The AI service rejected the request: ${raw}`;
    }
  }
  // What a page says when AI can't run, from the background's ai-status state (see aiState in background.js)
  function aiSetupText(state) {
    return {
      'needs-permission': 'Chrome\'s permission to reach your AI service is missing. Open aBetterMyGCC Settings, AI, and choose Allow access.',
      'needs-model': 'Your AI key is saved, but no model is chosen yet. Open aBetterMyGCC Settings, AI, and choose Continue setup.',
    }[state] || '';
  }
  // One-line "what the AI is doing now" with a pulsing dot (styles injected once; no css file needed)
  function pulseHTML(text, esc) {
    if (typeof document !== 'undefined' && !document.getElementById('gccx-pulse-css')) {
      const st = document.createElement('style');
      st.id = 'gccx-pulse-css';
      st.textContent = '.gccx-pulse{display:flex;align-items:center;gap:8px;margin:6px 0;font-size:14px;font-style:italic;color:var(--x-muted,#6b625b);min-width:0}'
        + '.gccx-pulse i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--x-accent,#a60000);animation:gccx-pulse 1.1s ease-in-out infinite}'
        + '.gccx-pulse span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
        + '@keyframes gccx-pulse{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.1)}}'
        + '@media (prefers-reduced-motion:reduce){.gccx-pulse i{animation:none}}';
      (document.head || document.documentElement).appendChild(st);
    }
    return `<div class="gccx-pulse" role="status"><i></i><span>${esc(text)}</span></div>`;
  }
  if (typeof window !== 'undefined' && window.addEventListener && typeof document !== 'undefined') {
    const mine = (f) => !f || /^(chrome|moz)-extension:/.test(f);
    window.addEventListener('error', (e) => { if (e.filename && mine(e.filename)) log('error', 'content', e.message, { file: e.filename, line: e.lineno, stack: e.error && e.error.stack }); });
    window.addEventListener('unhandledrejection', (e) => {
      const st = e.reason && e.reason.stack;
      if (st && /extension:/.test(st)) log('error', 'content', 'Unhandled rejection: ' + (e.reason.message || e.reason), { stack: st });
    });
  }

  // ---------- demo mode ----------
  // The extension's own demo page (demo/index.html) stands in for a myGCC page and
  // sets window.__gccxDemo before this file loads. It is never set on my.gcc.edu
  // (and is ignored outside extension pages), so there loc() is the real location
  // and go() is a plain navigation.
  const demo = typeof window !== 'undefined' && typeof location !== 'undefined' && /-extension:$/.test(location.protocol) && window.__gccxDemo ? window.__gccxDemo : null;
  const loc = () => (demo ? new URL(demo.url, location.origin) : location);
  const go = (href) => { if (demo) demo.go(href); else location.href = href; };

  // Tie a feature to the extension's on/off switch (the `gccx` class content.js toggles live).
  // start() runs whenever the look turns on, stop() whenever it turns off, so switching the
  // extension off removes layout changes too, not just styling, without a page reload.
  function onLook(start, stop) {
    const r = document.documentElement;
    let on = false;
    const sync = () => {
      const now = r.classList.contains('gccx');
      if (now === on) return;
      on = now;
      try { (now ? start : stop)(); } catch (e) { log('error', 'content', `onLook ${now ? 'start' : 'stop'} failed: ${e.message || e}`, { stack: e.stack }); }
    };
    new MutationObserver(sync).observe(r, { attributes: true, attributeFilter: ['class'] });
    sync();
  }

  // Size a custom.gcc.edu <iframe> to its content. The page inside runs framefit.js, which
  // posts its height; we only accept it from that frame's window and from custom.gcc.edu.
  // Returns an undo function that restores the portal's own size.
  function fitFrame(frame) {
    if (!frame || frame.dataset.gccxFit) return () => {};
    frame.dataset.gccxFit = '1';
    // The portal sets the frame's inline size with its own script, possibly after we run,
    // so remember its height at the moment we first replace it.
    let prevH = null;
    frame.classList.add('gccx-fit-frame');
    const onMsg = (e) => {
      if (e.origin !== 'https://custom.gcc.edu' || e.source !== frame.contentWindow || !e.data || !e.data.gccxFrame) return;
      const h = Number(e.data.height);
      if (!(h > 50 && h < 6000)) return;
      if (prevH === null) prevH = frame.style.getPropertyValue('height');
      frame.style.setProperty('height', `${h}px`, 'important');
    };
    window.addEventListener('message', onMsg);
    // The frame's script may start before or after ours; ask a few times while both settle.
    // '*': until the frame has loaded custom.gcc.edu it is still about:blank (my.gcc.edu's origin), and naming
    // custom.gcc.edu then makes Chrome log a postMessage error. The message carries nothing private, and
    // framefit.js answers only to https://my.gcc.edu; replies are still checked against custom.gcc.edu above.
    const ask = () => { try { frame.contentWindow.postMessage({ gccxFrameAsk: 1 }, '*'); } catch (e) { /* not loaded yet */ } };
    // Frames on these pages load late (after the dashboard), so keep asking for a while.
    const timers = [0, 400, 1200, 3000, 6000, 10000].map((ms) => setTimeout(ask, ms));
    frame.addEventListener('load', ask);
    window.addEventListener('load', ask, { once: true });
    return () => {
      window.removeEventListener('message', onMsg);
      frame.removeEventListener('load', ask);
      timers.forEach(clearTimeout);
      frame.classList.remove('gccx-fit-frame');
      delete frame.dataset.gccxFit;
      if (prevH !== null) {
        frame.style.removeProperty('height');
        if (prevH) frame.style.setProperty('height', prevH);
      }
    };
  }

  // ---------- URL safety ----------
  // One gate for every URL the extension fetches or prerenders by itself (as the signed-in
  // student), so a link that changes something is never followed without a click:
  //   'nav'       search-palette links, opened only when the student picks one: any http(s) or
  //               same-origin link; javascript:, data:, mailto: and the like are dropped.
  //   'prerender' hover prerender (links.js)        } same-origin /ICS/ pages only, no files,
  //   'crawl'     Index all pages (content.js)      } no sign-out/delete/drop/register... words
  //   'ai'        Ask AI's read_page: as above, plus no financial or GPA pages, and only URLs the
  //               run has already seen (search results or links on a page it read), so page text
  //               written by someone else cannot steer the model to an arbitrary address.
  //   'font'      a web font file on fonts.gstatic.com, the host the extension's own fonts.css
  //               uses (GCC Wrapped embeds the page's fonts in its share images). Nothing else.
  // Returns the normalized href (no #fragment except in 'nav'), or null when it is not allowed.
  const URL_FILE = /\.(pdf|docx?|xlsx?|pptx?|zip|csv|png|jpe?g|gif|mp4)$/i;
  const URL_ACTION = /(logout|logoff|signout|sign-out|delete|drop|remove|cancel|register|withdraw|action=)/i;
  // content.js loaders: BALANCE_URL / CASHNET_URL (money) and DEGREE_URL (GPA, standing), plus grade pages
  const URL_PRIVATE = [/^\/ics\/financial(\/|$)/i, /cashnet/i, /portlet=[^&#]*(degree_progress|gpa|grade|transcript)/i];
  function safeUrl(raw, mode, extra) {
    let u;
    const here = typeof location !== 'undefined' ? location : null;
    try { u = new URL(String(raw), mode === 'nav' && extra ? extra : here ? here.origin : undefined); } catch (e) { return null; }
    const sameOrigin = !!here && u.origin === here.origin;
    if (mode === 'nav') return sameOrigin || /^https?:$/.test(u.protocol) ? u.href : null;
    if (mode === 'font') return u.protocol === 'https:' && u.hostname === 'fonts.gstatic.com' && /\.(woff2?|ttf|otf)$/i.test(u.pathname) ? u.href : null;
    if (!sameOrigin || !/^\/ics\//i.test(u.pathname)) return null;
    let rest = u.pathname + u.search;
    try { rest = decodeURIComponent(rest); } catch (e) { /* keep the raw text */ }
    if (URL_FILE.test(u.pathname) || URL_ACTION.test(rest)) return null;
    u.hash = '';
    if (mode === 'ai') {
      if (URL_PRIVATE.some((re) => re.test(rest))) return null;
      if (!extra || !extra.has(u.href)) return null;
    }
    return u.href;
  }

  // ---------- expiring handoffs ----------
  // A value one page (or frame, or worker run) leaves for the next one to pick up: stored as
  // { v, exp }, read once with take(), which deletes it whether or not it was still good.
  //   area 'session'  sessionStorage (this tab only), synchronous
  //   area 'local'    chrome.storage.local (any tab or frame), returns a Promise
  // A value saved without `exp` by an older version counts as expired, except chapelPending,
  // whose old { user, ts } shape is still read with its 60-second window.
  // Keys and expiry times are listed in docs/STATE_MACHINES.md.
  function handoffOpen(key, rec, now) {
    if (!rec || typeof rec !== 'object') return null;
    if (typeof rec.exp === 'number') return now < rec.exp ? rec.v : null;
    if (key === 'chapelPending' && rec.user && typeof rec.ts === 'number' && now - rec.ts < 60000) return { user: rec.user };
    return null;
  }
  const handoff = {
    put(area, key, value, ttlMs) {
      const rec = { v: value, exp: Date.now() + ttlMs };
      if (area === 'local') {
        return new Promise((done) => {
          try { chrome.storage.local.set({ [key]: rec }, () => { void chrome.runtime.lastError; done(); }); } catch (e) { done(); }
        });
      }
      try { sessionStorage.setItem(key, JSON.stringify(rec)); } catch (e) { /* storage blocked: the next page just starts clean */ }
      return undefined;
    },
    take(area, key) {
      if (area === 'local') {
        return new Promise((done) => {
          try {
            chrome.storage.local.get(key, (o) => {
              if (chrome.runtime.lastError || !o) return done(null);
              if (o[key] !== undefined) chrome.storage.local.remove(key, () => { void chrome.runtime.lastError; });
              done(handoffOpen(key, o[key], Date.now()));
            });
          } catch (e) { done(null); }
        });
      }
      let rec = null;
      try { rec = JSON.parse(sessionStorage.getItem(key)); } catch (e) { rec = null; } // an old plain-text value does not parse: expired
      try { sessionStorage.removeItem(key); } catch (e) { /* ignore */ }
      return handoffOpen(key, rec, Date.now());
    },
  };

  // ---------- state machines ----------
  // A named table of states and the events each one accepts: states = { idle: { START: 'running' }, ... }.
  // send() moves only along the table; anything else is refused with a warning on the Logs page.
  // `el` (an element, or a function returning one) gets data-gccx-state on every move.
  // No DOM or chrome is needed, so Node can test it. Tables live in machines.js; docs/STATE_MACHINES.md.
  function machine(name, { initial, states, el }) {
    let state = initial;
    const mark = () => { const n = typeof el === 'function' ? el() : el; if (n && n.dataset) n.dataset.gccxState = state; };
    const next = (event) => (states[state] || {})[event];
    mark();
    return {
      get state() { return state; },
      can: (event) => !!next(event),
      send(event, data) {
        const to = next(event);
        if (!to) { log('warn', 'state', `${name}: ${event} is not allowed in ${state}`, data); return false; }
        const from = state;
        state = to;
        mark();
        log('info', 'state', `${name}: ${from} → ${to}`, data);
        return true;
      },
    };
  }

  // ---------- campus building hours (src/facilities.js) ----------
  // Hours are minutes after midnight, Eastern time, one entry per weekday (Sunday first): null, [open, close]
  // or a list of those. A close past 1440 runs into the next morning.
  // One formatter for every call: building one costs far more than using it, and the
  // Buildings card asks for the time once per building on every redraw.
  let easternFmt = null;
  function easternNow(d) {
    const p = {};
    easternFmt = easternFmt || new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' });
    easternFmt.formatToParts(d).forEach((x) => { p[x.type] = x.value; });
    return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), min: (+p.hour % 24) * 60 + +p.minute };
  }
  function fmtMin(m) {
    m %= 1440;
    if (m === 0) return 'midnight';
    if (m === 720) return 'noon';
    const h = Math.floor(m / 60), mm = m % 60;
    return `${h % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`;
  }
  // One schedule: { open, text } or null when there are no hours to read.
  function buildingStatus(b, d) {
    if (b.always) return { open: true, text: '24 hours during the semester' };
    const { day, min } = easternNow(d);
    if (!b.hours || day < 0) return null;
    const slots = (value) => !value ? [] : typeof value[0] === 'number' ? [value] : value;
    for (const prior of slots(b.hours[(day + 6) % 7])) {
      if (prior[1] > 1440 && min < prior[1] - 1440) return { open: true, text: `until ${fmtMin(prior[1])}` };
    }
    const today = slots(b.hours[day]);
    const current = today.find(t => min >= t[0] && min < (t[1] === 1439 ? 1440 : t[1])); // 11:59 PM means open through the last minute
    if (current) return { open: true, text: `until ${fmtMin(current[1])}` };
    const next = today.find(t => min < t[0]);
    if (next) return { open: false, text: `opens ${fmtMin(next[0])}` };
    for (let i = 1; i <= 7; i++) {
      const ranges = slots(b.hours[(day + i) % 7]);
      if (ranges.length) return { open: false, text: `opens ${i === 1 ? 'tomorrow' : ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][(day + i) % 7]} ${fmtMin(ranges[0][0])}` };
    }
    return { open: false, text: 'closed' };
  }
  // ---------- reading myGCC pages ----------
  // myGCC answers one request per student at a time, and finishes a request even after the browser
  // drops it. A page read the student did not ask for therefore makes their next click wait for it
  // (measured 2026-12-07: Home 0.5 s alone, 5 s behind one course page). So the extension reads a
  // myGCC page only when the student has just asked for something that needs it (Ask AI, Plan with
  // AI, Look up course number, Wrapped, Index all pages, Show requirement details, Load or Refresh on
  // a My Info card), plus the Home calendar's week once Home has finished loading (one events API
  // call). Everything else comes from pages the student opens. Every read goes through here, so the live log lists each one.
  async function readPage(url, init, why) {
    const t0 = Date.now();
    let status = 'failed';
    try {
      const res = await fetch(url, { credentials: 'include', ...init });
      status = res.status;
      return res;
    } finally {
      const ms = Date.now() - t0;
      let path = String(url);
      try { const u = new URL(path, typeof location !== 'undefined' ? location.origin : undefined); path = u.pathname + u.search; } catch (e) { /* keep as given */ }
      log('info', 'read', `myGCC read: ${path} · ${ms} ms · ${why || 'unlabeled'}`, { status, ms, why });
      try { console.debug('[aBetterMyGCC] read', path, ms + ' ms', why || 'unlabeled', status); } catch (e) { /* no console */ }
    }
  }
  // Pages myGCC takes seconds to build (course pages about 5 s, My Info about 3.5 s): the page index
  // leaves them out, and picks up their text when the student opens them.
  const SLOW_PAGES = [/^\/ics\/my_info(\/|$)/i, /^\/ics\/academics\/[a-z]{2,5}\/[a-z]{2,5}_\d/i];
  function slowPage(href) {
    try { return SLOW_PAGES.some((re) => re.test(new URL(href, 'https://my.gcc.edu').pathname)); } catch (e) { return false; }
  }

  // What a student sees: public hours and keycard hours together. A keycard-only period is open
  // (students have cards), flagged keycard: true. Shape: { open, keycard, text, pub, card }, where
  // text describes the period that decides the status and pub / card are each schedule's own
  // buildingStatus() (or null). null when neither schedule can be read.
  function facilityStatus(b, d) {
    const pub = buildingStatus(b, d);
    const card = b.keycard ? buildingStatus({ hours: b.keycard }, d) : null;
    if (!pub && !card) return null;
    if (pub && pub.open) return { open: true, keycard: false, text: pub.text, pub, card };
    if (card && card.open) return { open: true, keycard: true, text: card.text, pub, card };
    return { open: false, keycard: false, text: (pub || card).text, pub, card };
  }

  // ---------- classes that stand in for :has() on an ancestor ----------
  // A stylesheet rule like `A:has(x) B` makes Chrome recheck large parts of the page every time
  // any element is inserted, on every myGCC page, and myGCC inserts many while it loads (its
  // dialogs): on My Info that was about a second of extra style work. So the stylesheets use
  // these classes instead, and mark() sets them from the same selectors. It runs when the page
  // has been parsed and at load; code that adds one of the elements a selector looks for calls
  // it again. The `gxh-` prefix keeps contrast.js (which skips `gccx-` classes) working.
  // A :has() on the element being styled itself is cheap and stays in the CSS.
  const MARKS = [
    ['gxh-adv', '.pt_CourseSchedules div:has(> .row [id$="ddlCourseFrom"])'], // advsearch.css
    ['gxh-adv-actions', '.pt_CourseSchedules div:has(> .row [id$="ddlCourseFrom"]) > .row:has([id$="btnSearch"])'],
    ['gxh-detail-row', '.row:has(> .col-xs-2 > .gccx-save-detail)'], // theme.css, Add/Drop details
    ['gxh-detail-col', '.col-xs-2:has(> .gccx-save-detail)'],
    ['gxh-addcell', '.pt_CourseSchedules td:has(> .gccx-addlbl)'],
    ['gxh-submitrow', '.pt_CourseSchedules .tabbox > .row:has(input[type="submit"])'],
    ['gxh-reftab', '.pt_CourseSchedules .tabbox:has([id$="tbRefNum1"])'],
    ['gxh-again', '.pt_CourseSchedules .addDropSearchResults .row:has(> div > a[id$="glbSearchAgain"])'],
    ['gxh-topicrow', '.pt_ForumPortlet .pSection > .row:has(.topic-options)'], // forums.css
    ['gxh-selectrow', '.gccx-acad-records .gccx-rec-part tr:has(select)'], // academics.css
  ];
  function mark() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    for (const [cls, sel] of MARKS) {
      try {
        document.querySelectorAll('.' + cls).forEach((el) => { if (!el.matches(sel)) el.classList.remove(cls); });
        document.querySelectorAll(sel).forEach((el) => el.classList.add(cls));
      } catch (e) { log('warn', 'content', `mark ${cls} failed: ${e.message || e}`); }
    }
  }
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.addEventListener) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mark);
    else mark();
    window.addEventListener('load', mark);
  }

  root.GCCX = {
    demo: !!demo, loc, go, alive, fitFrame, onLook, mark,
    log, aiErrorText, aiSetupText, pulseHTML, machine, safeUrl, handoff,
    clean, parseRange, parseDays, fmtTime, parseSchedule, parseDegree, parseChapel,
    parseBalances, parseNav, parseUser, parseCourseLinks, titleCase, prettyRoom,
    easternNow, buildingStatus, facilityStatus, readPage, slowPage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
