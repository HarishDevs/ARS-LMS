// Runs in <head> before first paint: applies the saved (or OS) theme without a flash.
(function () {
  try {
    var t = localStorage.getItem('ars-theme');
    if (!t) t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', t);
  } catch (e) {}
})();
