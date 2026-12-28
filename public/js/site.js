(function () {
  document.documentElement.classList.add('js');

  // Sticky header shadow
  var header = document.querySelector('header.site');
  var toTop = document.getElementById('toTopBtn');
  function onScroll() {
    var y = window.scrollY || window.pageYOffset;
    if (header) header.classList.toggle('scrolled', y > 18);
    if (toTop) toTop.classList.toggle('show', y > 320);
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (toTop) {
    toTop.addEventListener('click', function () {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  // Dismissible offer banner
  var offerBar = document.getElementById('offerBar');
  var offerClose = document.getElementById('offerClose');
  if (offerBar && offerClose) {
    try {
      if (sessionStorage.getItem('uc_offer_closed') === '1') {
        offerBar.style.display = 'none';
      }
    } catch (e) {}
    offerClose.addEventListener('click', function () {
      offerBar.style.display = 'none';
      try { sessionStorage.setItem('uc_offer_closed', '1'); } catch (e) {}
    });
  }

  // Mobile navigation drawer
  var navToggle = document.getElementById('navToggle');
  var navMenu = document.getElementById('mainNav');
  var navClose = document.getElementById('navClose');
  var navBackdrop = document.getElementById('navBackdrop');
  function setNav(open) {
    if (!navMenu) return;
    navMenu.classList.toggle('open', open);
    if (navBackdrop) navBackdrop.classList.toggle('open', open);
    if (navToggle) navToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    document.body.style.overflow = open ? 'hidden' : '';
  }
  if (navToggle) navToggle.addEventListener('click', function () { setNav(true); });
  if (navClose) navClose.addEventListener('click', function () { setNav(false); });
  if (navBackdrop) navBackdrop.addEventListener('click', function () { setNav(false); });
  if (navMenu) {
    navMenu.querySelectorAll('a').forEach(function (a) {
      a.addEventListener('click', function () { setNav(false); });
    });
  }

  // Highlight today's row in shop timings (Indian Standard Time)
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var todayName = '';
  try {
    todayName = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'Asia/Kolkata' }).format(new Date()).toLowerCase();
  } catch (e) {
    todayName = days[new Date().getDay()].toLowerCase();
  }
  document.querySelectorAll('[data-day]').forEach(function (row) {
    var d = (row.getAttribute('data-day') || '').toLowerCase();
    if (d && (d === todayName || d.indexOf(todayName.slice(0, 3)) === 0)) {
      row.classList.add('is-today');
      var dayEl = row.querySelector('.t-day');
      if (dayEl && !dayEl.querySelector('.today-tag')) {
        var tag = document.createElement('span');
        tag.className = 'today-tag';
        tag.textContent = 'Today';
        dayEl.appendChild(tag);
      }
    }
  });

  // Scroll reveal
  var reveals = document.querySelectorAll('.reveal');
  if (reveals.length && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('visible'); });
  }

  // Live service filter on /services
  var svcSearch = document.getElementById('serviceSearch');
  var svcCards = document.querySelectorAll('[data-service-card]');
  var svcCount = document.getElementById('serviceCount');
  var svcEmpty = document.getElementById('serviceEmpty');
  if (svcSearch && svcCards.length) {
    svcSearch.addEventListener('input', function () {
      var q = svcSearch.value.trim().toLowerCase();
      var visible = 0;
      svcCards.forEach(function (card) {
        var hay = (card.getAttribute('data-search') || '').toLowerCase();
        var show = !q || hay.indexOf(q) !== -1;
        card.style.display = show ? '' : 'none';
        if (show) visible++;
      });
      if (svcCount) svcCount.textContent = visible + ' service' + (visible === 1 ? '' : 's') + ' available';
      if (svcEmpty) svcEmpty.style.display = visible === 0 ? '' : 'none';
    });
  }

  // Live product filter on /products
  var prodSearch = document.getElementById('productSearch');
  var prodCat = document.getElementById('productCategory');
  var prodCards = document.querySelectorAll('[data-product-card]');
  var prodCount = document.getElementById('productCount');
  var prodEmpty = document.getElementById('productEmpty');
  var catPills = document.querySelectorAll('.cat-pill[data-cat]');
  function filterProducts() {
    if (!prodCards.length) return;
    var q = prodSearch ? prodSearch.value.trim().toLowerCase() : '';
    var cat = prodCat ? prodCat.value : '';
    var visible = 0;
    prodCards.forEach(function (card) {
      var hay = (card.getAttribute('data-search') || '').toLowerCase();
      var cId = card.getAttribute('data-cat') || '';
      var show = (!q || hay.indexOf(q) !== -1) && (!cat || cId === cat);
      card.style.display = show ? '' : 'none';
      if (show) visible++;
    });
    if (prodCount) prodCount.textContent = visible + ' product' + (visible === 1 ? '' : 's') + ' found';
    if (prodEmpty) prodEmpty.style.display = visible === 0 ? '' : 'none';
  }
  if (prodSearch && prodCards.length) {
    prodSearch.addEventListener('input', filterProducts);
  }
  if (prodCat && prodCards.length) {
    prodCat.addEventListener('change', function () {
      catPills.forEach(function (p) {
        p.classList.toggle('active', p.getAttribute('data-cat') === prodCat.value);
      });
      filterProducts();
    });
  }
  catPills.forEach(function (pill) {
    pill.addEventListener('click', function () {
      var val = pill.getAttribute('data-cat') || '';
      if (prodCat) prodCat.value = val;
      catPills.forEach(function (p) { p.classList.toggle('active', p === pill); });
      filterProducts();
    });
  });

  // Gallery Lightbox
  var galleryItems = Array.prototype.slice.call(document.querySelectorAll('[data-lightbox-src]'));
  var lightbox = document.getElementById('galleryLightbox');
  if (galleryItems.length && lightbox) {
    var lbImg = document.getElementById('lbImage');
    var lbCap = document.getElementById('lbCaption');
    var lbClose = document.getElementById('lbClose');
    var lbPrev = document.getElementById('lbPrev');
    var lbNext = document.getElementById('lbNext');
    var idx = 0;

    function showLb(i) {
      idx = (i + galleryItems.length) % galleryItems.length;
      var el = galleryItems[idx];
      lbImg.src = el.getAttribute('data-lightbox-src');
      lbImg.alt = el.getAttribute('data-lightbox-cap') || 'Gallery image';
      lbCap.textContent = el.getAttribute('data-lightbox-cap') || '';
      lightbox.classList.add('open');
      document.body.style.overflow = 'hidden';
      if (lbPrev) lbPrev.style.display = galleryItems.length > 1 ? 'flex' : 'none';
      if (lbNext) lbNext.style.display = galleryItems.length > 1 ? 'flex' : 'none';
    }
    function closeLb() {
      lightbox.classList.remove('open');
      document.body.style.overflow = '';
    }
    galleryItems.forEach(function (el, i) {
      el.addEventListener('click', function () { showLb(i); });
    });
    if (lbClose) lbClose.addEventListener('click', closeLb);
    if (lbPrev) lbPrev.addEventListener('click', function (e) { e.stopPropagation(); showLb(idx - 1); });
    if (lbNext) lbNext.addEventListener('click', function (e) { e.stopPropagation(); showLb(idx + 1); });
    lightbox.addEventListener('click', function (e) { if (e.target === lightbox) closeLb(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (lightbox.classList.contains('open')) closeLb();
        else setNav(false);
      } else if (lightbox.classList.contains('open')) {
        if (e.key === 'ArrowLeft') showLb(idx - 1);
        if (e.key === 'ArrowRight') showLb(idx + 1);
      }
    });
  } else {
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') setNav(false);
    });
  }

  // Prevent double submit on enquiry forms
  document.querySelectorAll('form[action="/enquiry"]').forEach(function (form) {
    form.addEventListener('submit', function () {
      var btn = form.querySelector('button[type="submit"], button:not([type])');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Sending...';
      }
    });
  });
})();
