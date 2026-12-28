// Apply saved theme before first paint to avoid a flash. External file
// (not inline) so the CSP can stay script-src 'self' with no hash.
(function () {
  try {
    var pref = JSON.parse(localStorage.getItem('nw:theme') || '"dark"');
    var dark =
      pref === 'dark' ||
      (pref === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.classList.add('dark');
  }
})();
