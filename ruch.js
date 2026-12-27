/* RUCH: efekty zależne od przewijania i kursora (style w ruch.css). Nic nie robi, gdy system prosi o mniej ruchu. */
(function () {
  'use strict';
  var root = document.documentElement;
  if (!root.classList.contains('motion') || typeof Element.prototype.animate !== 'function') return;
  root.classList.add('rm');
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function $(s, r) { return (r || document).querySelector(s); }
  function lim(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  var narrow = window.matchMedia('(max-width: 719px)');

  /* tytuły sekcji: treść trafia za maskę, czytniki widzą ten sam tekst */
  var once = [];
  $$('.sec > h2, .lead-in > h2, .app-copy > h2, .kontakt h2').forEach(function (h) {
    var a = document.createElement('span'), b = document.createElement('span');
    a.className = 'r-ln czeka';
    while (h.firstChild) b.appendChild(h.firstChild);
    a.appendChild(b); h.appendChild(a);
    once.push({ el: h, at: 0.9, run: function () { a.classList.remove('czeka'); } });
  });

  /* cyfry w cenach: na czas animacji każda cyfra to kolumna, potem wraca zwykły tekst */
  function licz(el) {
    if (el._l || !el.getClientRects().length || el.children.length) return;
    var txt = el.textContent, n = 0; el._l = true;
    el.textContent = '';
    txt.split('').forEach(function (c) {
      if (!/\d/.test(c)) { el.appendChild(document.createTextNode(c)); return; }
      var cell = document.createElement('span'), keep = document.createElement('i'), col = document.createElement('span'), d = +c, k, len = 5 + n, b;
      cell.className = 'r-cy'; keep.textContent = c; col.setAttribute('aria-hidden', 'true');
      for (k = len; k >= 0; k--) { b = document.createElement('b'); b.textContent = ((d - k) % 10 + 10) % 10; col.appendChild(b); }
      col.style.setProperty('--y', (-100 * len / (len + 1)).toFixed(4) + '%');
      col.style.setProperty('--t', (0.75 + n * 0.09).toFixed(2) + 's');
      cell.appendChild(keep); cell.appendChild(col); el.appendChild(cell); n++;
    });
    setTimeout(function () { el.textContent = txt; el._l = false; }, 850 + n * 90);
  }
  $$('.pl-p, .face-p b, .of-price b, .of-flag-price b, .rc-price b').forEach(function (el, i) {
    once.push({ el: el, at: 0.88, run: function () { setTimeout(function () { licz(el); }, narrow.matches ? 0 : 160); } });
  });

  /* kontakt: gest palców, a przy pierwszym stuknięciu przewija się numer */
  var kon = $('#kontakt'), kph = $('.kontakt-photo'), tel = $('.kontakt-form .tel');
  if (kon && kph) {
    var stuk = function () {
      kon.classList.add('r-stuk');
      setTimeout(function () { if (tel) licz(tel); }, 1050);
      setTimeout(function () { kon.classList.remove('r-stuk'); }, 2500);
    };
    var bylo = false;
    if (typeof window.IntersectionObserver === 'function') new IntersectionObserver(function (es) {
      var r = es[es.length - 1];
      if (r.intersectionRatio >= 0.7 && !bylo) { bylo = true; stuk(); }
      else if (!r.isIntersecting) bylo = false;
    }, { threshold: [0, 0.7] }).observe(kph);
  }

  /* taśma z hasłem przed cennikiem (ozdoba, ukryta dla czytników) */
  var cen = $('#droga') && $('#cennik'), tas = null;
  if (cen) {
    tas = document.createElement('div'); tas.className = 'r-tasma'; tas.setAttribute('aria-hidden', 'true');
    tas.innerHTML = '<div>' + new Array(4).join('<b>Trenuj mocniej.</b><i>Ruszaj się lepiej.</i>') + '</div>';
    cen.parentNode.insertBefore(tas, cen);
  }

  /* wszystko, co zależy od przewijania, liczy jedna klatka */
  var hero = $('.hero.has-ph'), him = hero && $('.hero-ph img', hero);
  var glebia = $$('.t-photo:not(.kontakt-photo)').map(function (f) { f.classList.add('r-glebia'); return { f: f, i: $('img', f) }; });
  var big = $$('.big'), stage = $$('.app-stage').map(function (s) { return { s: s, f: $('.fone', s) }; });
  var raf = 0;
  /* światło zapala się dopiero, gdy zdjęcie jest wczytane */
  if (him) { var swiec = function () { hero.classList.add('r-swiec'); }; if (him.complete && him.naturalWidth) swiec(); else him.addEventListener('load', swiec, { once: true }); }
  function klatka() {
    raf = 0;
    var vh = window.innerHeight, y = window.pageYOffset || 0, r, p, q, i;
    if (him) {
      r = hero.getBoundingClientRect(); p = lim(y / Math.max(1, r.height));
      if (p < 1) { him.style.translate = '0 ' + (y * 0.22).toFixed(1) + 'px'; him.style.opacity = (1 - 0.7 * p).toFixed(3); }
    }
    glebia.forEach(function (g) {
      r = g.f.getBoundingClientRect(); if (r.bottom < -80 || r.top > vh + 80) return;
      p = lim((vh - r.top) / (vh + r.height));
      g.i.style.translate = '0 ' + ((p - 0.5) * 0.09 * r.height).toFixed(1) + 'px';
    });
    big.forEach(function (b, k) {
      r = b.getBoundingClientRect();
      b.style.setProperty('--p', lim((vh * (0.86 - 0.09 * k) - r.top) / (vh * 0.3)).toFixed(3));
    });
    stage.forEach(function (s) {
      r = s.s.getBoundingClientRect(); if (r.bottom < -80 || r.top > vh + 200) return;
      q = lim((vh - r.top) / (Math.min(r.height, vh) * 0.92)); i = 1 - q * (2 - q);
      s.s.style.setProperty('--fx', ((0.5 - lim((vh - r.top) / (vh + r.height))) * 0.5 * r.width).toFixed(1) + 'px');
      if (s.f) s.f.style.transform = i < 0.004 ? '' : 'perspective(1100px) translateY(' + (i * 70).toFixed(1) + 'px) rotateX(' + (i * 18).toFixed(2) + 'deg) rotateY(' + (narrow.matches ? 0 : i * -20).toFixed(2) + 'deg)';
    });
    if (tas) {
      r = tas.getBoundingClientRect();
      if (r.bottom > -80 && r.top < vh + 80) { p = (vh - r.top) / (vh + r.height); tas.firstChild.style.transform = 'translate3d(' + (-p * Math.max(420, window.innerWidth * 0.62)).toFixed(1) + 'px,0,0)'; }
    }
    once = once.filter(function (o) {
      r = o.el.getBoundingClientRect();
      if (!r.width && !r.height) return true;
      if (r.top > vh * o.at) return true;
      if (r.bottom > 0 || o.el.tagName === 'H2') o.run();
      return false;
    });
  }
  function daj() { if (document.hidden) klatka(); else if (!raf) raf = requestAnimationFrame(klatka); }
  window.addEventListener('scroll', daj, { passive: true });
  window.addEventListener('resize', daj); window.addEventListener('load', daj);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(daj);
  daj(); setTimeout(daj, 700);

  /* światło za kursorem na pierwszym ekranie, tylko z myszką */
  if (hero && window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 960px)').matches) {
    var l = document.createElement('div'), tx = 0, ty = 0, cx = 0, cy = 0, ide = 0;
    l.className = 'r-lampa'; l.setAttribute('aria-hidden', 'true');
    hero.insertBefore(l, $('.hero-ph', hero).nextSibling);
    var krok = function () {
      cx += (tx - cx) * 0.09; cy += (ty - cy) * 0.09;
      l.style.transform = 'translate3d(' + cx.toFixed(1) + 'px,' + cy.toFixed(1) + 'px,0)';
      ide = Math.abs(tx - cx) + Math.abs(ty - cy) > 0.4 ? requestAnimationFrame(krok) : 0;
    };
    hero.addEventListener('pointermove', function (e) {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      var r = hero.getBoundingClientRect(); tx = e.clientX - r.left; ty = e.clientY - r.top;
      if (!l.classList.contains('is-on')) { cx = tx; cy = ty; l.classList.add('is-on'); }
      if (!ide) ide = requestAnimationFrame(krok);
    });
    hero.addEventListener('pointerleave', function () { l.classList.remove('is-on'); });
  }
})();
