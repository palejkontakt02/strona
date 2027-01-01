/**
 * Zapytania bez ważnej sesji. Gdy token wygasł, a odświeżenie się nie udało (słaby zasięg, chwilowa awaria logowania),
 * biblioteka Supabase wysyła dalsze zapytania jako „anonim”. Baza odpowiada wtedy odmową (42501), a to wygląda jak trwały
 * brak uprawnień: wpisy z kolejki offline lądowałyby w „Niewysłane”. Jeśli na urządzeniu jest zapisana sesja, a zapytanie
 * idzie bez jej tokenu, zgłaszamy je jak brak sieci: zostaje w kolejce i pójdzie po odświeżeniu logowania.
 */

/** Funkcje i pliki dostępne bez konta (ekran sali, tydzień próbny, zgłoszenie): te mogą iść bez sesji. */
const PUBLIC_RPC = /\/rest\/v1\/rpc\/(class_live_join|class_live_screen|trial_open|trial_send|trial_join|submit_lead)(\?|$)/;
const DATA = /\/(rest|storage|functions)\/v1\//;

export function lostSession(url: string, authorization: string | null, key: string, hasStored: boolean): boolean {
  if (!hasStored || !DATA.test(url) || PUBLIC_RPC.test(url)) return false;
  const token = (authorization ?? '').replace(/^Bearer\s+/i, '');
  return !token || token === key;
}

/** `fetch` dla klienta Supabase: pilnuje, żeby zapytanie zalogowanej osoby nie poszło jako anonim. */
export function guardedFetch(key: string, hasStored: () => boolean, base: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const auth = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('authorization');
    if (lostSession(url, auth, key, hasStored())) return Promise.reject(new TypeError('Failed to fetch (sesja czeka na odświeżenie)'));
    return base(input, init);
  };
}
