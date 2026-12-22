(function () {
  try {
    var pref = localStorage.getItem('hl.theme');
    if (pref === 'light' || pref === 'dark') document.documentElement.setAttribute('data-theme', pref);
  } catch (e) {}
})();
