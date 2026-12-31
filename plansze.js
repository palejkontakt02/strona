/* PLANSZE: zakładki nad kartami cennika w Ofercie (telefon). Bez skryptu karty i tak da się przesuwać palcem. */
(function () {
  var list = document.querySelector('.of-list'), names = ['1:1', 'Dla par', 'Online', 'Powrót'];
  if (!list) return;
  var cards = Array.prototype.slice.call(list.children), raf = 0;
  if (cards.length !== names.length) return;
  var nav = document.createElement('div'); nav.className = 'of-tabs'; nav.setAttribute('role', 'group'); nav.setAttribute('aria-label', 'Wybierz usługę');
  var tabs = cards.map(function (c, i) {
    var b = document.createElement('button'); b.type = 'button'; b.className = 'of-tab'; b.textContent = names[i];
    b.setAttribute('aria-label', c.querySelector('h3').textContent.trim());
    b.addEventListener('click', function () {
      list.scrollTo({ left: c.offsetLeft - cards[0].offsetLeft, behavior: document.documentElement.classList.contains('no-motion') ? 'auto' : 'smooth' });
    });
    nav.appendChild(b); return b;
  });
  function mark() {
    raf = 0;
    var x = list.scrollLeft, best = 0, dist = Infinity;
    if (x > 0 && x >= list.scrollWidth - list.clientWidth - 2) best = cards.length - 1;
    else cards.forEach(function (c, i) { var d = Math.abs(c.offsetLeft - cards[0].offsetLeft - x); if (d < dist) { dist = d; best = i; } });
    tabs.forEach(function (b, i) { if (i === best) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); });
  }
  list.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(mark); }, { passive: true });
  list.parentNode.insertBefore(nav, list); mark();
})();

/* WSKAŹNIK PLANSZ i gaśnięcie planszy, która odjeżdża. */
(function () {
  var root = document.documentElement, top = document.getElementById('top');
  var secs = Array.prototype.slice.call(document.querySelectorAll('main > section[id]'));
  if (secs.length < 2 || typeof window.IntersectionObserver !== 'function') return;
  function nazwa(s) {
    if (s.classList.contains('hero')) return 'Start';
    if (s.id === 'kontakt') return 'Kontakt';
    var h = s.querySelector('h2'); if (!h) return '';
    var c = h.cloneNode(true), d = c.querySelector('.d2, .mut'); if (d && c.textContent.trim() !== d.textContent.trim()) d.parentNode.removeChild(d);
    return c.textContent.replace(/\s+/g, ' ').trim();
  }
  var rail = document.createElement('nav'), pas = document.createElement('div'), links = [], segs = [], cur = -1;
  rail.className = 'pl-rail'; rail.setAttribute('aria-label', 'Plansze na tej stronie');
  pas.className = 'pl-pas'; pas.setAttribute('aria-hidden', 'true');
  secs.forEach(function (s) {
    var a = document.createElement('a'), sp = document.createElement('span'), i = document.createElement('i');
    a.href = '#' + s.id; sp.textContent = nazwa(s) || s.id; a.appendChild(sp); rail.appendChild(a); links.push(a);
    pas.appendChild(i); segs.push(i);
  });
  document.body.appendChild(rail); if (top) top.appendChild(pas);
  function ustaw(k) {
    if (k === cur) return; cur = k;
    links.forEach(function (a, i) { if (i === k) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    segs.forEach(function (el, i) { el.classList.toggle('jest', i <= k); });
  }
  /* aktualna jest ta plansza, która przecina środek ekranu */
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) ustaw(secs.indexOf(e.target)); });
  }, { rootMargin: '-50% 0px -50% 0px' });
  secs.forEach(function (s) { io.observe(s); });
  ustaw(0);

  if (!root.classList.contains('rm')) return;
  var raf = 0;
  function klatka() {
    raf = 0;
    var off = top ? top.getBoundingClientRect().bottom : 0, H = Math.max(200, window.innerHeight - off);
    secs.forEach(function (s) {
      var r = s.getBoundingClientRect(), p = 0;
      if (r.bottom > 0 && r.top < off) { p = 1 - (r.bottom - off) / Math.min(r.height, H); p = p < 0 ? 0 : p > 1 ? 1 : p; p = p * p * 0.86; }
      p = Math.round(p * 100) / 100;
      if (p !== (s._w || 0)) { s._w = p; if (p) s.style.setProperty('--wyj', p); else s.style.removeProperty('--wyj'); }
    });
  }
  function daj() { if (!raf) raf = requestAnimationFrame(klatka); }
  window.addEventListener('scroll', daj, { passive: true }); window.addEventListener('resize', daj); daj();
})();

/* Telefon: kontakt to dwie plansze, więc przyciski „Umów konsultację” i „Zapytaj” prowadzą od razu do formularza. */
(function () {
  var form = document.getElementById('form'), mq = window.matchMedia('(max-width: 719px)');
  if (!form) return;
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href="#kontakt"]') : null;
    if (!a || !mq.matches || a.closest('#top-nav')) return;
    e.preventDefault();
    form.scrollIntoView({ block: 'start', behavior: document.documentElement.classList.contains('no-motion') ? 'auto' : 'smooth' });
  });
})();
