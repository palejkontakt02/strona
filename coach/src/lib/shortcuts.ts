/**
 * Skróty na ikonie aplikacji (manifest PWA, „shortcuts”): /app/?go=<akcja>. Manifest jest wspólny dla trenera
 * i podopiecznego, więc każda akcja ma znaczenie dla obu ról (tabela niżej). Testy: shortcuts.test.ts.
 */

export type GoAction = 'start' | 'waga' | 'wiadomosci' | 'plan' | 'wizyta';

/** Co robi skrót w każdej roli (opis do manifestu i dokumentacji). */
export const GO_ACTIONS: Record<GoAction, { athlete: string; trainer: string }> = {
  start: { athlete: 'Zacznij dzisiejszy trening', trainer: 'Kalendarz na dziś (treningi do poprowadzenia)' },
  waga: { athlete: 'Zapisz wagę', trainer: 'Kalendarz na dziś' },
  wiadomosci: { athlete: 'Napisz do trenera', trainer: 'Wiadomości' },
  plan: { athlete: 'Plan tygodnia', trainer: 'Kalendarz (tydzień)' },
  wizyta: { athlete: 'Najbliższe wizyty (zakładka Trener)', trainer: 'Dodaj wizytę' },
};

const ACTIONS = Object.keys(GO_ACTIONS) as GoAction[];
// dopuszczalne inne zapisy (polskie znaki, angielskie skróty z innych wersji manifestu)
const ALIAS: Record<string, GoAction> = { wiadomości: 'wiadomosci', chat: 'wiadomosci', weight: 'waga', waga: 'waga', trening: 'start', kalendarz: 'plan' };

/** Akcja z adresu (`?go=start`); null = brak albo nieznana. */
export function parseGo(search: string): GoAction | null {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  } catch {
    return null;
  }
  const raw = (q.get('go') ?? '').trim().toLowerCase();
  if (!raw) return null;
  if ((ACTIONS as string[]).includes(raw)) return raw as GoAction;
  return ALIAS[raw] ?? null;
}

/** Adres bez parametru `go` (po obsłużeniu skrótu, żeby odświeżenie nie powtarzało akcji). */
export function withoutGo(pathname: string, search: string): string {
  const q = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  q.delete('go');
  const rest = q.toString();
  return pathname + (rest ? `?${rest}` : '');
}

// odczyt przy starcie (zanim inne ekrany zmienią adres); akcję wykonuje pierwszy, kto ją odbierze
let pending: GoAction | null | undefined;

/** Raz na uruchomienie: akcja z adresu startowego (potem null); parametr znika z paska adresu. */
export function consumeGo(): GoAction | null {
  if (typeof location === 'undefined') return null;
  if (pending === undefined) {
    pending = parseGo(location.search);
    if (pending) {
      try {
        history.replaceState(history.state, '', withoutGo(location.pathname, location.search));
      } catch {
        // bez history: akcja i tak wykona się tylko raz (stan w pamięci)
      }
    }
  }
  const a = pending;
  pending = null;
  return a;
}

/* Zamiary ze skrótu dla ekranów, które otwierają się później (np. arkusz „Dodaj pomiar” w Postępach). */
const intents = new Set<string>();
export type Intent = 'weight' | 'cal-day' | 'cal-week' | 'records' | 'goals' | 'body';
// ekrany już otwarte w chwili skrótu (np. zapamiętana zakładka Postępy) dostają zamiar od razu
const listeners = new Map<Intent, Set<() => void>>();
export const setIntent = (k: Intent) => {
  const ls = listeners.get(k);
  if (ls?.size) ls.forEach((f) => f());
  else intents.add(k);
};
/** Ekran, który jest już na widoku: reaguje na skrót użyty później (drugie użycie skrótu). Zwraca funkcję wypisania. */
export function onIntent(k: Intent, fn: () => void): () => void {
  const ls = listeners.get(k) ?? new Set<() => void>();
  listeners.set(k, ls);
  ls.add(fn);
  // zamiar ustawiony tuż przed zamontowaniem ekranu, którego stan początkowy go nie odebrał
  if (intents.delete(k)) fn();
  return () => void ls.delete(fn);
}
/** Czy ekran ma otworzyć się w trybie ze skrótu (jednorazowo). */
export function takeIntent(k: Intent): boolean {
  const had = intents.has(k);
  // kasowane po bieżącym renderze: React (tryb Strict) wywołuje inicjalizator stanu dwa razy
  if (had) setTimeout(() => intents.delete(k), 0);
  return had;
}
