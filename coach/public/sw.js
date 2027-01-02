// Service worker aplikacji: działa offline po pierwszym wejściu.
// Pliki z hashem w nazwie (assets/) i fonty — z pamięci podręcznej; strona główna — najpierw sieć.
const CACHE = 'fitowa-coach-v7';
const FONTS = 'fitowa-fonts-v1';
const GEN = '/app/__assets.json';
// pliki z hashem w nazwie: ta sama treść niezależnie od nagłówków (serwer z „Vary: Origin” nie gubi trafień)
const HASHED = { ignoreVary: true };
const SHELL = ['/app/', '/app/manifest.webmanifest', '/app/icon-192.png'];

// instalacja: strona i WSZYSTKIE paczki aktualnej wersji od razu w pamięci — offline działa już po pierwszym wejściu
// (wcześniej skrypty trafiały do pamięci dopiero przy kolejnym otwarciu i offline była biała strona)
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL).then(() => c.match('/app/')))
      .then((res) => (res ? res.text() : ''))
      .then((html) => (html ? pruneAssets(html) : undefined))
      .then((ok) => (ok === false ? caches.open(CACHE).then((c) => c.delete('/app/')) : undefined))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    // model wykrywania sylwetki (fitowa-pose-*, ok. 6 MB, athlete/poseEngine.ts) zostaje — nie pobieramy go po każdej aktualizacji
    // stare pamięci usuwamy dopiero, gdy nowa ma stronę — po nieudanej instalacji (słaby zasięg) zostaje działająca kopia offline
    caches
      .open(CACHE)
      .then((c) => c.match('/app/'))
      .then((ready) => (ready ? caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== FONTS && !k.startsWith('fitowa-pose-')).map((k) => caches.delete(k)))) : undefined))
      .catch(() => undefined)
      .then(() => self.clients.claim()),
  );
});

/** Zapisuje tylko poprawne odpowiedzi (bez błędów 404/500 w pamięci). */
const keep = (cacheName, req, res) => {
  if (res && (res.ok || res.type === 'opaque')) {
    const copy = res.clone();
    caches.open(cacheName).then((c) => c.put(req, copy));
  }
  return res;
};

/**
 * Po nowym wdrożeniu zapisuje w pamięci wszystkie paczki aktualnej strony i usuwa te, których już w niej nie ma, których nie ma już w aktualnej stronie. Paczki ładowane później
 * (np. import aktywności) są wskazane w głównym skrypcie, a nie w HTML — też zostają.
 */
