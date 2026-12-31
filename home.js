/* Strona główna i podstrona Rehab coach (układ „Tekst i kafle”). Pozostałe podstrony korzystają ze script.js i menu.js. */
(function () {
  var root = document.documentElement, body = document.body;
  var calm = root.classList.contains('no-motion');
  var canAnim = !calm && typeof Element.prototype.animate === 'function';
  var EASE = 'cubic-bezier(0.3, 0, 0.1, 1)';
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }

  /* wejście kafli: zwalniane klatką i zapasowo zegarem */
  function ready() { body.classList.remove('is-loading'); }
  requestAnimationFrame(function () { requestAnimationFrame(ready); }); setTimeout(ready, 150);

  /* FLIP: pomiar, nowy układ, odwrócenie transformacją, odtworzenie.
     Pudełko kafla skaluje się, a jego wnętrze dostaje odwrotną skalę, więc tekst się nie rozciąga.
     Animacje nie zostawiają stylów w elemencie: po zakończeniu albo anulowaniu zostaje gotowy układ. */
  function box(el) { var r = el.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; }
  function stop(el) {
    var a = el._fl; el._fl = null;
    if (a) a.forEach(function (x) { try { x.cancel(); } catch (e) {} });
    el.classList.remove('is-moving');
  }
  function play(it, a, b, dur, delay) {
    if (a.w < 1 || a.h < 1 || b.w < 1 || b.h < 1) return;
    var dx = a.l - b.l, dy = a.t - b.t, sx = a.w / b.w, sy = a.h / b.h;
    var sized = Math.abs(a.w - b.w) > 0.5 || Math.abs(a.h - b.h) > 0.5;
    if (!sized && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
    var cover = it.mode === 'cover', N = sized ? 20 : 1, outer = [], inner = [], k, p, cx, cy, m;
    for (k = 0; k <= N; k++) {
      p = k / N; cx = sx + (1 - sx) * p; cy = sy + (1 - sy) * p;
      outer.push({ offset: p, transformOrigin: '0 0', transform: 'translate(' + (dx * (1 - p)).toFixed(2) + 'px,' + (dy * (1 - p)).toFixed(2) + 'px) scale(' + cx.toFixed(5) + ',' + cy.toFixed(5) + ')' });
      if (sized && it.inner) {
        m = cover ? Math.max(cx, cy) : 1;
        inner.push({ offset: p, transformOrigin: cover ? '50% 20%' : '0 0', transform: 'scale(' + (m / cx).toFixed(5) + ',' + (m / cy).toFixed(5) + ')' });
      }
    }
    var timing = { duration: dur, delay: delay, easing: EASE, fill: 'backwards' };
    var anims = [it.el.animate(outer, timing)];
    if (inner.length) anims.push(it.inner.animate(inner, timing));
    if (sized && it.fade && it.inner) anims.push(it.inner.animate([{ opacity: 0 }, { opacity: 1 }], { duration: dur * 0.5, delay: delay + dur * 0.16, easing: 'ease-out', fill: 'backwards' }));
    it.el._fl = anims; it.el.classList.add('is-moving');
    function end() { if (it.el._fl === anims) stop(it.el); }
    anims[0].onfinish = end; setTimeout(end, dur + delay + 150);
  }
  function flip(items, mutate, o) {
    o = o || {};
    if (!canAnim) { mutate(); return; }
    var first = items.map(function (it) { return box(it.el); });
    items.forEach(function (it) { stop(it.el); });
    mutate();
    var last = items.map(function (it) { return box(it.el); }), c = o.wave ? box(o.wave) : null;
    items.forEach(function (it, i) {
      var d = c ? Math.max(0, (last[i].t - c.t) / c.h * 110 + (last[i].l - c.l) / c.w * 60) : (o.stagger || 0) * i;
      play(it, first[i], last[i], o.dur || 720, Math.round(d));
    });
  }

  /* kafle na pierwszym ekranie */
  var bento = $('#bento'), tiles = bento ? $$('.tile', bento) : [], temat = $('#temat');
  var heroItems = tiles.map(function (t) { var ph = t.classList.contains('t-photo'); return { el: t, inner: $('.tile-in', t), mode: ph ? 'cover' : 'text', fade: !ph }; });
  var sheetMQ = window.matchMedia('(max-width: 719px), (max-height: 560px)'), openTile = null;
  function itemOf(t) { return heroItems[tiles.indexOf(t)]; }
  function pick(v) { if (!temat) return; if (!v) { temat.selectedIndex = 0; return; } for (var i = 0; i < temat.options.length; i++) if (temat.options[i].text === v) temat.selectedIndex = i; }
  function syncLock() {
    var sheet = !!openTile && sheetMQ.matches;
    root.classList.toggle('sheet-open', sheet);
    if (openTile) $('.panel', openTile).setAttribute('aria-modal', sheet ? 'true' : 'false');
  }
  function relayout() { if (bento) bento.style.gridTemplateRows = ''; syncLock(); }
  if (sheetMQ.addEventListener) sheetMQ.addEventListener('change', relayout); else if (sheetMQ.addListener) sheetMQ.addListener(relayout);

  function setOpen(tile, on) {
    var face = $('.face', tile), panel = $('.panel', tile);
    /* wysokości rzędów zostają na czas otwarcia, żeby kafle pod spodem nie przeskakiwały */
    bento.style.gridTemplateRows = on && !sheetMQ.matches ? window.getComputedStyle(bento).gridTemplateRows : '';
    tile.classList.toggle('is-open', on); panel.hidden = !on;
    face.setAttribute('aria-expanded', on ? 'true' : 'false');
    tiles.forEach(function (t) { if (t !== tile) { if (on) t.setAttribute('inert', ''); else t.removeAttribute('inert'); } });
    openTile = on ? tile : null;
    syncLock();
  }
  function keepOnTop(tile) {
    tile.classList.add('is-closing');
    setTimeout(function () { if (tile !== openTile) tile.classList.remove('is-closing'); }, canAnim ? 950 : 0);
  }
  function expand(tile) {
    if (openTile) return;
    var panel = $('.panel', tile);
    flip([itemOf(tile)], function () { setOpen(tile, true); }, { dur: 640 });
    panel.scrollTop = 0; panel.focus({ preventScroll: true });
    if (!sheetMQ.matches) {
      var r = bento.getBoundingClientRect();
      if (r.top < 76 || r.bottom > window.innerHeight) window.scrollTo({ top: Math.max(0, window.pageYOffset + r.top - 76), behavior: calm ? 'auto' : 'smooth' });
    }
  }
  function collapse(tile, back) {
    keepOnTop(tile);
    flip([itemOf(tile)], function () { setOpen(tile, false); }, { dur: 560 });
    if (back) $('.face', tile).focus({ preventScroll: true });
  }
  tiles.forEach(function (t) {
    var face = $('.face', t); if (!face) return;
    face.addEventListener('click', function () { expand(t); });
    var x = $('.x', t); if (x) x.addEventListener('click', function () { collapse(t, true); });
    $$('.panel a[href^="#"]', t).forEach(function (a) { a.addEventListener('click', function () { stop(t); setOpen(t, false); }); });
  });
  document.addEventListener('keydown', function (e) {
    if (!openTile) return;
    if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); collapse(openTile, true); return; }
    if (e.key === 'Tab' && sheetMQ.matches) {
      var panel = $('.panel', openTile), f = $$('a[href], button:not([disabled])', panel), a = document.activeElement;
      if (!f.length) return;
      if (e.shiftKey && (a === f[0] || a === panel || !panel.contains(a))) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (a === f[f.length - 1] || !panel.contains(a))) { e.preventDefault(); f[0].focus(); }
    }
  });

  $$('[data-pick]').forEach(function (a) { a.addEventListener('click', function () {
    pick(a.getAttribute('data-pick'));
    if (temat) setTimeout(function () { try { temat.focus({ preventScroll: true }); } catch (e) {} }, 0);
  }); });
  var celQ = /[?&]cel=([^&#]+)/.exec(location.search); if (celQ) { try { pick(decodeURIComponent(celQ[1].replace(/\+/g, ' '))); } catch (e) {} }

  /* dolny pasek chowa się przy formularzu */
  var hasIO = typeof window.IntersectionObserver === 'function', dock = $('#dock');
  var dockEnd = $('#kontakt') || $('[data-dock-end]');
  if (hasIO && dock && dockEnd) new IntersectionObserver(function (es) { dock.classList.toggle('off', es[0].isIntersecting); }, { rootMargin: '0px 0px -30% 0px' }).observe(dockEnd);

  /* PIERWSZY EKRAN: hasło dopasowane do szerokości, kafle wchodzą dopiero na ekranie */
  var h1 = $('#h1'), hero = $('#hero');
  function fitH() {
    var narrow = window.matchMedia('(max-width: 719px) and (orientation: portrait)').matches;
    root.style.setProperty('--off', Math.round(Math.min(Math.max(hero.getBoundingClientRect().top + (window.pageYOffset || 0), 0), 320)) + 'px');
    h1.style.fontSize = '100px';
    var w = 0; $$(narrow ? '.ln' : '.hrow', h1).forEach(function (el) { w = Math.max(w, el.getBoundingClientRect().width); });
    var cs = window.getComputedStyle(hero), avail = hero.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    if (w < 10 || avail < 10) { h1.style.fontSize = ''; return; }
    var cap = Math.min(window.innerHeight * (narrow ? 0.17 : 0.24), 210);
    h1.style.fontSize = Math.max(40, Math.min(100 * avail / w, cap)).toFixed(1) + 'px';
  }
  if (hero && h1) {
    fitH(); window.addEventListener('resize', fitH); window.addEventListener('load', fitH);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitH);
  }
  function bentoIn() {
    if (!bento || !bento.classList.contains('wait')) return;
    var r = bento.getBoundingClientRect();
    if (calm || (r.top < window.innerHeight * 0.85 && r.bottom > 0)) { bento.classList.remove('wait'); window.removeEventListener('scroll', bentoIn); }
  }
  window.addEventListener('scroll', bentoIn, { passive: true }); window.addEventListener('resize', bentoIn);
  bentoIn();
  /* zapas, gdyby zdarzenie przewijania nie przyszło (karta w tle) */
  var bentoT = setInterval(function () { bentoIn(); if (!bento || !bento.classList.contains('wait')) clearInterval(bentoT); }, 400);

  /* menu na wąskim ekranie */
  var topBar = $('#top'), menuBtn = $('#top-menu');
  if (topBar && menuBtn) {
    var navLinks = $$('.top-nav a', topBar);
    var menuOpen = function () { return menuBtn.getAttribute('aria-expanded') === 'true'; };
    var setMenu = function (on) { topBar.classList.toggle('is-open', on); root.classList.toggle('top-open', on); menuBtn.setAttribute('aria-expanded', on ? 'true' : 'false'); };
    menuBtn.addEventListener('click', function () { setMenu(!menuOpen()); });
    navLinks.forEach(function (a) { a.addEventListener('click', function () { setMenu(false); }); });
    document.addEventListener('keydown', function (e) { if ((e.key === 'Escape' || e.key === 'Esc') && menuOpen()) { setMenu(false); menuBtn.focus(); } });
    document.addEventListener('click', function (e) { if (menuOpen() && !topBar.contains(e.target)) setMenu(false); });
    /* klawiatura: Tab z przycisku Menu wchodzi w listę, a fokus krąży między listą i przyciskiem */
    menuBtn.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab' || !menuOpen() || !navLinks.length) return;
      e.preventDefault(); (e.shiftKey ? navLinks[navLinks.length - 1] : navLinks[0]).focus();
    });
    var navList = $('.top-nav', topBar);
    if (navList) navList.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab' || !menuOpen()) return;
      var i = navLinks.indexOf(document.activeElement);
      if ((!e.shiftKey && i === navLinks.length - 1) || (e.shiftKey && i === 0)) { e.preventDefault(); menuBtn.focus(); }
    });
  }

  /* formularz: wysyłka do skryptu Google Apps Script (Gmail + arkusz Google), patrz apps-script/README.md */
  var FORM_ENDPOINT = 'https://script.google.com/macros/s/AKfycby_h8HNtazMxGJG6s1aeZipsh9MyQ0-s3TrrgJUFI7cJvY3lwoWbsebgM8mqoV6zHQ/exec';
  var form = $('#form'), fmsg = $('#f-msg');
  /* dodatkowo: kopia zgłoszenia do aplikacji trenera (Fitowa, lista „Zainteresowani”), funkcja submit_lead w Supabase.
     Klucz publiczny (publishable), jak w aplikacji. Błąd tej wysyłki niczego nie psuje i nie jest pokazywany. */
  var LEAD_URL = 'https://pmsspumbjsapjqkvjscz.supabase.co/rest/v1/rpc/submit_lead', LEAD_KEY = 'sb_publishable_WTAEHHICN_ZdqJnJTKNUpQ_sGD71FXb';
  function saveLead(f) {
    try {
      var v = function (n) { var el = f.elements[n]; return el && el.value ? String(el.value).trim() : ''; };
      if (v('_honey') || !window.fetch) return;
      var extra = [v('poziom_zaawansowania') && 'Poziom: ' + v('poziom_zaawansowania'), v('forma_wspolpracy') && 'Forma: ' + v('forma_wspolpracy')].filter(Boolean).join('. ');
      fetch(LEAD_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: LEAD_KEY },
        body: JSON.stringify({ p_name: v('name'), p_email: v('email') || null, p_phone: v('telefon') || null, p_goal: v('cel_treningu') || null, p_message: extra || null, p_source: 'strona' })
      }).catch(function () {});
    } catch (e) { /* bez kopii w aplikacji, mail i tak idzie */ }
  }
  if (form) form.addEventListener('submit', function (e) {
    e.preventDefault();
    var btn = $('button[type="submit"]', form), label = btn.textContent;
    function reset() { btn.removeAttribute('aria-busy'); setTimeout(function () { btn.disabled = false; btn.textContent = label; }, 3000); }
    btn.disabled = true; btn.textContent = 'Wysyłam'; btn.setAttribute('aria-busy', 'true'); fmsg.textContent = '';
    var FAIL = 'Nie udało się wysłać. Spróbuj jeszcze raz albo napisz: kontakt@sebastianpalej.pl lub zadzwoń: 534 701 788.';
    var WHY = {
      'zly-email': 'Sprawdź adres e-mail, wygląda na niepełny.',
      'zly-telefon': 'Sprawdź numer telefonu, ma za mało cyfr.',
      'brak-zgody': 'Zaznacz zgodę na przetwarzanie danych.',
      'brak-danych': 'Wpisz imię oraz telefon albo e-mail.',
      'limit': 'Dziś przyszło już dużo zgłoszeń. Zadzwoń: 534 701 788 albo napisz: kontakt@sebastianpalej.pl.'
    };
    saveLead(form);
    var ctl = window.AbortController ? new AbortController() : null, timer = ctl && setTimeout(function () { ctl.abort(); }, 20000);
    fetch(FORM_ENDPOINT, { method: 'POST', body: new URLSearchParams(new FormData(form)), signal: ctl ? ctl.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error('bad status'); return res.json(); })
      .then(function (data) {
        if (!data || data.ok !== true) { var err = new Error('script error'); err.why = data && WHY[data.error]; throw err; }
        btn.textContent = 'Wysłane';
        fmsg.textContent = 'Dziękuję, mam Twoje zgłoszenie. Odezwę się w ciągu 24 godzin.';
        form.reset();
      })
      .catch(function (err) { fmsg.textContent = (err && err.why) || FAIL; })
      .then(function () { if (timer) clearTimeout(timer); reset(); });
  });

  /* kroki układają się po kolei, pozostałe kafle odsłaniają się przy przewijaniu */
  var steps = $('#steps'), stepEls = steps ? $$('.step', steps) : [], stepItems = stepEls.map(function (el) { return { el: el, inner: null }; });
  /* na telefonie kroki stoją jeden pod drugim: bez przestawiania, każdy odsłania się osobno */
  var stacked = !!steps && window.matchMedia('(max-width: 859px)').matches;
  if (stacked) { steps.classList.add('is-sorted'); stepEls.forEach(function (el) { el.classList.add('rv'); }); }
  function show(el) {
    if (el._shown) return; el._shown = true;
    if (el === steps) flip(stepItems, function () { steps.classList.add('is-sorted'); }, { dur: 900, stagger: 90 });
    else el.classList.add('in');
  }
  var targets = $$('.rv').concat(steps && !stacked ? [steps] : []);
  if (calm || typeof window.IntersectionObserver !== 'function') { targets.forEach(show); return; }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { show(e.target); io.unobserve(e.target); } });
  }, { threshold: 0.2 });
  targets.forEach(function (el) { io.observe(el); });
  /* zapas, gdyby obserwator nie zadziałał (karta w tle) */
  function sweep() {
    var vh = window.innerHeight, left = 0;
    targets.forEach(function (el) {
      if (el._shown) return;
      var r = el.getBoundingClientRect();
      if (r.top < vh * 0.85 && r.bottom > 0) { show(el); io.unobserve(el); } else left++;
    });
    if (!left) window.removeEventListener('scroll', sweep);
  }
  window.addEventListener('scroll', sweep, { passive: true });
  setTimeout(sweep, 1200);
})();

