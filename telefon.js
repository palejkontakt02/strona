/* Interaktywny telefon z podglądem aplikacji Fitowa.
   Przykładowe dane, nic nie jest nigdzie wysyłane ani zapisywane.
   data-fone="basic": strona główna, data-fone="full": podstrona Aplikacja (dodatkowe ekrany). */
(function () {
  var root = document.querySelector('.fone[data-fone]'); if (!root) return;
  var full = root.getAttribute('data-fone') === 'full';
  var scope = root.closest('section') || document;
  function $(s, r) { return (r || root).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || root).querySelectorAll(s)); }
  var calm = document.documentElement.classList.contains('no-motion');
  var CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

  /* ---------- ekrany ---------- */
  function scale(attr, from, val) {
    var h = ''; for (var n = from; n <= 10; n++) h += '<button type="button" ' + attr + '="' + n + '" aria-pressed="' + (val === n) + '">' + n + '</button>';
    return h;
  }
  function macro(name, unit, val, goal, p) {
    return '<button type="button" class="fn-macro" data-info="W aplikacji wpisujesz tu sumy z dnia."><span>' + name + ' <i>(' + unit + ')</i></span><b>' + val + '</b><span class="fn-prog" style="--p:' + p + '"></span><small>cel ' + goal + '</small></button>';
  }
  var T = [
    '<div class="fone-screen">',
    '<div class="fone-status" aria-hidden="true"><span>9:41</span><span class="fone-island"></span><span class="fone-batt"></span></div>',
    '<div class="fone-views">',

    '<section class="fv" data-v="dzis">',
    '<p class="fn-date" id="fn-date">Dziś</p>',
    '<div class="fn-card">',
    '<div class="fn-row"><span class="fn-chip" id="fn-chip">Trening na dziś</span><span class="fn-ring" id="fn-ring"><span><b id="fn-ring-n">8</b>/12</span></span></div>',
    '<div class="fn-title">A. Dół ciała</div><div class="fn-sub">ok. 60 min</div><div class="fn-meta">3 ćwiczenia · trening 9 z 12</div>',
    '<button class="fn-primary" type="button" id="fn-start" data-go="player"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8-14 8z"/></svg><span id="fn-start-t">Start samodzielnie</span></button>',
    '<button class="fn-link" type="button" id="fn-move" data-info="W aplikacji przeniesiesz trening na inny dzień.">Przenieś na inny dzień</button>',
    '</div>',
    full ? '<div class="fn-card" id="fn-ci"></div>' : '',
    '<div class="fn-card"><div class="fn-row"><span class="fn-chip">Wizyta z trenerem</span><span class="fn-chip is-ok" id="fn-visit-ok1" hidden>Potwierdzona</span></div><div class="fn-strong" style="margin-top:6px">jutro, 17:00 <span class="fn-meta">· Studio</span></div></div>',
    full ? '<div class="fn-card" id="fn-hab"></div>' : '',
    full ? '<div class="fn-card" id="fn-food"><div class="fn-strong">Jedzenie dziś</div><div class="fn-meta">Wpisz sumy z dnia albo dodaj zrzut ekranu.</div><div class="fn-food">' +
      macro('Kalorie', 'kcal', '1 850', '2 300', 80) + macro('Białko', 'g', '120', '150', 80) + macro('Tłuszcze', 'g', '62', '75', 83) + macro('Węglowodany', 'g', '205', '250', 82) + '</div></div>' : '',
    full ? '<div class="fn-actions fn-actions-2"><button class="fn-sec" type="button" data-info="W aplikacji dodasz własny trening spoza planu.">+ Trening własny</button><button class="fn-sec" type="button" data-go="bieg">+ Dodaj bieg</button></div>' : '',
    '<div class="fn-pair"><div class="fn-tile"><span>Ostatnie 7 dni</span><b id="fn-week">2</b><small>treningi</small></div><div class="fn-tile"><span>Seria z planem</span><b>10</b><small>tygodni z rzędu</small></div></div>',
    '</section>',

    '<section class="fv fv-run" data-v="player" id="fn-player" hidden></section>',

    '<section class="fv fv-run" data-v="finish" hidden><div class="fn-scroll">',
    '<div class="fn-nav"><button type="button" data-go="player">‹ Wróć do treningu</button></div><div class="fn-h1">Koniec treningu</div>',
    '<div class="fn-card">',
    '<div class="fn-q"><div class="fn-q-t">Jak ciężki był cały trening?</div><div class="fn-meta">0 = odpoczynek · 10 = maksimum</div><div class="fn-scale" id="fn-rpe" role="group" aria-label="Wysiłek 0 do 10"></div></div>',
    '<div class="fn-q"><div class="fn-q-t">Ból / dyskomfort</div><div class="fn-meta">0 = brak · 10 = bardzo silny</div><div class="fn-scale" id="fn-pain" role="group" aria-label="Ból 0 do 10"></div>',
    '<div class="fn-meta" id="fn-pain-where" style="margin-top:8px" hidden>Gdzie boli? W aplikacji zaznaczysz to na sylwetce, a ja zobaczę to przed kolejnym treningiem.</div></div>',
    '<div class="fn-q"><div class="fn-q-t">Notatka dla trenera</div><button class="fn-note" type="button" data-info="W aplikacji dopiszesz tu kilka słów dla mnie.">Co poszło dobrze, co bolało?</button></div>',
    '</div></div><div class="fn-foot"><button class="fn-primary" type="button" id="fn-save">Zapisz trening</button></div></section>',

    '<section class="fv fv-run" data-v="done" hidden><div class="fn-scroll">',
    '<div class="fn-done-top"><span class="fn-done-ic" aria-hidden="true">' + CHECK + '</span><div class="fn-h1">Trening zakończony</div><div class="fn-meta">A. Dół ciała · dziś</div></div>',
    '<div class="fn-tiles" id="fn-done-stats"></div>',
    '<div class="fn-card" style="margin-top:10px"><div class="fn-eyebrow" id="fn-cmp-h">W porównaniu z poprzednim razem</div><div style="margin-top:4px" id="fn-cmp"></div></div>',
    '<div class="fn-card" id="fn-done-pr" hidden><div class="fn-eyebrow">Nowy rekord</div><div class="fn-pr-row"><span>Przysiad ze sztangą</span><b>5 × 80 kg</b></div></div>',
    '</div><div class="fn-foot"><button class="fn-primary" type="button" id="fn-ok">Gotowe</button></div></section>',

    full ? '<section class="fv fv-run" data-v="bieg" hidden><div class="fn-scroll" id="fn-bieg"></div><div class="fn-foot"><button class="fn-primary" type="button" id="fn-run-save">Zapisz bieg</button></div></section>' : '',

    '<section class="fv" data-v="postepy" hidden>',
    '<div class="fn-h1">Postępy</div>',
    '<div class="fn-card"><div class="fn-strong">Seria z planem</div><div class="fn-streak"><b>10</b><span><span class="fn-strong">tygodni z rzędu</span><br><span class="fn-meta">z wykonanym planem</span></span></div></div>',
    '<div class="fn-card"><div class="fn-strong">Ostatnie 7 dni</div><div class="fn-tiles">',
    '<div class="fn-tile"><span>Treningi</span><b id="fn-p-tr">2</b><small>poprzednio: 3</small></div>',
    '<div class="fn-tile"><span>Czas</span><b id="fn-p-time">2 h 05</b><small>poprzednio: 3 h 10</small></div>',
    '<div class="fn-tile"><span>Podniesione łącznie</span><b id="fn-p-t">6,4 t</b><small>poprzednio: 9,5 t</small></div>',
    '<div class="fn-tile"><span>Serie robocze</span><b id="fn-p-sets">22</b><small>poprzednio: 33</small></div>',
    '</div><div class="fn-bars" id="fn-bars" aria-hidden="true"></div><div class="fn-days" id="fn-days" aria-hidden="true"></div></div>',
    '<div class="fn-card"><div class="fn-strong">Rekordy miesiąca</div><div class="fn-list">',
    '<div class="fn-li"><span>Przysiad ze sztangą <span class="fn-chip is-ok" id="fn-pr-new" hidden>nowy</span></span><b id="fn-pr">5 × 77,5 kg</b></div>',
    '<div class="fn-li"><span>Wyciskanie leżąc</span><b>5 × 60 kg</b></div></div></div>',
    '<div class="fn-card"><div class="fn-strong">Kamienie milowe</div><div class="fn-list">',
    '<div class="fn-li"><span>25 treningów</span><b id="fn-m1">20/25</b></div><div class="fn-prog" id="fn-m1p" style="--p:80"></div>',
    '<div class="fn-li"><span>100 t podniesione łącznie</span><b id="fn-m2">91,7/100 t</b></div><div class="fn-prog" id="fn-m2p" style="--p:91.7"></div></div></div>',
    full ? '<div class="fn-card" id="fn-body"></div>' : '',
    '</section>',

    '<section class="fv" data-v="historia" hidden>',
    '<div class="fn-h1">Historia</div>',
    '<div class="fn-card"><div class="fn-row"><span class="fn-strong">Ostatnie 5 tygodni</span><span class="fn-meta" id="fn-count"></span></div><div class="fn-cal" id="fn-cal"></div>',
    '<div class="fn-legend"><span><i style="background:var(--f-ok-bg)"></i>zrobiony</span><span><i style="box-shadow:inset 0 0 0 1.5px #111"></i>dziś</span><span><i style="border-bottom:2px solid #111;border-radius:0"></i>w planie</span></div></div>',
    '<div class="fn-card"><div class="fn-strong">Historia treningów</div><div id="fn-hist"></div></div>',
    '</section>',

    '<section class="fv" data-v="trener" hidden>',
    '<div class="fn-h1">Trener</div>',
    '<div class="fn-card fn-coach"><span class="fn-avatar" aria-hidden="true">SP</span><span><span class="fn-strong">Sebastian Palej</span><br><span class="fn-meta">Twój trener</span></span><button class="fn-sec" type="button" data-info="W aplikacji zadzwonisz do mnie jednym dotknięciem.">Zadzwoń</button></div>',
    '<div class="fn-card" id="fn-visits"><div class="fn-row"><span class="fn-strong">Najbliższe wizyty</span><span class="fn-chip is-ok" id="fn-visit-ok2" hidden>Potwierdzona</span></div>',
    '<div class="fn-visit"><b>17:00</b><span><span class="fn-strong" style="font-size:15px">Jutro</span><br><span class="fn-meta">Studio</span></span></div>',
    '<div class="fn-actions"><button class="fn-sec is-dark" type="button" id="fn-confirm">Potwierdzam</button><button class="fn-sec" type="button" data-info="Odwołanie min. 24 h przed wizytą: trening nie przepada.">Odwołaj</button><button class="fn-sec" type="button" data-info="W aplikacji dodasz wizytę do swojego kalendarza.">Do kalendarza</button></div></div>',
    '<div class="fn-card"><div class="fn-strong">Rozmowa z trenerem</div><div class="fn-chat" id="fn-chat"></div><div class="fn-quick" id="fn-quick"></div></div>',
    '</section>',

    '</div>',
    '<div class="fn-rest" id="fn-rest" hidden><span class="fn-rest-ring" id="fn-rest-ring" aria-hidden="true"></span><span class="fn-rest-t"><small>Przerwa</small><b id="fn-rest-time">2:00</b></span>',
    '<button type="button" data-rest="-15" aria-label="Skróć przerwę o 15 sekund">-15</button><button type="button" data-rest="15" aria-label="Wydłuż przerwę o 15 sekund">+15</button><button type="button" class="fn-rest-skip" data-rest="skip">Pomiń</button></div>',
    '<nav class="fn-tabs" id="fn-tabs" aria-label="Menu aplikacji">',
    '<button type="button" data-go="dzis" aria-current="page"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>Dziś</button>',
    '<button type="button" data-go="postepy"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8M15 7h6v6"/></svg>Postępy</button>',
    '<button type="button" data-go="historia"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>Historia</button>',
    '<button type="button" data-go="trener"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>Trener</button>',
    '</nav>',
    '<div class="fn-toast" id="fn-toast" role="status" hidden></div>',
    '</div>'
  ];
  root.innerHTML = T.join('');

  var views = $$('.fv'), tabsBar = $('#fn-tabs'), tabs = $$('button', tabsBar), player = $('#fn-player');
  var chapters = Array.prototype.slice.call(scope.querySelectorAll('.app-ch'));
  var hintEl = scope.querySelector('.app-hint'), resetBtn = scope.querySelector('.app-reset');
  var restBox = $('#fn-rest'), restTime = $('#fn-rest-time'), restRing = $('#fn-rest-ring'), toast = $('#fn-toast');

  /* ---------- przykładowe dane ---------- */
  /* trening; poprzednim razem było 2522,5 kg w 7 seriach */
  var plan = [
    { l: 'A', n: 'Przysiad ze sztangą', rest: 120, kg: 80, r: 5, sets: 3, last: 'ostatnio 77,5 kg × 5' },
    { l: 'B', n: 'Martwy ciąg rumuński', rest: 90, kg: 70, r: 8, sets: 2, last: 'ostatnio 67,5 kg × 8' },
    { l: 'C', n: 'Wykroki z hantlami', rest: 60, kg: 16, r: 10, sets: 2, last: 'ostatnio 14 kg × 10' }
  ];
  var PREV_KG = 2522.5, MINUTES = 58;
  var total = plan.reduce(function (a, e) { return a + e.sets; }, 0);
  var CI = [['sleep', 'Sen'], ['energy', 'Energia'], ['muscle', 'Mięśnie'], ['stress', 'Spokój'], ['mood', 'Nastrój']];
  var HAB = ['8 000 kroków', '2 litry wody', 'Rozciąganie 10 minut'];
  var WEIGHTS = [80.5, 80.1, 79.8, 79.9, 79.3, 79.0, 78.7, 78.4];
  var KM = [3, 5, 8, 10];
  var QUICK = ['Mogę przyjść 15 minut później?', 'Kolano dziś bez bólu.'];
  var TIPS = {
    ci: 'Zaznacz pięć odpowiedzi i zapisz. Dzięki temu dopasowuję trening.',
    hab: 'Odhacz zadanie. Kółko pokazuje, ile zostało na dziś.',
    body: 'Dodaj pomiar i zobacz, jak zmienia się wykres.',
    visits: 'Potwierdź wizytę albo odwołaj ją na czas.'
  };

  var st;
  function fresh() {
    return { view: 'dzis', ch: 0, tip: null, ex: 0, done: {}, fresh: null, saved: false, rpe: null, pain: 0, rest: 0, restFull: 0, timer: null,
      visitOk: false, sent: [], ci: {}, ciSaved: false, hab: [0], habP: 33.3, w: null, wNew: 78.2, adding: false, runF: { km: 5, sec: 1650, rpe: null }, run: null };
  }
  function doneCount() { return Object.keys(st.done).length; }
  function exDone(i) { var n = 0; for (var k = 0; k < plan[i].sets; k++) if (st.done[i + '-' + k]) n++; return n; }
  function liftedKg() { var kg = 0; Object.keys(st.done).forEach(function (k) { var e = plan[+k.split('-')[0]]; kg += e.kg * e.r; }); return kg; }
  function hasPr() { return exDone(0) > 0; }
  function mmss(s) { return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function nf(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '); }
  function dec(n) { return n.toFixed(1).replace('.', ','); }
  function hm(min) { return Math.floor(min / 60) + ' h ' + ('0' + (min % 60)).slice(-2); }
  function signed(d, unit) { return Math.abs(d) < 0.05 ? 'bez zmian' : (d > 0 ? '+' : '-') + dec(Math.abs(d)) + ' ' + unit; }

  /* dzisiejsza data: wszystko liczone od dziś, żeby pokaz był zawsze aktualny */
  var now = new Date(), Y = now.getFullYear(), M = now.getMonth(), D = now.getDate();
  var WD = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
  function ago(n) { return new Date(Y, M, D - n); }
  function dm(n) { var d = ago(n); return d.getDate() + '.' + ('0' + (d.getMonth() + 1)).slice(-2); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* liczby, które rosną od zera do wyniku */
  function countUp(el, to, fmt) {
    if (calm || !window.requestAnimationFrame) { el.textContent = fmt(to); return; }
    var t0 = null;
    function step(t) { if (t0 === null) t0 = t; var p = Math.min(1, (t - t0) / 800), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(step); }
    el.textContent = fmt(0); requestAnimationFrame(step);
  }

  /* komunikat na ekranie telefonu */
  var toastT;
  function say(text) { toast.textContent = text; toast.hidden = false; clearTimeout(toastT); toastT = setTimeout(function () { toast.hidden = true; }, 2600); }

  /* podpowiedź pod telefonem: co teraz zrobić */
  function guide() {
    var v = st.view, t;
    if (st.tip) t = st.tip;
    else if (v === 'dzis') t = st.saved ? 'Trening zapisany. Zajrzyj do Postępów i Historii.' : (doneCount() ? 'Dotknij „Wróć do treningu”.' : 'Dotknij „Start samodzielnie” i przejdź przez trening.');
    else if (v === 'player') {
      var left = plan[st.ex].sets - exDone(st.ex), lastEx = st.ex === plan.length - 1;
      t = st.timer ? 'Trwa przerwa. Możesz ją skrócić albo pominąć.' : left ? 'Odhacz serię. Ruszy odliczanie przerwy.' : lastEx ? 'Wszystkie serie zrobione. Zakończ trening.' : 'Ćwiczenie zrobione. Przejdź do następnego.';
    }
    else if (v === 'finish') t = 'Oceń trening i zapisz go. Zobaczę to u siebie.';
    else if (v === 'done') t = 'Takie podsumowanie dostajesz po każdym treningu.';
    else if (v === 'bieg') t = 'Wybierz dystans i czas, potem zapisz bieg.';
    else if (v === 'postepy') t = 'Postępy liczą się same z zapisanych treningów.';
    else if (v === 'historia') t = 'Zielone dni to zrobione treningi, podkreślone to plan.';
    else t = 'Tu potwierdzasz wizyty i piszesz do mnie.';
    if (hintEl && hintEl.textContent !== t) hintEl.textContent = t;
  }
  function used() { root.classList.add('is-used'); if (resetBtn) resetBtn.hidden = false; }

  /* ---------- trening ---------- */
  function drawRest() { restTime.textContent = mmss(st.rest); restRing.style.setProperty('--fp', st.restFull ? st.rest / st.restFull * 100 : 0); }
  function stopRest() { clearInterval(st.timer); st.timer = null; restBox.hidden = true; player.classList.remove('has-rest'); }
  function startRest(sec) {
    stopRest(); st.rest = st.restFull = sec; restBox.hidden = false; player.classList.add('has-rest'); drawRest();
    st.timer = setInterval(function () {
      st.rest -= 1;
      if (st.rest <= 0) { stopRest(); say('Koniec przerwy. Czas na serię.'); if (st.view === 'player') renderPlayer(); return; }
      drawRest();
    }, 1000);
  }

  /* odtwarzacz: jedno ćwiczenie na ekran */
  function renderPlayer(reset) {
    var e = plan[st.ex], lastEx = st.ex === plan.length - 1, left = e.sets - exDone(st.ex), cued = false, h = '<div class="fn-scroll">';
    h += '<div class="fn-nav"><button type="button" data-go="dzis">‹ Wróć</button></div>';
    h += '<div class="fn-h1" style="margin-bottom:2px">A. Dół ciała</div>';
    h += '<div class="fn-meta" style="margin-left:2px">Tydzień 3 · ' + doneCount() + '/' + total + ' serii roboczych</div>';
    h += '<div class="fn-segs">' + plan.map(function (x, i) { return '<i class="' + (exDone(i) === x.sets ? 'is-ok' : i === st.ex ? 'is-on' : '') + '"></i>'; }).join('') + '<span>Ćwiczenie ' + (st.ex + 1) + ' z ' + plan.length + '</span></div>';
    h += '<div class="fn-card"><div class="fn-ex-h"><span class="fn-badge">' + e.l + '</span>' + e.n + '</div>';
    h += '<div class="fn-meta" style="margin-top:4px">przerwa ' + mmss(e.rest) + ' min · Robocze ' + e.sets + ' × ' + e.r + '</div>';
    h += '<div class="fn-cols"><span></span><span>kg</span><span>powt.</span><span></span></div>';
    for (var i = 0; i < e.sets; i++) {
      var key = st.ex + '-' + i, on = !!st.done[key], cue = !on && !cued && !st.timer; if (cue) cued = true;
      h += '<div class="fn-set' + (on ? ' is-done' : '') + (st.fresh === key ? ' is-new' : '') + '"><span class="fn-no">' + (i + 1) + '</span>';
      h += '<button type="button" class="fn-field" data-info="W aplikacji wpisujesz tu swój ciężar." aria-label="Ciężar: ' + e.kg + ' kg">' + String(e.kg).replace('.', ',') + '</button>';
      h += '<button type="button" class="fn-field" data-info="W aplikacji wpisujesz tu swoje powtórzenia." aria-label="Powtórzenia: ' + e.r + '">' + e.r + '</button>';
      h += '<button type="button" class="fn-check' + (cue ? ' is-cue' : '') + '" data-set="' + i + '" aria-pressed="' + on + '" aria-label="Zalicz serię ' + (i + 1) + '">' + CHECK + '</button></div>';
    }
    st.fresh = null;
    h += '<div class="fn-last">' + e.last + '</div></div>';
    if (!lastEx) h += '<div class="fn-card fn-nextex">Dalej <b>' + plan[st.ex + 1].n + '</b></div>';
    var rest = total - doneCount();
    h += '</div><div class="fn-foot"><button type="button" class="fn-primary' + (!left ? ' is-cue' : '') + '" data-next>' + (lastEx ? (rest ? 'Zakończ trening (jeszcze ' + rest + ' ' + (rest === 1 ? 'seria' : rest < 5 ? 'serie' : 'serii') + ')' : 'Zakończ trening') : 'Następne ćwiczenie') + '</button></div>';
    var old = $('.fn-scroll', player), y = old && !reset ? old.scrollTop : 0; player.innerHTML = h; $('.fn-scroll', player).scrollTop = y;
    guide();
  }
  function drawScale(id, attr, val) { var el = $(id); el.innerHTML = scale(attr, 0, val); el.classList.remove('is-missing'); }

  /* ekran „Trening zakończony" */
  function renderDone() {
    var kg = liftedKg(), n = doneCount(), pr = hasPr(), diff = Math.round(kg - PREV_KG), ds = n - total;
    $('#fn-done-stats').innerHTML = '<div class="fn-tile is-white"><span>Czas</span><b>' + MINUTES + ' <small>min</small></b></div>' +
      '<div class="fn-tile is-white"><span>Podniesione łącznie</span><b><em id="fn-done-kg">0</em> <small>kg</small></b></div>' +
      '<div class="fn-tile is-white"><span>Serie</span><b>' + n + '</b></div>' +
      (pr ? '<div class="fn-tile is-white is-pr"><span>Rekordy</span><b>1</b></div>' : '');
    countUp($('#fn-done-kg'), kg, nf);
    $('#fn-cmp').innerHTML = 'Podniesione łącznie <b>' + (diff ? (diff > 0 ? '+' : '-') + nf(Math.abs(diff)) + ' kg' : 'bez zmian') + '</b> · serie <b>' + (ds ? String(ds) : 'bez zmian') + '</b>';
    $('#fn-done-pr').hidden = !pr;
  }

  /* ---------- ekrany tylko na podstronie Aplikacja ---------- */
  /* samopoczucie: pięć skal 1-5, potem wynik i krótka rada */
  function renderCi() {
    var el = $('#fn-ci'); if (!el) return; var h = '';
    if (st.ciSaved) {
      var sum = 0; CI.forEach(function (c) { sum += st.ci[c[0]]; });
      var r = sum / CI.length, d = r - 4, a;
      a = r <= 2.5 ? ['is-warn', 'słabo', 'Zrób lżej: mniej serii albo mniejszy ciężar. Ból lub zawroty głowy: nie trenuj i napisz do trenera.']
        : d >= 0.25 ? ['is-ok', 'lepiej niż zwykle', 'Jesteś w formie. Trenuj zgodnie z planem.']
        : d > -0.25 ? ['', 'jak zwykle', 'Trenuj zgodnie z planem.']
        : d > -0.5 ? ['', 'trochę gorzej', 'Nie forsuj ciężarów, jeśli serie idą ciężko.']
        : ['is-warn', 'gorzej niż zwykle', 'Zrób lżej: mniej serii albo mniejszy ciężar i daj znać trenerowi.'];
      h = '<div class="fn-row"><span class="fn-eyebrow">Samopoczucie dziś</span><button type="button" class="fn-text" data-ci-edit>zmień</button></div>' +
        '<div class="fn-ready"><b>' + dec(r) + '</b><span class="fn-meta">/ 5</span><span class="fn-chip ' + a[0] + '">' + a[1] + '</span></div><div class="fn-meta">' + a[2] + '</div>';
    } else {
      h = '<div class="fn-strong">Jak się dziś czujesz?</div><div class="fn-meta">1 = źle · 5 = świetnie</div>';
      CI.forEach(function (c) {
        h += '<div class="fn-ci-row"><span>' + c[1] + '</span><span class="fn-scale5" role="group" aria-label="' + c[1] + '">';
        for (var v = 1; v <= 5; v++) h += '<button type="button" data-ci="' + c[0] + ':' + v + '" aria-pressed="' + (st.ci[c[0]] === v) + '" aria-label="' + c[1] + ' ' + v + '">' + v + '</button>';
        h += '</span></div>';
      });
      h += '<button type="button" class="fn-primary" data-ci-save>Zapisz</button>';
    }
    el.innerHTML = h;
  }
  /* zadania od trenera na dziś */
  function renderHab() {
    var el = $('#fn-hab'); if (!el) return; var n = st.hab.length, left = HAB.length - n, p = n / HAB.length * 100;
    var h = '<div class="fn-hab-head"><span class="fn-ring fn-ring-lg" style="--fp:' + st.habP + '"><span><b>' + n + '</b>/' + HAB.length + '</span></span><span><span class="fn-eyebrow">Na dziś od trenera</span><br><span class="fn-strong">' + (left ? 'Zostało ' + left + ' z ' + HAB.length : 'Wszystko zrobione') + '</span><br><span class="fn-meta">Ostatnie 7 dni: wszystko w 5 z 7 dni</span></span></div>';
    HAB.forEach(function (t, i) { var on = st.hab.indexOf(i) > -1; h += '<button type="button" class="fn-hab' + (on ? ' is-on' : '') + '" data-hab="' + i + '" aria-pressed="' + on + '"><span class="fn-hab-c" aria-hidden="true">' + (on ? CHECK : '') + '</span>' + t + '</button>'; });
    el.innerHTML = h; st.habP = p;
    var ring = $('.fn-ring', el); setTimeout(function () { ring.style.setProperty('--fp', p); }, 30);
  }
  /* waga i talia: wykres z cotygodniowych pomiarów i własny wpis */
  function renderBody() {
    var el = $('#fn-body'); if (!el) return;
    var pts = st.w !== null ? WEIGHTS.concat([st.w]) : WEIGHTS, last = pts[pts.length - 1], n = pts.length;
    var min = Math.min.apply(null, pts) - 0.3, max = Math.max.apply(null, pts) + 0.3, path = '', x = 0, y = 0;
    pts.forEach(function (v, i) { x = 6 + i * (268 / (n - 1)); y = 8 + (max - v) / (max - min) * 64; path += (i ? ' L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); });
    var h = '<div class="fn-strong">Pomiary</div><div class="fn-kpis"><div><span class="fn-meta">Waga</span><b>' + dec(last) + ' kg</b><span class="fn-oktext">' + signed(last - WEIGHTS[0], 'kg') + ' od ' + dm(56) + '</span></div>' +
      '<div><span class="fn-meta">Talia</span><b>86 cm</b><span class="fn-oktext">-3,0 cm od ' + dm(56) + '</span></div></div>';
    h += '<svg class="fn-chart" viewBox="0 0 280 80" role="img" aria-label="Wykres wagi z ostatnich tygodni"><path d="' + path + '"/><circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="4"/></svg>';
    h += '<div class="fn-meta">Dzienne wahania 1 do 2 kg to woda i jedzenie. Patrz na kierunek, nie na jeden dzień.</div>';
    if (st.adding) h += '<div class="fn-add"><div class="fn-q-t">Nowy pomiar</div><div class="fn-meta">Waga (kg)</div><div class="fn-step"><button type="button" data-w="-0.1" aria-label="Mniej o 0,1 kg">-</button><b>' + dec(st.wNew) + '</b><button type="button" data-w="0.1" aria-label="Więcej o 0,1 kg">+</button></div><button type="button" class="fn-primary" data-w-save>Zapisz pomiar</button></div>';
    else h += '<button type="button" class="fn-sec fn-block" data-w-add>+ Dodaj pomiar</button>';
    el.innerHTML = h;
  }
  /* bieg: szybki wpis */
  function renderRun() {
    var el = $('#fn-bieg'); if (!el) return; var r = st.runF, y = el.scrollTop;
    var h = '<div class="fn-nav"><button type="button" data-go="dzis">‹ Wróć</button></div><div class="fn-h1">Bieg</div><div class="fn-card">';
    h += '<div class="fn-q"><div class="fn-q-t">Dystans (km)</div><div class="fn-chips">' + KM.map(function (k) { return '<button type="button" data-km="' + k + '" aria-pressed="' + (r.km === k) + '">' + k + '</button>'; }).join('') + '</div></div>';
    h += '<div class="fn-q"><div class="fn-q-t">Czas</div><div class="fn-step"><button type="button" data-sec="-30" aria-label="Krócej o 30 sekund">-</button><b>' + mmss(r.sec) + '</b><button type="button" data-sec="30" aria-label="Dłużej o 30 sekund">+</button></div><div class="fn-meta" style="margin-top:6px">Tempo ' + mmss(Math.round(r.sec / r.km)) + ' /km</div></div>';
    h += '<div class="fn-q"><div class="fn-q-t">Wysiłek</div><div class="fn-meta">1 = bardzo lekko · 10 = maksymalnie</div><div class="fn-scale fn-scale10" role="group" aria-label="Wysiłek 1 do 10">' + scale('data-run-rpe', 1, r.rpe) + '</div></div></div>';
    el.innerHTML = h; el.scrollTop = y;
  }

  /* rozmowa z trenerem: gotowe wiadomości zamiast pisania */
  function buildChat(isNew) {
    var h = '<div class="fn-msg">Dobra robota na ostatnim treningu. Dziś dokładamy 2,5 kg do przysiadu.<small>Sebastian</small></div><div class="fn-msg is-me">Super, działam.</div>';
    st.sent.forEach(function (i, k) { h += '<div class="fn-msg is-me' + (isNew && k === st.sent.length - 1 ? ' is-new' : '') + '">' + QUICK[i] + '<small>wysłano</small></div>'; });
    $('#fn-chat').innerHTML = h;
    var q = ''; QUICK.forEach(function (t, i) { if (st.sent.indexOf(i) < 0) q += '<button type="button" data-msg="' + i + '">' + t + '</button>'; });
    $('#fn-quick').innerHTML = q;
  }

  /* kalendarz z pięciu tygodni, słupki z siedmiu dni i lista treningów */
  var past = [{ d: 2, n: 'B. Góra ciała', m: '5 ćwiczeń · 62 min · wysiłek 6/10' }, { d: 4, n: 'A. Dół ciała', m: '3 ćwiczenia · 55 min · wysiłek 7/10' }, { d: 7, n: 'B. Góra ciała', m: '5 ćwiczeń · 64 min · wysiłek 6/10' }, { d: 9, n: 'A. Dół ciała', m: '3 ćwiczenia · 57 min · wysiłek 7/10' }];
  var doneAgo = [2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 25, 28, 30, 32];
  function buildHistory() {
    var back = (now.getDay() + 6) % 7 + 28, cnt = 0, h = '', i, todayOn = st.saved || !!st.run;
    ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'].forEach(function (w) { h += '<span class="is-wd">' + w + '</span>'; });
    for (i = back; i > back - 35; i--) {
      var dt = ago(i), c = [], isDone = i > 0 ? doneAgo.indexOf(i) > -1 : (i === 0 && todayOn);
      if (isDone) { c.push('is-done'); cnt++; } else if (dt.getMonth() !== M) c.push('is-out');
      if (i === 0) c.push('is-today');
      if (i === -2 || i === -4) c.push('is-plan');
      h += '<span' + (c.length ? ' class="' + c.join(' ') + '"' : '') + '>' + dt.getDate() + '</span>';
    }
    $('#fn-cal').innerHTML = h;
    $('#fn-count').textContent = cnt + ' treningów';
    var bars = '', days = '';
    for (i = 6; i >= 0; i--) {
      var on = i === 0 ? todayOn : (i === 2 || i === 4);
      bars += '<i class="' + (on ? 'is-on' : '') + (i === 0 && on ? ' is-today' : '') + '" style="height:' + (on ? (i === 4 ? 78 : i === 2 ? 92 : st.saved ? Math.max(20, Math.round(doneCount() / total * 84)) : 40) : 8) + '%"></i>';
      days += '<span>' + (i === 0 ? 'dziś' : WD[ago(i).getDay()]) + '</span>';
    }
    $('#fn-bars').innerHTML = bars; $('#fn-days').innerHTML = days;
    var rows = past.slice();
    if (st.saved) rows.unshift({ d: 0, n: 'A. Dół ciała', m: '3 ćwiczenia · ' + MINUTES + ' min · wysiłek ' + st.rpe + '/10' + (st.pain ? ' · ból ' + st.pain + '/10' : '') });
    if (st.run) rows.unshift({ d: 0, n: 'Bieg ' + st.run.km + ' km', m: mmss(st.run.sec) + ' · tempo ' + mmss(Math.round(st.run.sec / st.run.km)) + ' /km' + (st.run.rpe ? ' · wysiłek ' + st.run.rpe + '/10' : '') });
    var l = '';
    rows.forEach(function (p) { l += '<div class="fn-hrow"><b>' + (p.d === 0 ? 'dziś' : dm(p.d)) + '</b><span><span class="fn-strong" style="font-size:14px">' + p.n + '</span><br><span class="fn-meta">' + p.m + '</span></span></div>'; });
    $('#fn-hist').innerHTML = l;
  }

  /* ---------- przełączanie ekranów ---------- */
  function chMatch(c, v) {
    var vs = (c.getAttribute('data-v') || '').split(' ');
    return vs.indexOf(v) > -1 || ((v === 'finish' || v === 'done') && vs.indexOf('player') > -1);
  }
  function show(v) {
    if (v !== st.view) { clearTimeout(toastT); toast.hidden = true; }
    st.view = v; st.tip = null;
    views.forEach(function (el) { el.hidden = el.getAttribute('data-v') !== v; if (!el.hidden && !el.classList.contains('fv-run')) el.scrollTop = 0; });
    var inRun = v === 'player' || v === 'finish' || v === 'done' || v === 'bieg';
    tabsBar.hidden = inRun;
    tabs.forEach(function (b) { if (b.getAttribute('data-go') === v) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    /* lista obok telefonu pokazuje, co jest na ekranie */
    if (st.ch < 0 || !chapters[st.ch] || !chMatch(chapters[st.ch], v)) { st.ch = -1; for (var i = 0; i < chapters.length; i++) if (chMatch(chapters[i], v)) { st.ch = i; break; } }
    chapters.forEach(function (c, i) { c.setAttribute('aria-pressed', i === st.ch ? 'true' : 'false'); });
    if (v !== 'player') stopRest();
    if (v === 'player') renderPlayer(true);
    if (v === 'finish') { drawScale('#fn-rpe', 'data-rpe', st.rpe); drawScale('#fn-pain', 'data-pain', st.pain); $('#fn-pain-where').hidden = !st.pain; }
    if (v === 'done') renderDone();
    if (v === 'bieg') { renderRun(); $('#fn-bieg').scrollTop = 0; }
    guide();
  }
  /* przewija ekran telefonu do wybranej karty i podpowiada, co z nią zrobić */
  function focus(at) {
    var el = $('#fn-' + at); if (!el) return;
    var view = el.closest('.fv'); view.scrollTop = Math.max(0, el.offsetTop - 6);
    st.tip = TIPS[at] || null; guide();
  }
  /* po zapisanym treningu „Trening krok po kroku" zaczyna nowy pokaz */
  function go(v, at) {
    if (v === 'player' && st.saved) { st.saved = false; st.done = {}; st.ex = 0; st.rpe = null; st.pain = 0; paint(); }
    if (v === 'player' && st.view !== 'player' && exDone(st.ex) === plan[st.ex].sets && st.ex < plan.length - 1) st.ex += 1;
    show(v); if (v === 'dzis') paint();
    if (at) focus(at);
  }

  /* wszystko, co zależy od stanu pokazu */
  function paint() {
    var s = st.saved, n = s ? doneCount() : 0, t = s ? liftedKg() / 1000 : 0, pr = s && hasPr(), run = !s && doneCount() > 0, extra = (s ? 1 : 0) + (st.run ? 1 : 0);
    var chip = $('#fn-chip'); chip.textContent = s ? 'Zrobione dziś' : 'Trening na dziś'; chip.classList.toggle('is-ok', s);
    $('#fn-ring').style.setProperty('--fp', s ? 75 : 66.7); $('#fn-ring-n').textContent = s ? '9' : '8';
    $('#fn-week').textContent = String(2 + extra);
    $('#fn-start-t').textContent = s ? 'Zobacz postępy' : run ? 'Wróć do treningu' : 'Start samodzielnie';
    var start = $('#fn-start'); start.setAttribute('data-go', s ? 'postepy' : 'player'); $('svg', start).style.display = s ? 'none' : ''; start.classList.toggle('is-cue', !s);
    $('#fn-move').style.display = s ? 'none' : '';
    $('#fn-p-tr').textContent = String(2 + extra); $('#fn-p-time').textContent = hm(125 + (s ? MINUTES : 0) + (st.run ? Math.round(st.run.sec / 60) : 0));
    $('#fn-p-t').textContent = dec(6.4 + t) + ' t'; $('#fn-p-sets').textContent = String(22 + n);
    $('#fn-pr').textContent = pr ? '5 × 80 kg' : '5 × 77,5 kg'; $('#fn-pr-new').hidden = !pr;
    $('#fn-m1').textContent = (20 + extra) + '/25'; $('#fn-m1p').style.setProperty('--p', (20 + extra) * 4);
    $('#fn-m2').textContent = dec(91.7 + t) + '/100 t'; $('#fn-m2p').style.setProperty('--p', Math.min(100, 91.7 + t));
    $('#fn-visit-ok1').hidden = $('#fn-visit-ok2').hidden = !st.visitOk; $('#fn-confirm').hidden = st.visitOk;
    buildHistory(); buildChat(); renderCi(); renderHab(); renderBody();
  }

  /* ---------- dotknięcia ---------- */
  root.addEventListener('click', function (ev) {
    var t = ev.target, b;
    if (!t.closest('button')) return;
    used();
    if ((b = t.closest('[data-info]'))) { say(b.getAttribute('data-info')); return; }
    if ((b = t.closest('[data-rest]'))) {
      var a = b.getAttribute('data-rest');
      if (a === 'skip') { stopRest(); renderPlayer(); } else { st.rest = Math.max(1, st.rest + (+a)); st.restFull = Math.max(st.restFull, st.rest); drawRest(); }
      return;
    }
    if ((b = t.closest('[data-set]'))) {
      var key = st.ex + '-' + b.getAttribute('data-set');
      if (st.done[key]) { delete st.done[key]; stopRest(); } else { st.done[key] = true; st.fresh = key; if (doneCount() < total) startRest(plan[st.ex].rest); else stopRest(); }
      renderPlayer(); return;
    }
    if (t.closest('[data-next]')) { stopRest(); if (st.ex < plan.length - 1) { st.ex += 1; renderPlayer(true); } else if (!doneCount()) say('Odhacz chociaż jedną serię.'); else show('finish'); return; }
    if ((b = t.closest('[data-rpe]'))) { st.rpe = +b.getAttribute('data-rpe'); drawScale('#fn-rpe', 'data-rpe', st.rpe); return; }
    if ((b = t.closest('[data-pain]'))) { st.pain = +b.getAttribute('data-pain'); drawScale('#fn-pain', 'data-pain', st.pain); $('#fn-pain-where').hidden = !st.pain; return; }
    if (t.closest('#fn-save')) {
      if (st.rpe === null) { $('#fn-rpe').classList.add('is-missing'); $('#fn-rpe').scrollIntoView({ block: 'nearest' }); say('Zaznacz, jak ciężki był trening.'); return; }
      st.saved = true; paint(); $('#fn-ring').style.setProperty('--fp', 66.7); show('done'); return;
    }
    if (t.closest('#fn-ok')) { show('dzis'); setTimeout(function () { $('#fn-ring').style.setProperty('--fp', 75); }, 120); say(hasPr() ? 'Zapisano. Nowy rekord w przysiadzie.' : 'Zapisano. Trener widzi Twój trening.'); return; }
    if (t.closest('#fn-confirm')) { st.visitOk = true; paint(); say('Potwierdzone. Trener wie.'); return; }
    if ((b = t.closest('[data-msg]'))) { st.sent.push(+b.getAttribute('data-msg')); buildChat(true); say('W aplikacji ta wiadomość trafia prosto do mnie.'); return; }
    /* samopoczucie */
    if ((b = t.closest('[data-ci]'))) { var p = b.getAttribute('data-ci').split(':'); st.ci[p[0]] = +p[1]; renderCi(); return; }
    if (t.closest('[data-ci-save]')) {
      if (CI.some(function (c) { return !st.ci[c[0]]; })) { say('Zaznacz wszystkie pięć odpowiedzi.'); return; }
      st.ciSaved = true; renderCi(); say('Zapisane. Trener to widzi.'); return;
    }
    if (t.closest('[data-ci-edit]')) { st.ciSaved = false; renderCi(); return; }
    /* zadania na dziś */
    if ((b = t.closest('[data-hab]'))) {
      var hi = +b.getAttribute('data-hab'), at = st.hab.indexOf(hi);
      if (at > -1) st.hab.splice(at, 1); else st.hab.push(hi);
      renderHab(); if (st.hab.length === HAB.length) say('Wszystko zrobione na dziś.'); return;
    }
    /* pomiary */
    if (t.closest('[data-w-add]')) { st.adding = true; st.wNew = st.w !== null ? st.w : 78.2; renderBody(); var bv = $('#fn-body').closest('.fv'); bv.scrollTop = bv.scrollHeight; return; }
    if ((b = t.closest('[data-w]'))) { st.wNew = Math.round((st.wNew + (+b.getAttribute('data-w'))) * 10) / 10; renderBody(); return; }
    if (t.closest('[data-w-save]')) { st.w = st.wNew; st.adding = false; renderBody(); say('Pomiar zapisany.'); return; }
    /* bieg */
    if ((b = t.closest('[data-km]'))) { st.runF.km = +b.getAttribute('data-km'); st.runF.sec = st.runF.km * 330; renderRun(); return; }
    if ((b = t.closest('[data-sec]'))) { st.runF.sec = Math.max(60, st.runF.sec + (+b.getAttribute('data-sec'))); renderRun(); return; }
    if ((b = t.closest('[data-run-rpe]'))) { st.runF.rpe = +b.getAttribute('data-run-rpe'); renderRun(); return; }
    if (t.closest('#fn-run-save')) { st.run = { km: st.runF.km, sec: st.runF.sec, rpe: st.runF.rpe }; paint(); show('historia'); say('Bieg zapisany.'); return; }
    if ((b = t.closest('[data-go]'))) go(b.getAttribute('data-go'));
  });
  chapters.forEach(function (c, i) { c.addEventListener('click', function () {
    used(); st.ch = i; go((c.getAttribute('data-v') || 'dzis').split(' ')[0], c.getAttribute('data-at'));
    var box = window.matchMedia && window.matchMedia('(min-width: 960px)').matches ? (scope.querySelector('.grid') || root) : root;
    if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' });
  }); });
  if (resetBtn) resetBtn.addEventListener('click', function () {
    stopRest(); st = fresh(); toast.hidden = true; root.classList.remove('is-used'); resetBtn.hidden = true; paint(); show('dzis');
  });

  try {
    $('#fn-date').textContent = cap(now.toLocaleDateString('pl-PL', { weekday: 'long', day: 'numeric', month: 'long' }));
    $('#fn-cmp-h').textContent = 'W porównaniu z poprzednim razem (' + ago(4).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long' }) + ')';
  } catch (e) {}
  st = fresh(); paint(); show('dzis');
})();
