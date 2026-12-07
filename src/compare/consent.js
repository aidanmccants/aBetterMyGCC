// Compare online, Firefox only: asks for the optional data collection the link needs, then has
// the background worker sign the record it is holding (stored when Compare online was clicked)
// and opens the site. permissions.request must run straight from the click, before any await.
// DATA must match COMPARE_DATA in src/wrapped-stats.js (tests/wrapped.test.js checks it).
(() => {
  const DATA = ['personallyIdentifyingInfo', 'websiteContent'];
  const main = document.querySelector('main');
  const allow = document.getElementById('allow');
  const cancel = document.getElementById('cancel');
  const status = document.getElementById('status');
  const set = (state, text) => { main.dataset.gccxState = state; status.textContent = text || ''; };

  allow.addEventListener('click', () => {
    allow.disabled = true;
    set('asking', 'Waiting for Firefox…');
    chrome.permissions.request({ data_collection: DATA }).then((ok) => {
      if (!ok) { allow.disabled = false; set('denied', 'Not allowed. Nothing was sent.'); return null; }
      set('making', 'Making your link…');
      return chrome.runtime.sendMessage({ type: 'wrapped-link-pending' }).then((res) => {
        if (!res || !res.url) throw new Error(res && res.error === 'expired' ? 'This page is out of date. Open Compare online from Wrapped again.' : 'Could not make the link.');
        location.replace(res.url);
      });
    }).catch((err) => { allow.disabled = false; set('error', (err && err.message) || 'Could not make the link.'); });
  });
  cancel.addEventListener('click', () => { chrome.runtime.sendMessage({ type: 'wrapped-link-cancel' }).finally(() => window.close()); });
})();