const pruneAssets = (html) =>
  caches.open(CACHE).then(async (c) => {
    const live = new Set((html.match(/\/app\/assets\/[^"']+/g) || []).map((p) => new URL(p, location.origin).pathname));
    // paczki ładowane później (panel trenera, import aktywności) wskazują kolejne — idziemy w głąb, aż nic nie przybywa
    const seen = new Set();
    // duże pliki pobierane dopiero przy użyciu (silnik WASM kamery, 14 MB): nie ściągamy ich z góry, ale raz pobrane zostają
    const lazy = new Set();
    for (let round = 0; round < 6; round++) {
      const todo = [...live].filter((x) => x.endsWith('.js') && !seen.has(x));
      if (!todo.length) break;
      for (const p of todo) {
        seen.add(p);
        const res = (await c.match(p, HASHED)) || (await fetch(p).catch(() => null));
        const js = res ? await res.clone().text().catch(() => '') : '';
        for (const m of js.match(/assets\/[A-Za-z0-9_.-]+\.(?:js|css)/g) || []) live.add('/app/' + m);
        for (const m of js.match(/assets\/[A-Za-z0-9_.-]+\.wasm/g) || []) lazy.add('/app/' + m);
        // moduły wczytywane względnie (import("./x.js"): silnik kamery) — też tylko „zostają, jeśli już są”
        for (const m of js.match(/import\("\.\/[A-Za-z0-9_.-]+\.js"\)/g) || []) lazy.add('/app/assets/' + m.slice(10, -2));
      }
    }
    for (const p of [...lazy]) {
      if (!p.endsWith('.js') || live.has(p)) continue;
      const res = await c.match(p, HASHED);
      const js = res ? await res.text().catch(() => '') : '';
      for (const m of js.match(/assets\/[A-Za-z0-9_.-]+\.(?:wasm|js)/g) || []) lazy.add('/app/' + m);
    }
    // wszystkie moduły aktualnej wersji od razu do pamięci (też te ładowane później, np. import z zegarka) — działają offline
    let complete = true;
    for (const p of live) if (!(await c.match(p, HASHED))) await fetch(p).then((res) => (res.ok ? c.put(p, res) : (complete = false))).catch(() => (complete = false));
    // nie wszystko doszło (słaby zasięg) — stara, kompletna wersja zostaje w pamięci; nic nie sprzątamy
    if (!complete) return false;
    // otwarta jeszcze poprzednia wersja strony dociąga swoje paczki później — zostają do następnego wdrożenia
    const meta = await c.match(GEN).then((r) => (r ? r.json() : null)).catch(() => null);
    const cur = (meta && meta.cur) || [];
    const sameGen = cur.length === live.size && cur.every((x) => live.has(x));
    const prev = sameGen ? (meta && meta.prev) || [] : cur;
    if (!sameGen) await c.put(GEN, new Response(JSON.stringify({ cur: [...live], prev }), { headers: { 'content-type': 'application/json' } }));
    const keepSet = new Set([...live, ...prev, ...lazy]);
    const reqs = await c.keys();
    await Promise.all(reqs.filter((r) => new URL(r.url).pathname.startsWith('/app/assets/') && !keepSet.has(new URL(r.url).pathname)).map((r) => c.delete(r)));
    return true;
  });

/** Nowa strona trafia do pamięci dopiero, gdy są w niej wszystkie jej paczki (inaczej offline: pusty ekran). */
const storePage = (res) =>
  res
    .clone()
    .text()
    .then(async (html) => {
      const old = await caches.match('/app/').then((r) => (r ? r.text() : null)).catch(() => null);
      if (old === html) return; // ta sama wersja — bez przeglądania paczek przy każdym powrocie do aplikacji
      if (await pruneAssets(html)) await caches.open(CACHE).then((c) => c.put('/app/', new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } })));
    })
    .catch(() => undefined);

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Fonty Google — offline też mają działać (cache-first)
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(FONTS).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => keep(FONTS, e.request, res)))));
    return;
  }
  if (url.origin !== location.origin || !url.pathname.startsWith('/app/')) return;
  if (url.pathname.startsWith('/app/assets/')) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => keep(CACHE, e.request, res))));
    return;
  }
  // strona główna: zawsze świeża z serwera (z pominięciem pamięci przeglądarki — po wdrożeniu nowa wersja od razu)
  // tylko sama aplikacja — inne strony pod /app/ (np. zgoda OAuth) nie mogą zająć jej miejsca w pamięci
  const isPage = url.pathname === '/app/' || url.pathname === '/app/index.html';
  let bg = Promise.resolve();
  const net = (isPage ? fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request)).then((res) => {
    // strona zawsze pod jednym kluczem /app/ — bez parametrów (np. kodu OAuth) i bez rosnącej pamięci
    if (isPage) {
      if (res.ok) bg = storePage(res);
    } else keep(CACHE, e.request, res);
    return res;
  });
  // inne pliki pod /app/: z pamięci; powłoka aplikacji tylko dla przejścia na stronę (nie dla obrazka czy pliku)
  const cached = () => caches.match(isPage ? '/app/' : e.request).then((hit) => hit || (isPage || e.request.mode === 'navigate' ? caches.match('/app/') : undefined));
  if (!isPage) {
    e.respondWith(net.catch(() => cached().then((hit) => hit || Response.error())));
    return;
  }
  // słaby zasięg: po 3 s strona z pamięci (zamiast pustego ekranu do pół minuty); sieć dalej odświeża pamięć w tle
  e.waitUntil(net.then(() => bg).catch(() => undefined));
  e.respondWith(
    new Promise((resolve) => {
      let done = false;
      const fin = (r) => {
        if (!done && r) {
          done = true;
          resolve(r);
        }
      };
      const t = setTimeout(() => cached().then((hit) => (hit ? fin(hit) : net.then(fin, () => fin(Response.error())))), 3000);
      net.then(
        (res) => {
          clearTimeout(t);
          fin(res);
        },
        () => {
          clearTimeout(t);
          cached().then((hit) => fin(hit || Response.error()));
        },
      );
    }),
  );
});

// Powiadomienia push (funkcja Edge „send-push”): treść = JSON { title, body, url, tag }.
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : '' };
  }
  const url = typeof d.url === 'string' && d.url.startsWith('/app/') ? d.url : '/app/';
  e.waitUntil(
    self.registration.showNotification(d.title || 'Fitowa', {
      body: d.body || '',
      icon: '/app/icon-192.png',
      badge: '/app/icon-192.png',
      tag: d.tag || undefined,
      renotify: !!d.tag,
      data: { url },
    }).then(async () => {
      // próbne: otwarta aplikacja mierzy, po ilu sekundach doszło
      if (d.tag !== 'test') return;
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      list.forEach((c) => c.postMessage({ type: 'fitowa-push-test' }));
    }),
  );
});

// Stuknięcie w powiadomienie: otwarta aplikacja dostaje adres (przejdzie do podopiecznego), inaczej nowe okno.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/app/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const win = list.find((c) => ['/app/', '/app/index.html'].includes(new URL(c.url).pathname));
      if (win) {
        win.postMessage({ type: 'fitowa-open', url });
        return win.focus();
      }
      // „#p”: otwarcie z powiadomienia, bez ekranu startowego (index.html, 243)
      return self.clients.openWindow(url === '/app/' ? '/app/#p' : url);
    }),
  );
});
