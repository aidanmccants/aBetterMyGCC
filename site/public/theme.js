// Light or dark. Loaded in <head> before the stylesheet paints, so a dark page never flashes light.
// Until the visitor presses the button the page follows their system; after that it keeps their pick.
(function () {
  var root = document.documentElement;
  var KEY = 'theme';
  var system = window.matchMedia('(prefers-color-scheme: dark)');

  function saved() {
    try { var v = localStorage.getItem(KEY); return v === 'dark' || v === 'light' ? v : null; } catch (e) { return null; }
  }
  function apply(mode) {
    root.setAttribute('data-theme', mode);
    var button = document.querySelector('.mode');
    if (button) {
      button.setAttribute('aria-pressed', String(mode === 'dark'));
      button.title = mode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
    }
  }

  apply(saved() || (system.matches ? 'dark' : 'light'));

  system.addEventListener('change', function (e) { if (!saved()) apply(e.matches ? 'dark' : 'light'); });
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(saved() || (system.matches ? 'dark' : 'light')); });

  document.addEventListener('DOMContentLoaded', function () {
    var button = document.querySelector('.mode');
    if (!button) return;
    button.hidden = false;
    apply(root.getAttribute('data-theme'));
    button.addEventListener('click', function () {
      var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (e) {}
    });
  });
})();