/* COOKIE CONSENT + WARUNKOWE LADOWANIE GOOGLE ANALYTICS */
(function () {
  'use strict';

  var CONSENT_KEY = 'cookie_consent';
  function readConsent() {
    try { var v = localStorage.getItem(CONSENT_KEY); if (v) return v; } catch (e) {}
    var m = /(?:^|; )cookie_consent=(accepted|rejected)/.exec(document.cookie); return m ? m[1] : null;
  }
  function saveConsent(v) {
    try { localStorage.setItem(CONSENT_KEY, v); return; } catch (e) {}
    document.cookie = CONSENT_KEY + '=' + v + '; Max-Age=31536000; path=/; SameSite=Lax';
  }
  var GA_ID = 'G-1C15FJWJRJ';
  var banner = document.getElementById('cookie-banner');
  var acceptBtn = document.getElementById('cookie-accept');
  var rejectBtn = document.getElementById('cookie-reject');

  function loadAnalytics() {
    if (window.gaScriptLoaded) return;
    window.gaScriptLoaded = true;
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(script);
    window.dataLayer = window.dataLayer || [];
    function gtag() { window.dataLayer.push(arguments); }
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', GA_ID);
  }

  function showBanner() {
    if (banner) banner.classList.add('visible');
  }

  function hideBanner() {
    if (banner) banner.classList.remove('visible');
  }

  var consent = null;
  consent = readConsent();

  if (consent === 'accepted') {
    loadAnalytics();
  } else if (consent !== 'rejected') {
    showBanner();
  }

  if (acceptBtn) {
    acceptBtn.addEventListener('click', function () {
      saveConsent('accepted');
      loadAnalytics();
      hideBanner();
    });
  }
  function deleteGaCookies() {
    var names = document.cookie.split(';');
    var hosts = [location.hostname, '.' + location.hostname];
    var parts = location.hostname.split('.');
    if (parts.length > 2) hosts.push('.' + parts.slice(-2).join('.'));
    names.forEach(function (c) {
      var name = c.split('=')[0].replace(/^\s+|\s+$/g, '');
      if (name === '_ga' || name.indexOf('_ga_') === 0 || name === '_gid') {
        hosts.forEach(function (h) {
          document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; domain=' + h;
        });
        document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
      }
    });
  }

  if (rejectBtn) {
    rejectBtn.addEventListener('click', function () {
      var hadAnalytics = !!window.gaScriptLoaded;
      saveConsent('rejected');
      deleteGaCookies();
      hideBanner();
      // wycofanie zgody: przeładuj, żeby skrypt Analytics przestał działać w tej karcie
      if (hadAnalytics) location.reload();
    });
  }

  document.querySelectorAll('.cookie-manage-link').forEach(function (link) {
    link.addEventListener('click', function (e) {
      e.preventDefault();
      try { localStorage.removeItem(CONSENT_KEY); } catch (err) {}
      document.cookie = CONSENT_KEY + '=; Max-Age=0; path=/; SameSite=Lax';
      showBanner();
      if (rejectBtn) rejectBtn.focus();
    });
  });
})();
