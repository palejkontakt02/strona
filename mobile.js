/* Wersja na telefon: interakcje (menu, kafle, kroki, oś czasu, telefon Fitowa, formularz). Ładować po home.js i telefon.js. Źródła: source/mobile-2026-12/. */

/* ===== 02-nawigacja ===== */
/* 02 · NAWIGACJA NA TELEFONIE (do 719 px). Uzupełnia home.js, nie dubluje go:
   home.js otwiera i zamyka menu (#top.is-open, #top-menu[aria-expanded]), zamyka je po wyborze pozycji,
   klawiszem Escape i tapnięciem poza paskiem oraz chowa dock przy formularzu (#dock.off).
   Ten skrypt dokłada:
   - podświetlenie aktualnej sekcji w menu (klasa .is-here na linku),
   - zamykanie tapnięciem w przyciemnione tło pod menu (to tło należy do #top, więc home.js go nie łapie),
   - blokadę przewijania strony pod otwartym menu (html.menu-open),
   - fokus z klawiatury krąży po otwartym menu (Tab z przycisku Menu wchodzi w listę),
   - chowanie górnego paska przy przewijaniu w dół, powrót przy przewijaniu w górę (html.top-hid),
   - chowanie docka przy stopce (#dock.m-foot),
   - klasę html.m-nav (skrypt działa). */
(function () {
  var mq = window.matchMedia('(max-width: 719px)');
  var root = document.documentElement;
  var topBar = document.getElementById('top'), menuBtn = document.getElementById('top-menu');
  var nav = document.getElementById('top-nav'), dock = document.getElementById('dock');
  var foot = document.querySelector('footer');
  if (!topBar || !menuBtn || !nav) return;
  var on = false, raf = 0, lastY = window.pageYOffset || 0, acc = 0, holdUntil = 0;
  var links = Array.prototype.slice.call(nav.querySelectorAll('a'));

  function isOpen() { return menuBtn.getAttribute('aria-expanded') === 'true'; }
  function page(p) { return p.replace(/index\.html$/, '').replace(/\/$/, '') || '/'; }

  /* linki do sekcji na tej samej stronie */
  var spots = [];
  links.forEach(function (a) {
    if (!a.hash || page(a.pathname) !== page(location.pathname)) return;
    var el = document.getElementById(decodeURIComponent(a.hash.slice(1)));
    if (el) spots.push({ a: a, el: el });
  });

  function spy() {
    var line = window.innerHeight * 0.4, here = null;
    spots.forEach(function (s) {
      var r = s.el.getBoundingClientRect();
      if (r.top <= line && r.bottom > line) here = s;
    });
    /* sam dół strony: ostatnia sekcja (np. Kontakt nad stopką) */
    if (!here && spots.length && window.innerHeight + (window.pageYOffset || 0) >= root.scrollHeight - 4) {
      var last = spots[spots.length - 1], lr = last.el.getBoundingClientRect();
      if (lr.bottom > 0) here = last;
    }
    spots.forEach(function (s) { s.a.classList.toggle('is-here', s === here); });
  }

  function setHid(h) { root.classList.toggle('top-hid', h); }
  function bar() {
    var y = window.pageYOffset || 0, dy = y - lastY; lastY = y;
    if (isOpen() || Date.now() < holdUntil || topBar.contains(document.activeElement) || root.classList.contains('sheet-open') || y < 80) { acc = 0; setHid(false); return; }
    if (dy > 0) { acc = Math.max(0, acc) + dy; if (acc > 24) setHid(true); }
    else if (dy < 0) { acc = Math.min(0, acc) + dy; if (acc < -24) setHid(false); }
  }
  function onScroll() {
    if (!on || raf) return;
    raf = requestAnimationFrame(function () { raf = 0; bar(); spy(); });
  }

  function syncOpen() {
    var o = on && isOpen();
    root.classList.toggle('menu-open', o);
    if (o) { setHid(false); spy(); }
  }

  /* tapnięcie w przyciemnione tło (pseudo-element #top) albo w pusty brzeg panelu zamyka menu przez przycisk z home.js */
  topBar.addEventListener('click', function (e) {
    if (on && isOpen() && (e.target === topBar || e.target === nav)) { menuBtn.click(); menuBtn.focus(); }
  });

  /* fokus z klawiatury w otwartym menu obsługuje home.js (każda szerokość z przyciskiem Menu) */

  /* skok do sekcji: pasek zostaje widoczny, żeby nie zmieniać miejsca, w którym staje nagłówek */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[href*="#"]');
    if (on && a && page(a.pathname) === page(location.pathname)) { holdUntil = Date.now() + 1200; setHid(false); }
  }, true);
  topBar.addEventListener('focusin', function () { if (on) setHid(false); });

  if (window.MutationObserver) new MutationObserver(syncOpen).observe(menuBtn, { attributes: true, attributeFilter: ['aria-expanded'] });
  else menuBtn.addEventListener('click', function () { setTimeout(syncOpen, 0); });

  /* dock chowa się przy stopce (przy formularzu chowa go home.js) */
  if (dock && foot && typeof window.IntersectionObserver === 'function') {
    new IntersectionObserver(function (es) { dock.classList.toggle('m-foot', es[0].isIntersecting); }).observe(foot);
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);

  function apply() {
    on = mq.matches;
    root.classList.toggle('m-nav', on);
    if (on) { lastY = window.pageYOffset || 0; spy(); syncOpen(); }
    else { setHid(false); root.classList.remove('menu-open'); spots.forEach(function (s) { s.a.classList.remove('is-here'); }); }
  }
  if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
  apply();
})();

