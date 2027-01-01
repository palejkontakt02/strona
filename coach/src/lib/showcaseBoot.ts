/**
 * Tryb pokazowy (219), część startowa. Musi być PIERWSZYM importem w main.tsx: zanim ruszy cokolwiek innego, prawdziwa
 * pamięć przeglądarki znika z zasięgu aplikacji, a sieć jest odcięta. Dzięki temu w tym uruchomieniu nie ma skąd wziąć
 * prawdziwych danych i nie ma dokąd niczego zapisać. Odświeżenie strony zawsze wraca do zwykłej aplikacji.
 * Plik celowo nie importuje niczego.
 */
const FLAG = 'fitowa-pokaz';
/** Jedyne, co przechodzi z prawdziwej pamięci: wybrane kolory i wygląd (same nazwy motywów). */
const KEEP = ['fitowa-palette2', 'fitowa-style'];

export function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k: string) => m.get(String(k)) ?? null,
    key: (i: number) => [...m.keys()][i] ?? null,
    removeItem: (k: string) => void m.delete(String(k)),
    setItem: (k: string, v: string) => void m.set(String(k), String(v)),
  };
}

/** Czy wolno pobrać ten adres: tylko pliki samej aplikacji z tego samego adresu i dane z pamięci (blob:, data:). */
export function allowedUrl(url: string, method: string, base: string): boolean {
  try {
    const u = new URL(url, base);
    if (u.protocol === 'blob:' || u.protocol === 'data:') return true;
    return u.origin === new URL(base).origin && /^(get|head)$/i.test(method || 'GET');
  } catch {
    return false;
  }
}

let real: Storage | null = null;
let on = false;
let failed = false;

function isolate() {
  const mem = memoryStorage();
  const ses = memoryStorage();
  for (const k of KEEP) {
    const v = window.localStorage.getItem(k);
    if (v && /^[\w-]{1,24}$/.test(v)) mem.setItem(k, v);
  }
  const set = (o: object, k: string, value: unknown) => Object.defineProperty(o, k, { value, configurable: true, writable: true });
  set(window, 'localStorage', mem);
  set(window, 'sessionStorage', ses);
  if (window.localStorage !== mem || window.sessionStorage !== ses) throw new Error('storage');
  const fail = () => new Error('Tryb pokazowy: bez zapisu i bez sieci');
  // IndexedDB: każda próba otwarcia kończy się zwykłym błędem, który aplikacja i tak obsługuje
  const request = () => {
    const r = Object.assign(new EventTarget(), { error: fail(), onerror: null as ((e: Event) => void) | null });
    setTimeout(() => {
      const e = new Event('error');
      r.onerror?.(e);
      r.dispatchEvent(e);
    });
    return r;
  };
  set(window, 'indexedDB', { open: request, deleteDatabase: request, databases: async () => [], cmp: () => 0 });
  const f = window.fetch.bind(window);
  set(window, 'fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const req = typeof input === 'object' && 'url' in input ? input : null;
    return allowedUrl(req ? req.url : String(input), init?.method ?? req?.method ?? 'GET', location.href) ? f(input, init) : Promise.reject(new TypeError(fail().message));
  });
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    if (!allowedUrl(String(url), method, location.href)) throw fail();
    return (open as (...a: unknown[]) => void).call(this, method, url, ...rest);
  } as typeof open;
  const blocked = class {
    constructor() {
      throw fail();
    }
  };
  set(window, 'WebSocket', blocked);
  set(window, 'EventSource', blocked);
  set(
    window,
    'BroadcastChannel',
    class extends EventTarget {
      onmessage = null;
      postMessage() {}
      close() {}
    },
  );
  set(navigator, 'sendBeacon', () => false);
  set(navigator, 'setAppBadge', async () => undefined);
  set(navigator, 'clearAppBadge', async () => undefined);
  // druga karta z prawdziwą aplikacją wysyła zdarzenie z zapisaną treścią: tu nie dociera
  window.addEventListener('storage', (e) => e.stopImmediatePropagation(), true);
  if (location.search || location.hash) history.replaceState(null, '', location.pathname);
}

if (typeof window !== 'undefined') {
  try {
    real = window.sessionStorage;
    const v = real?.getItem(FLAG);
    if (v) real.removeItem(FLAG);
    failed = v === 'blad';
    if (v === '1') {
      try {
        isolate();
        on = true;
      } catch {
        // przeglądarka nie pozwoliła odciąć pamięci: wracamy do zwykłej aplikacji i mówimy o tym na Pulpicie
        real.setItem(FLAG, 'blad');
        location.reload();
      }
    }
  } catch {
    // bez pamięci przeglądarki nie ma trybu pokazowego
  }
}

/** To uruchomienie aplikacji jest pokazem na przykładowych danych. */
export const isShowcase = () => on;
/** Poprzednia próba się nie udała (stara przeglądarka). */
export const showcaseFailed = () => failed;

/** Włącza pokaz: następne uruchomienie (od razu, przez przeładowanie) startuje na przykładowych danych. */
export function startShowcase(): boolean {
  try {
    window.sessionStorage.setItem(FLAG, '1');
    if (window.sessionStorage.getItem(FLAG) !== '1') return false;
    location.reload();
    return true;
  } catch {
    return false;
  }
}

/** Przeładowanie z aplikacji (błąd ekranu, nowa paczka): pokaz zostaje pokazem, zwykła aplikacja zwykłą. */
export function reloadApp() {
  try {
    if (on) real?.setItem(FLAG, '1');
  } catch {
    // bez zapisu: wróci zwykła aplikacja
  }
  location.reload();
}

export const exitShowcase = () => location.reload();
