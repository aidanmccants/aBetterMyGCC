// Compare online's consent page, in every browser. The background worker is holding the record
// (stored when Compare online was clicked); "Allow and open" has it sign the record and opens
// the site. In Firefox the click first asks for the optional data collection permission:
// permissions.request must run straight from the click, before any await. Chrome has no
// data_collection permission and rejects the key, which counts as nothing to ask.
// DATA must match COMPARE_DATA in src/wrapped-stats.js (tests/firefox.test.js checks it).
(() => {
  const DATA = ['personallyIdentifyingInfo', 'websiteContent'];
  const main = document.querySelector('main');
  const allow = document.getElementById('allow');
  const cancel = document.getElementById('cancel');
  const status = document.getElementById('status');
  const set = (state, text) => { main.dataset.gccxState = state; status.textContent = text || ''; };

  // Firefox only: say that it will ask.
  try { chrome.permissions.contains({ data_collection: DATA }).then(() => { document.getElementById('firefox-note').hidden = false; }, () => {}); } catch (e) { /* Chrome */ }

  function ask() {
    try {
      return chrome.permissions.request({ data_collection: DATA }).catch((e) => (/invocation|data_collection/i.test(String(e && e.message)) ? true : Promise.reject(e)));
    } catch (e) { return Promise.resolve(true); } // Chrome: no such permission
  }

  allow.addEventListener('click', () => {
    allow.disabled = true;
    set('asking', '');
    ask().then((ok) => {
      if (!ok) { allow.disabled = false; set('denied', 'Not allowed. Nothing was sent.'); return null; }
      set('making', 'Making your link…');
      return chrome.runtime.sendMessage({ type: 'wrapped-link-pending' }).then((res) => {
        if (!res || !res.url) throw new Error(res && res.error === 'expired' ? 'This page is out of date. Open Compare online from Wrapped again.' : res && res.error === 'unavailable' ? 'Not available in this build.' : 'Could not make the link.');
        set('opening', '');
        location.replace(res.url);
      });
    }).catch((err) => { allow.disabled = false; set('error', (err && err.message) || 'Could not make the link.'); });
  });
  cancel.addEventListener('click', () => { chrome.runtime.sendMessage({ type: 'wrapped-link-cancel' }).finally(() => window.close()); });
})();