/* ===== 04-kafle ===== */
/* 04 · KAFLE ŚCIEŻEK na telefonie (do 719 px): poziomy pasek #bento z kropkami.
   Buduje kropki pod paskiem (.k4-nav) i puste miejsca za kaflami ścieżek (.k4-ghost),
   śledzi, który kafel jest na wierzchu, i dodaje strzałki z klawiatury.
   Otwieranie i zamykanie kafli (arkusz, cena, data-pick) zostaje w home.js; ten skrypt go nie dubluje.
   Na szerszym ekranie wszystko, co zbudował, usuwa, więc wersja komputerowa zostaje nietknięta. */
(function () {
  var bento = document.getElementById('bento');
  if (!bento || !window.matchMedia) return;
  var root = document.documentElement;
  var mq = window.matchMedia('(max-width: 719px)');
  var on = false, nav = null, count = null, dots = [], cards = [], ghosts = [], cur = -1, raf = 0, lock = false;

  function calm() { return root.classList.contains('no-motion'); }
  function kids() { return Array.prototype.slice.call(bento.children).filter(function (el) { return el.classList.contains('tile'); }); }
  /* kolejność na ekranie: ścieżki, potem zdjęcie (CSS: order) */
  function visual() {
    var t = kids();
    return t.filter(function (el) { return !el.classList.contains('t-photo'); })
      .concat(t.filter(function (el) { return el.classList.contains('t-photo'); }));
  }
  function name(card) {
    var t = card.querySelector('.face-t');
    return t ? t.textContent.trim() : 'Zdjęcie';
  }
  function padL() { return parseFloat(window.getComputedStyle(bento).paddingLeft) || 0; }
  function anyOpen() { return cards.some(function (c) { return c.classList.contains('is-open'); }); }

  function setCur(i) {
    if (i === cur || i < 0) return;
    cur = i;
    dots.forEach(function (d, k) { if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    if (count) count.textContent = (i + 1) + ' / ' + cards.length;
  }
  function measure() {
    raf = 0;
    if (!on || anyOpen()) return;
    var x = bento.scrollLeft, max = bento.scrollWidth - bento.clientWidth, p = padL(), best = 0, dist = Infinity;
    if (max > 0 && x >= max - 2) { setCur(cards.length - 1); return; }
    cards.forEach(function (c, k) {
      var d = Math.abs(c.offsetLeft - p - x);
      if (d < dist) { dist = d; best = k; }
    });
    setCur(best);
  }
  function onScroll() { if (!raf) raf = requestAnimationFrame(measure); }

  function go(i) {
    i = Math.max(0, Math.min(cards.length - 1, i));
    var c = cards[i];
    bento.scrollTo({ left: c.offsetLeft - padL(), behavior: calm() ? 'auto' : 'smooth' });
    setCur(i);
  }

  /* strzałki, Home i End na kaflu przenoszą do sąsiedniego kafla */
  function onKey(e) {
    if (anyOpen()) return;
    var face = e.target.closest && e.target.closest('.face');
    if (!face) return;
    var i = cards.indexOf(face.closest('.tile')), n = -1;
    if (e.key === 'ArrowRight') n = i + 1;
    else if (e.key === 'ArrowLeft') n = i - 1;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = cards.length - 1;
    else return;
    e.preventDefault();
    n = Math.max(0, Math.min(cards.length - 1, n));
    go(n);
    /* na zdjęciu nie ma przycisku: fokus idzie na najbliższy kafel przed nim, a pasek i tak dosuwa się do końca */
    for (var k = n; k >= 0; k--) {
      var f = cards[k].querySelector('.face');
      if (f) { if (f !== face) { lock = true; f.focus({ preventScroll: true }); lock = false; } break; }
    }
  }
  /* Tab na kafel poza ekranem: dosuń go równo do lewej */
  function onFocus(e) {
    if (lock || anyOpen()) return;
    var t = e.target.closest && e.target.closest('.tile');
    var i = cards.indexOf(t);
    if (i >= 0 && i !== cur) go(i);
  }

  function build() {
    if (on) return;
    on = true; cur = -1;
    cards = visual();
    /* puste miejsce za każdym kaflem ścieżki: rośnie, gdy kafel otworzy się na cały ekran */
    ghosts = cards.filter(function (c) { return c.querySelector('.face'); }).map(function (c) {
      var g = document.createElement('div');
      g.className = 'k4-ghost'; g.setAttribute('aria-hidden', 'true');
      c.parentNode.insertBefore(g, c.nextSibling);
      return g;
    });
    nav = document.createElement('div');
    nav.className = 'k4-nav';
    var group = document.createElement('div');
    group.className = 'k4-dots'; group.setAttribute('role', 'group'); group.setAttribute('aria-label', 'Kafle ścieżek');
    dots = cards.map(function (c, k) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'k4-dot';
      b.setAttribute('aria-label', 'Kafel ' + (k + 1) + ' z ' + cards.length + ': ' + name(c));
      b.addEventListener('click', function () { go(k); });
      group.appendChild(b);
      return b;
    });
    count = document.createElement('span');
    count.className = 'k4-count'; count.setAttribute('aria-hidden', 'true');
    nav.appendChild(group); nav.appendChild(count);
    bento.parentNode.insertBefore(nav, bento.nextSibling);
    bento.addEventListener('scroll', onScroll, { passive: true });
    bento.addEventListener('keydown', onKey);
    bento.addEventListener('focusin', onFocus);
    window.addEventListener('resize', onScroll);
    measure();
  }
  function destroy() {
    if (!on) return;
    on = false;
    bento.removeEventListener('scroll', onScroll);
    bento.removeEventListener('keydown', onKey);
    bento.removeEventListener('focusin', onFocus);
    window.removeEventListener('resize', onScroll);
    ghosts.forEach(function (g) { g.remove(); });
    if (nav) nav.remove();
    nav = count = null; dots = []; ghosts = []; cards = [];
    bento.scrollLeft = 0;
  }
  function sync() { if (mq.matches) build(); else destroy(); }
  if (mq.addEventListener) mq.addEventListener('change', sync); else if (mq.addListener) mq.addListener(sync);
  sync();
})();

/* ===== 05-start ===== */
/* 05: kroki na telefonie (#start na index.html i aplikacja.html, #kroki na rehab-coach.html).
   Buduje nad paskiem kroków przyciski „Krok 1, 2, 3” z paskiem postępu, zgrywa je z przesuwaniem palcem.
   Działa tylko przy max-width 719px; na szerszym ekranie przyciski są ukryte, a układ wraca do home.css. */
(function () {
  'use strict';
  if (!window.matchMedia) return;
  var mq = window.matchMedia('(max-width: 719px)');
  var root = document.documentElement;
  var lists = [];

  function moving() { return root.classList.contains('motion') && !root.classList.contains('no-motion'); }

  function setup(sec) {
    var track = sec && sec.querySelector('.steps');
    if (!track) return null;
    var slides = Array.prototype.slice.call(track.querySelectorAll('.step'));
    if (slides.length < 2) return null;

    var nav = document.createElement('div');
    nav.className = 'st-nav';
    nav.setAttribute('role', 'group');
    nav.setAttribute('aria-label', 'Przełącz krok');
    nav.setAttribute('data-n', String(slides.length));
    var btns = slides.map(function (li, i) {
      if (!li.id) li.id = sec.id + '-krok-' + (i + 1);
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-seg';
      b.setAttribute('aria-controls', li.id);
      b.innerHTML = '<span class="st-l">Krok ' + (i + 1) + '</span><span class="st-n" aria-hidden="true">' + (i + 1) + '</span>';
      b.addEventListener('click', function () { go(i, false); });
      nav.appendChild(b);
      return b;
    });
    track.parentNode.insertBefore(nav, track);

    var cur = -1, raf = 0;

    function mark(i) {
      if (i === cur) return;
      cur = i;
      btns.forEach(function (b, k) {
        if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
        b.classList.toggle('is-done', k < i);
      });
    }

    function left(i) { return slides[i].offsetLeft - slides[0].offsetLeft; }

    function go(i, focus) {
      i = Math.max(0, Math.min(slides.length - 1, i));
      mark(i);
      var x = Math.min(left(i), track.scrollWidth - track.clientWidth);
      if (typeof track.scrollTo === 'function') track.scrollTo({ left: x, behavior: moving() ? 'smooth' : 'auto' });
      else track.scrollLeft = x;
      if (focus) btns[i].focus();
    }

    function read() {
      raf = 0;
      var x = track.scrollLeft, max = track.scrollWidth - track.clientWidth;
      if (max <= 0) return;
      if (x >= max - 2) { mark(slides.length - 1); return; }
      var best = 0, dist = Infinity;
      slides.forEach(function (s, k) { var d = Math.abs(left(k) - x); if (d < dist) { dist = d; best = k; } });
      mark(best);
    }

    track.addEventListener('scroll', function () { if (!raf) raf = window.requestAnimationFrame(read); }, { passive: true });

    /* tapnięcie w wystający brzeg następnego kroku przenosi do niego */
    slides.forEach(function (li, i) {
      li.addEventListener('click', function () { if (mq.matches && i !== cur) go(i, false); });
    });

    /* strzałki na klawiaturze między przyciskami */
    nav.addEventListener('keydown', function (e) {
      var k = e.key, n = cur;
      if (k === 'ArrowRight' || k === 'Right') n = cur + 1;
      else if (k === 'ArrowLeft' || k === 'Left') n = cur - 1;
      else if (k === 'Home') n = 0;
      else if (k === 'End') n = slides.length - 1;
      else return;
      e.preventDefault();
      go(n, true);
    });

    mark(0);
    return { nav: nav, read: read };
  }

  ['start', 'kroki'].forEach(function (id) {
    var s = setup(document.getElementById(id));
    if (s) lists.push(s);
  });
  if (!lists.length) return;

  function apply() {
    lists.forEach(function (s) { s.nav.hidden = !mq.matches; if (mq.matches) s.read(); });
  }
  apply();
  if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
})();

/* ===== 06-droga ===== */
/* 06: „Moja droga” (#droga) jako oś czasu na telefonie + „Czytaj dalej” w ramce „Ważne” (#dla-kogo, rehab-coach.html).
   Działa tylko przy max-width 719px; po przejściu na szeroki ekran wszystko wraca do stanu z HTML. */
(function () {
  if (!window.matchMedia) return;
  var mq = window.matchMedia('(max-width: 719px)');
  var root = document.documentElement;
  function calm() { return !root.classList.contains('motion'); }

  /* ===== #droga: pasek lat + karty przesuwane palcem ===== */
  var droga = (function () {
    var sec = document.getElementById('droga');
    var list = sec && sec.querySelector('.droga-list');
    if (!list) return null;
    var items = Array.prototype.slice.call(list.children);
    var nav = null, btns = [], cur = -1, raf = 0;

    function label(li, i) {
      var big = li.querySelector('.big'), h = li.querySelector('h3');
      return { year: big ? big.textContent.trim() : String(i + 1), title: h ? h.textContent.trim() : '' };
    }
    function setCur(i) {
      if (i === cur) return;
      cur = i;
      btns.forEach(function (b, k) { if (k === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
    }
    function nearest() {
      var max = list.scrollWidth - list.clientWidth;
      if (max > 0 && list.scrollLeft >= max - 4) return items.length - 1;
      var base = items[0].offsetLeft, best = 0, d = Infinity;
      items.forEach(function (li, k) { var x = Math.abs(li.offsetLeft - base - list.scrollLeft); if (x < d) { d = x; best = k; } });
      return best;
    }
    function onScroll() { if (raf) return; raf = requestAnimationFrame(function () { raf = 0; setCur(nearest()); }); }
    function go(i) {
      var x = items[i].offsetLeft - items[0].offsetLeft;
      setCur(i);
      if (list.scrollTo) list.scrollTo({ left: x, behavior: calm() ? 'auto' : 'smooth' }); else list.scrollLeft = x;
    }

    function on() {
      if (nav) return;
      nav = document.createElement('ol');
      nav.className = 'dg-nav';
      nav.setAttribute('aria-label', 'Etapy mojej drogi');
      btns = items.map(function (li, i) {
        if (!li.id) li.id = 'droga-etap-' + (i + 1);
        var t = label(li, i), item = document.createElement('li'), b = document.createElement('button');
        b.type = 'button';
        b.className = 'dg-btn';
        b.setAttribute('aria-controls', li.id);
        b.setAttribute('aria-label', t.year + ', ' + t.title);
        b.textContent = t.year;
        b.addEventListener('click', function () { go(i); });
        item.appendChild(b);
        nav.appendChild(item);
        return b;
      });
      list.parentNode.insertBefore(nav, list);
      list.setAttribute('tabindex', '0');
      list.setAttribute('aria-label', 'Etapy, przesuń w bok');
      list.addEventListener('scroll', onScroll, { passive: true });
      cur = -1;
      setCur(nearest());
    }
    function off() {
      if (!nav) return;
      list.removeEventListener('scroll', onScroll);
      list.removeAttribute('tabindex');
      list.removeAttribute('aria-label');
      list.scrollLeft = 0;
      nav.parentNode.removeChild(nav);
      nav = null; btns = []; cur = -1;
    }
    return { on: on, off: off };
  })();

  /* ===== #dla-kogo (rehab-coach.html): w ramce „Ważne” widać pierwsze zdanie, reszta pod „Czytaj dalej” ===== */
  var note = (function () {
    var p = document.querySelector('#dla-kogo .rc-note p');
    if (!p) return null;
    var tile = p.closest('.rc-note'), orig = null, btn = null;

    function on() {
      if (btn) return;
      var txt = p.textContent, cut = txt.indexOf('. ');
      if (cut < 0 || cut > txt.length - 20) return;
      orig = p.innerHTML;
      var first = txt.slice(0, cut + 1), rest = txt.slice(cut + 1);
      p.textContent = first;
      var span = document.createElement('span');
      span.className = 'dk-rest';
      span.id = 'dla-kogo-wazne-reszta';
      span.textContent = rest;
      p.appendChild(span);
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dk-more';
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', span.id);
      var t = document.createElement('span'), plus = document.createElement('span');
      t.className = 'dk-more-t'; t.textContent = 'Czytaj dalej';
      plus.className = 'plus'; plus.setAttribute('aria-hidden', 'true');
      btn.appendChild(t); btn.appendChild(plus);
      btn.addEventListener('click', function () {
        var open = btn.getAttribute('aria-expanded') !== 'true';
        btn.setAttribute('aria-expanded', open ? 'true' : 'false');
        btn.querySelector('.dk-more-t').textContent = open ? 'Zwiń' : 'Czytaj dalej';
        tile.classList.toggle('dk-cut', !open);
      });
      p.parentNode.insertBefore(btn, p.nextSibling);
      tile.classList.add('dk-cut');
    }
    function off() {
      if (!btn) return;
      btn.parentNode.removeChild(btn);
      btn = null;
      p.innerHTML = orig;
      tile.classList.remove('dk-cut');
    }
    return { on: on, off: off };
  })();

  function sync() {
    var m = mq.matches;
    [droga].forEach(function (x) { if (x) { if (m) x.on(); else x.off(); } });
  }
  sync();
  if (mq.addEventListener) mq.addEventListener('change', sync); else if (mq.addListener) mq.addListener(sync);
})();

/* ===== 08-aplikacja ===== */
/* 08 · Telefon z aplikacją Fitowa na telefonie (do 719 px): #aplikacja (index.html) i #funkcje (aplikacja.html).
   - przesunięcie palcem w bok po makiecie telefonu przełącza rozdział (następny / poprzedni, w kółko),
   - aktywny przycisk rozdziału zawsze widoczny w poziomym pasku (także gdy ekran zmieni się dotknięciem w telefonie),
   - krótkie wsunięcie ekranu przy przełączeniu, tylko gdy ruch jest włączony.
   Rozdział przełącza zwykłe kliknięcie przycisku .app-ch, więc całą logikę ekranów dalej robi telefon.js. */
(function () {
  var sec = document.querySelector('#aplikacja, #funkcje');
  if (!sec || !window.matchMedia) return;
  var fone = sec.querySelector('.fone[data-fone]'), list = sec.querySelector('.app-chapters');
  if (!fone || !list) return;
  var chips = Array.prototype.slice.call(list.querySelectorAll('.app-ch'));
  if (chips.length < 2) return;
  var mq = window.matchMedia('(max-width: 719px)');
  var coarse = window.matchMedia('(pointer: coarse)');
  var html = document.documentElement;
  var on = false;

  function moving() { return !html.classList.contains('no-motion'); }
  function pressed() { for (var i = 0; i < chips.length; i++) if (chips[i].getAttribute('aria-pressed') === 'true') return i; return -1; }
  function views() { return fone.querySelector('.fone-views'); }

  /* podpowiedź pod telefonem, tylko na ekranach dotykowych */
  var tip = document.createElement('p');
  tip.className = 'm08-swipe'; tip.setAttribute('aria-hidden', 'true'); tip.hidden = true;
  tip.textContent = 'Przesuń palcem po telefonie w bok, żeby zmienić ekran.';
  var guide = sec.querySelector('.app-guide');
  if (guide) guide.appendChild(tip);

  /* aktywny przycisk rozdziału na środku paska (przewija tylko pasek, nie stronę) */
  function reveal(i, smooth) {
    var c = chips[i]; if (!c || !on) return;
    var lr = list.getBoundingClientRect(), cr = c.getBoundingClientRect();
    var left = list.scrollLeft + (cr.left - lr.left) - (lr.width - cr.width) / 2;
    left = Math.max(0, Math.min(left, list.scrollWidth - list.clientWidth));
    if (Math.abs(left - list.scrollLeft) < 2) return;
    if (list.scrollTo) list.scrollTo({ left: left, behavior: smooth && moving() ? 'smooth' : 'auto' });
    else list.scrollLeft = left;
  }
  var mo = new MutationObserver(function (recs) {
    if (!on) return;
    for (var k = 0; k < recs.length; k++) {
      var t = recs[k].target;
      if (t.getAttribute('aria-pressed') === 'true') { reveal(chips.indexOf(t), true); return; }
    }
  });
  chips.forEach(function (c) { mo.observe(c, { attributes: true, attributeFilter: ['aria-pressed'] }); });

  /* wsunięcie ekranu w stronę przełączenia (tylko z ruchem, tylko po dotknięciu) */
  var before = -1;
  list.addEventListener('click', function (ev) { if (ev.target.closest('.app-ch')) before = pressed(); }, true);
  list.addEventListener('click', function (ev) {
    var c = ev.target.closest('.app-ch'); if (!c || !on) return;
    var now = chips.indexOf(c), dir = before < 0 || now === before ? 0 : (now > before ? 1 : -1);
    if (swipeDir) { dir = swipeDir; swipeDir = 0; }
    slide(dir);
  });
  function slide(dir) {
    var v = views(); if (!v) return;
    v.style.transform = '';
    if (!dir || !moving() || !v.animate) return;
    v.animate([{ transform: 'translateX(' + (dir * 36) + 'px)', opacity: 0.35 }, { transform: 'none', opacity: 1 }],
      { duration: 240, easing: 'cubic-bezier(0.3, 0, 0.1, 1)' });
  }

  /* przesunięcie palcem po telefonie: w lewo następny rozdział, w prawo poprzedni */
  var sx = 0, sy = 0, st = 0, pid = null, horiz = false, swallow = 0, swipeDir = 0;
  function reset() { pid = null; horiz = false; var v = views(); if (v) v.style.transform = ''; }
  fone.addEventListener('pointerdown', function (ev) {
    if (!on || ev.pointerType === 'mouse' || !ev.isPrimary) return;
    pid = ev.pointerId; sx = ev.clientX; sy = ev.clientY; st = Date.now(); horiz = false;
  });
  fone.addEventListener('pointermove', function (ev) {
    if (ev.pointerId !== pid) return;
    var dx = ev.clientX - sx, dy = ev.clientY - sy;
    if (!horiz && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.5) horiz = true;
    if (horiz && moving()) { var v = views(); if (v) v.style.transform = 'translateX(' + Math.round(dx * 0.25) + 'px)'; }
  });
  fone.addEventListener('pointerup', function (ev) {
    if (ev.pointerId !== pid) return;
    var dx = ev.clientX - sx, dy = ev.clientY - sy, quick = Date.now() - st < 900;
    var ok = horiz && quick && Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5;
    reset();
    if (!ok) return;
    swallow = Date.now() + 400;
    var i = pressed(), n = chips.length, dir = dx < 0 ? 1 : -1;
    var next = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
    swipeDir = dir;
    chips[next].click();
    swipeDir = 0;
  });
  fone.addEventListener('pointercancel', function (ev) { if (ev.pointerId === pid) reset(); });
  /* po przesunięciu żaden przycisk w telefonie nie dostaje kliknięcia */
  fone.addEventListener('click', function (ev) {
    if (swallow && Date.now() < swallow) { ev.preventDefault(); ev.stopPropagation(); swallow = 0; }
  }, true);

  function sync() {
    on = mq.matches;
    tip.hidden = !(on && coarse.matches);
    if (!on) { reset(); return; }
    var i = pressed(); if (i > -1) reveal(i, false);
  }
  function listen(m) { if (m.addEventListener) m.addEventListener('change', sync); else if (m.addListener) m.addListener(sync); }
  listen(mq); listen(coarse);
  /* zapas: niektóre przeglądarki nie zgłaszają zmiany zapytania przy obracaniu lub emulacji */
  window.addEventListener('resize', function () { if (mq.matches !== on) sync(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', sync); else sync();
})();

/* ===== 09-formularz ===== */
/* 09: formularz #kontakt na telefonie (do 719 px).
   - zgoda RODO zwinięta do jednej linii z przyciskiem „Rozwiń” (checkbox zawsze widoczny, pełna treść po rozwinięciu),
   - błędy pokazywane pod polem zamiast dymka przeglądarki (aria-invalid + aria-describedby),
   - nie zmienia nazw pól, nie dotyka wysyłki (robi ją home.js po zdarzeniu submit) ani przedwyboru z data-pick.
   Bez JS formularz działa jak dziś: pełna zgoda, walidacja przeglądarki. */
(function () {
  'use strict';
  var form = document.querySelector('#kontakt form');
  if (!form || !window.matchMedia) return;
  var mq = window.matchMedia('(max-width: 719px)');
  var ready = false, expanded = true, box, more, text, firstBad = null;

  var MSG = {
    name: 'Wpisz imię',
    telefon: 'Wpisz numer telefonu',
    email: 'Wpisz adres e-mail',
    poziom_zaawansowania: 'Wybierz poziom',
    forma_wspolpracy: 'Wybierz formę współpracy',
    zgoda_rodo: 'Zaznacz zgodę'
  };

  function setup() {
    if (ready) return; ready = true;
    /* każde pole w osobnej komórce, żeby błąd stał pod polem i nie psuł układu w dwóch kolumnach */
    [].forEach.call(form.querySelectorAll('label.field'), function (lab) {
      var cell = document.createElement('div');
      cell.className = 'm09-cell';
      lab.parentNode.insertBefore(cell, lab);
      cell.appendChild(lab);
    });
    /* zgoda: opakowanie + przycisk Rozwiń/Zwiń */
    var lab = form.querySelector('label.consent');
    if (lab) {
      text = lab.querySelector('span');
      if (text && !text.id) text.id = 'm09-zgoda';
      box = document.createElement('div');
      box.className = 'm09-consent';
      lab.parentNode.insertBefore(box, lab);
      box.appendChild(lab);
      more = document.createElement('button');
      more.type = 'button';
      more.className = 'm09-more';
      if (text) more.setAttribute('aria-controls', text.id);
      box.appendChild(more);
      more.addEventListener('click', function () { expanded = !expanded; sync(); });
      /* link do polityki ukryty w zwiniętej linii: przy wejściu klawiaturą treść się rozwija */
      if (text) text.addEventListener('focusin', function () { if (mq.matches && !expanded) { expanded = true; sync(); } });
    }
  }

  function sync() {
    if (!box) return;
    var on = mq.matches;
    box.classList.toggle('is-short', on && !expanded);
    more.hidden = !on;
    more.textContent = expanded ? 'Zwiń' : 'Rozwiń';
    more.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    more.setAttribute('aria-label', expanded ? 'Zwiń treść zgody' : 'Rozwiń treść zgody');
  }

  function holder(el) { return el.type === 'checkbox' ? box || el.parentNode : el.closest('.m09-cell'); }
  function labelOf(el) { return el.closest('label'); }

  function showError(el) {
    var h = holder(el); if (!h) return;
    var id = 'm09-err-' + el.name, err = document.getElementById(id);
    if (!err) {
      err = document.createElement('span');
      err.className = 'm09-err'; err.id = id;
      h.appendChild(err);
    }
    var t = MSG[el.name] || el.validationMessage;
    if (el.name === 'email' && (el.validity.typeMismatch || el.validity.patternMismatch)) t = 'Sprawdź adres e-mail';
    err.textContent = t; err.hidden = false;
    labelOf(el).classList.add('m09-bad');
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('aria-describedby', id);
  }

  function clearError(el) {
    var err = document.getElementById('m09-err-' + el.name);
    if (err) { err.hidden = true; err.textContent = ''; }
    var lab = labelOf(el); if (lab) lab.classList.remove('m09-bad');
    el.removeAttribute('aria-invalid');
    if (el.getAttribute('aria-describedby') === 'm09-err-' + el.name) el.removeAttribute('aria-describedby');
  }

  function clearAll() { [].forEach.call(form.elements, function (el) { if (el.name) clearError(el); }); }

  /* błąd przy polu zamiast dymka; fokus na pierwsze złe pole */
  form.addEventListener('invalid', function (e) {
    if (!mq.matches || !ready) return;
    var el = e.target;
    e.preventDefault();
    showError(el);
    if (!firstBad) {
      firstBad = el;
      setTimeout(function () { try { firstBad.focus(); } catch (x) {} firstBad = null; }, 0);
    }
  }, true);

  function recheck(e) {
    var el = e.target;
    if (el && el.name && el.validity && el.validity.valid && el.getAttribute('aria-invalid') === 'true') clearError(el);
  }
  form.addEventListener('input', recheck);
  form.addEventListener('change', recheck);
  /* home.js po udanej wysyłce robi form.reset(): czyścimy błędy i zwijamy zgodę */
  form.addEventListener('reset', function () { setTimeout(function () { clearAll(); sync(); }, 0); });

  var last = null;
  function apply() {
    var on = mq.matches;
    if (on === last) return; last = on;
    if (on) setup();
    else if (ready) clearAll();
    sync();
  }
  apply();
  if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
  /* zapas: nie każda przeglądarka zgłasza zmianę zapytania przy obrocie lub zmianie okna */
  window.addEventListener('resize', apply);
})();
