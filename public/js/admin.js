(function () {
  var sidebar = document.getElementById('sidebar');
  var menuBtn = document.getElementById('sidebarToggle');
  var closeBtn = document.getElementById('sidebarClose');
  var backdrop = document.getElementById('sidebarBackdrop');

  function setSidebar(open) {
    if (!sidebar) return;
    sidebar.classList.toggle('open', open);
    if (backdrop) backdrop.classList.toggle('open', open);
    document.body.style.overflow = open ? 'hidden' : '';
  }

  if (menuBtn) menuBtn.addEventListener('click', function () { setSidebar(true); });
  if (closeBtn) closeBtn.addEventListener('click', function () { setSidebar(false); });
  if (backdrop) backdrop.addEventListener('click', function () { setSidebar(false); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setSidebar(false);
  });

  // Highlight active sidebar link automatically based on current URL
  if (sidebar) {
    var current = window.location.pathname.replace(/\/+$/, '') || '/admin';
    var links = Array.prototype.slice.call(sidebar.querySelectorAll('a[href^="/admin"]'));
    var best = null;
    var bestLen = 0;
    links.forEach(function (a) {
      a.classList.remove('active');
      var href = (a.getAttribute('href') || '').replace(/\/+$/, '');
      if (current === href) {
        if (href.length > bestLen) { best = a; bestLen = href.length; }
      } else if (href !== '/admin' && current.indexOf(href + '/') === 0) {
        if (href.length > bestLen) { best = a; bestLen = href.length; }
      }
      a.addEventListener('click', function () {
        if (window.innerWidth <= 860) setSidebar(false);
      });
    });
    if (best) best.classList.add('active');
  }
})();
