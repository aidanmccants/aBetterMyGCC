// Runs inside custom.gcc.edu pages that myGCC embeds in fixed-size, non-scrolling frames
// (Chapel Attendance, Student Self-Service / transcript ordering, ...). Makes the page fit
// the frame's width and reports its real height so the myGCC page can size the frame
// (GCCX.fitFrame in lib.js) instead of clipping the text.
(function () {
  'use strict';
  if (window.top === window) return; // opened directly: leave it alone

  // Ionic apps (Emergency Contacts / contact information) lay themselves out to fill the frame and
  // scroll inside their own panels, so the table fixes and zoom below would garble them. Leave their
  // styling alone and report how tall the panels' content really is.
  const ionic = () => !!document.querySelector('ion-app');
  // Where each visible panel's content ends (not the panel's own height, which follows the frame and
  // would make the frame grow on every report), plus whatever is pinned below the panel (a tab bar).
  const ionicHeight = () => {
    const panels = [...document.querySelectorAll('ion-app .scroll-content')].filter((p) => p.getClientRects().length);
    let best = 0;
    for (const p of panels) {
      const box = p.getBoundingClientRect(), kids = [...p.children].filter((k) => k.getClientRects().length);
      if (!kids.length) continue;
      const end = Math.max(...kids.map((k) => k.getBoundingClientRect().bottom)) + p.scrollTop
        + (parseFloat(getComputedStyle(p).paddingBottom) || 0);
      best = Math.max(best, end + Math.max(0, window.innerHeight - box.bottom));
    }
    return Math.ceil(best);
  };

  let lastIonic = 0; // last Ionic height sent, so content changes do not repeat the same message

  const css = document.createElement('style');
  css.textContent = `
    html, body { margin: 0 !important; overflow-x: hidden !important; max-width: 100% !important; }
    body { padding: 4px 2px !important; line-height: 1.45 !important; }
    table, td, th, div, [width] { max-width: 100% !important; }
    table[width], td[width], div[style*="width"] { width: auto !important; }
    table { table-layout: auto !important; }
    td, th { word-break: normal !important; overflow-wrap: break-word !important; }
    form, form > div, [id^="pnl"] { width: auto !important; height: auto !important; max-height: none !important; overflow: visible !important; }
    a { overflow-wrap: anywhere; }
  `;
  if (!ionic()) (document.head || document.documentElement).appendChild(css);

  // Whatever still overflows (an image beside a table has a minimum width) scales to fit.
  const fit = () => {
    if (!document.body) return;
    if (ionic()) { css.remove(); document.body.style.zoom = ''; return; }
    document.body.style.zoom = '';
    const avail = document.documentElement.clientWidth, need = document.body.scrollWidth;
    if (need > avail + 1) document.body.style.zoom = String(Math.max(0.6, avail / need));
  };
  const report = () => {
    if (!document.body) return;
    fit();
    if (ionic()) {
      const h = ionicHeight(); // 0 until the app has drawn its first page
      if (h && Math.abs(h - lastIonic) > 2) {
        lastIonic = h;
        try { window.parent.postMessage({ gccxFrame: location.pathname, height: h + 8 }, 'https://my.gcc.edu'); } catch (e) { /* not embedded by myGCC */ }
      }
      return;
    }
    // Pages can scroll inside a panel, so measure where the content actually ends.
    const bottom = Math.max(0, ...[...document.body.querySelectorAll('*')].map((n) => n.getBoundingClientRect().bottom));
    const height = Math.ceil(Math.max(bottom + window.scrollY + 8, document.body.scrollHeight));
    try { window.parent.postMessage({ gccxFrame: location.pathname, height }, 'https://my.gcc.edu'); } catch (e) { /* not embedded by myGCC */ }
  };

  report();
  new ResizeObserver(report).observe(document.documentElement);
  // Ionic draws its pages after load without resizing the document: report when its content changes.
  if (ionic()) {
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; report(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
  window.addEventListener('load', report);
  // The parent may start listening after our first reports: answer when it asks.
  window.addEventListener('message', (e) => {
    if (e.origin === 'https://my.gcc.edu' && e.data && e.data.gccxFrameAsk) { lastIonic = 0; report(); }
  });
})();
