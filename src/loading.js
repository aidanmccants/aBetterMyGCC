// aBetterMyGCC loading feedback. myGCC pages are server-bound (often 2-3s), so the
// moment the user navigates we show a thin progress bar at the top. The next page
// continues it from document_start until our layout is ready, then fades it out.
// No network requests; the bar is pointer-events:none and always removed.
(function () {
  'use strict';
  if (window.__gccxLoading) return;
  window.__gccxLoading = true;
  const root = document.documentElement;
  let enabled = true;
  try { enabled = (JSON.parse(localStorage.getItem('gccx-settings')) || {}).enabled !== false; } catch (e) { /* default on */ }

  const KEY = 'gccx-nav'; // per-tab note from the page being left to the next page; not a GCCX.handoff (this file runs before lib.js) and it checks its own age
  const AREA = ['#portlets', '#mainLayout .main-content', '#portlet-grid', '#mainLayout'];
  let bar = null, tick = 0, giveUp = 0, p = 0, busyEl = null, active = false, attached = false;
  const isOn = () => root.classList.contains('gccx');
  const warn = (m) => { try { window.GCCX && window.GCCX.log('warn', 'content', '[loading] ' + m); } catch (e) { /* ignore */ } };

  const isHome = () => /\/ics\/?$|^\/ics\/default\.aspx$|^\/ics\/(home|students?)\/?(default\.aspx)?$/i.test(location.pathname);

  function area() {
    for (const s of AREA) { const n = document.querySelector(s); if (n && n.getBoundingClientRect().width > 200) return n; }
    return null;
  }

  function makeBar() {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'gccx-load-bar';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Loading page');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    root.appendChild(bar);
    return bar;
  }
  function setP(v) {
    p = v;
    if (!bar) return;
    bar.style.transform = 'scaleX(' + v.toFixed(3) + ')';
    bar.setAttribute('aria-valuenow', String(Math.round(v * 100)));
  }

  function setBusy(on) {
    if (on) { busyEl = area(); if (busyEl) busyEl.setAttribute('aria-busy', 'true'); }
    else if (busyEl) { busyEl.removeAttribute('aria-busy'); busyEl = null; }
  }

  // ---- outgoing navigation ----
  function start() {
    if (active || !attached) return;
    active = true;
    makeBar();
    bar.classList.remove('is-done');
    setP(0.08);
    clearInterval(tick);
    tick = setInterval(() => setP(p + (0.9 - p) * (p < 0.3 ? 0.18 : 0.05)), 250);
    setBusy(true);
    try { sessionStorage.setItem(KEY, JSON.stringify({ t: Date.now(), p })); } catch (e) { /* storage off */ }
    clearTimeout(giveUp);
    giveUp = setTimeout(reset, 15000);
  }
  function reset() {
    active = false;
    clearInterval(tick); clearTimeout(giveUp);
    if (bar) { bar.remove(); bar = null; }
    setBusy(false);
    try { sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
  }
  // keep the saved progress fresh so the next page continues from where the bar was
  function saveP() { try { const s = JSON.parse(sessionStorage.getItem(KEY)); if (s) { s.p = p; sessionStorage.setItem(KEY, JSON.stringify(s)); } } catch (e) { /* ignore */ } }

  function isPageLink(e) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.hasAttribute('download')) return false;
    const t = (a.getAttribute('target') || '').toLowerCase();
    if (t && t !== '_self' && t !== '_top' && t !== '_parent') return false;
    const raw = a.getAttribute('href').trim();
    if (!raw || raw[0] === '#' || /^(javascript|mailto|tel):/i.test(raw)) return false; // postback links are caught by beforeunload
    let u; try { u = new URL(a.href, location.href); } catch (err) { return false; }
    if (u.host !== location.host || !/^https?:$/.test(u.protocol)) return false;
    if (u.pathname === location.pathname && u.search === location.search && u.hash) return false; // same-page anchor
    return true;
  }
  // bubbling listener on window + setTimeout 0, so handlers that preventDefault have run
  const onClickWin = (e) => {
    if (!isPageLink(e)) return;
    setTimeout(() => { if (!e.defaultPrevented) start(); }, 0);
  };
  const onSubmit = (e) => {
    const f = e.target;
    if (!f || (f.getAttribute('target') || '').toLowerCase() === '_blank') return;
    setTimeout(() => { if (!e.defaultPrevented) start(); }, 0);
  };
  // fallback for __doPostBack (form.submit() skips the submit event), back/forward, typed URLs
  const onBeforeUnload = () => {
    setTimeout(() => { if (!active) start(); }, 0); // after any leave-page prompt
    saveP();
  };
  const onPageShow = (e) => { if (e.persisted) reset(); };
  function attach() {
    if (attached) return;
    attached = true;
    window.addEventListener('click', onClickWin);
    window.addEventListener('submit', onSubmit);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', saveP);
    window.addEventListener('pageshow', onPageShow);
  }
  function detach() {
    attached = false;
    window.removeEventListener('click', onClickWin);
    window.removeEventListener('submit', onSubmit);
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('pagehide', saveP);
    window.removeEventListener('pageshow', onPageShow);
  }

  // ---- incoming: continue the bar until our layout is ready ----
  let cancelIncoming = () => {};
  function startIncoming() {
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY)); sessionStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    if (!(saved && Date.now() - saved.t < 15000)) return;
    const timers = [];
    const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
    let done = false, rafId = 0;
    const listeners = [];
    const listen = (t, ev, fn, opts) => { t.addEventListener(ev, fn, opts); listeners.push([t, ev, fn, opts]); };
    makeBar(); setP(Math.max(saved.p || 0.5, 0.5));
    tick = setInterval(() => setP(p + (0.95 - p) * 0.08), 250);
    const finish = () => {
      if (done) return; done = true;
      if (active) return; // user already navigated again; start() owns the bar now
      clearInterval(tick);
      if (bar) { const b = bar; b.classList.add('is-done'); setP(1); setTimeout(() => b.remove(), 400); bar = null; }
    };
    const ready = () => {
      if (root.classList.contains('gccx-forums') && document.querySelector('.pt_ForumPortlet .forums-portlet')) return !!document.querySelector('.forums-portlet.gccx-fx-ready');
      // Home's redesign (home.js) draws its banner first; the dashboard now lives on My Info
      if (isHome() && root.classList.contains('gccx') && document.querySelector('#portlet-grid')) return !!document.getElementById('gccx-home-banner');
      return true;
    };
    const onDom = () => {
      const t0 = Date.now();
      const check = () => {
        if (done) return;
        if (ready() || Date.now() - t0 > 2000) rafId = requestAnimationFrame(finish);
        else later(check, 50);
      };
      rafId = requestAnimationFrame(check);
    };
    if (document.readyState === 'loading') listen(document, 'DOMContentLoaded', onDom, { once: true });
    else onDom();
    later(finish, 8000); // absolute fail-safe
    listen(window, 'load', () => later(finish, 2000), { once: true });
    listen(window, 'error', () => later(finish, 2000), { once: true });
    cancelIncoming = () => {
      done = true;
      timers.forEach(clearTimeout);
      cancelAnimationFrame(rafId);
      listeners.forEach(([t, ev, fn, o]) => t.removeEventListener(ev, fn, o));
      clearInterval(tick);
      cancelIncoming = () => {};
    };
  }

  // The extension's live switch: undo everything (bar, aria-busy, listeners,
  // timers) the moment `gccx` is removed, and re-arm when it comes back.
  function teardown() {
    try { detach(); cancelIncoming(); reset(); } catch (e) { warn('teardown failed: ' + (e.message || e)); }
  }
  let wasOn = isOn();
  // loading.js runs before content.js sets `gccx`, so the saved setting decides the early path.
  if (enabled || wasOn) { attach(); try { startIncoming(); } catch (e) { warn('incoming failed: ' + (e.message || e)); } }
  new MutationObserver(() => {
    const now = isOn();
    if (now === wasOn) return;
    wasOn = now;
    if (now) attach(); else teardown();
  }).observe(root, { attributes: true, attributeFilter: ['class'] });
})();
