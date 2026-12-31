/**
 * Tydzień próbny: gość (np. z listy Zainteresowani) dostaje link z kodem ważny 7 dni. Bez zakładania konta widzi
 * okrojoną aplikację: jeden trening próbny z filmami, rozmowę z trenerem, licznik dni i przycisk „Dołącz”.
 * W chmurze kod losuje baza i trzyma tylko jego skrót (sekcja 49: trial_create, trial_open, trial_send, trial_join);
 * po wygaśnięciu baza nie oddaje już treningu ani rozmowy.
 */
import type { LibraryExercise } from '../domain';

export const TRIAL_DAYS = 7;
export const TRIAL_LIMITS = { name: 120, message: 1000, messages: 100, exercises: 12, cues: 400 } as const;

export interface TrialExercise {
  name: string;
  /** np. „3 × 10”, „3 × 30 s”. */
  dose: string;
  /** Odnośnik do filmu (https) z biblioteki ćwiczeń. */
  video?: string;
  cues?: string;
}
export interface TrialWorkout {
  name: string;
  note?: string;
  exercises: TrialExercise[];
}
export interface TrialMessage {
  id: string;
  at: string;
  from: 'guest' | 'trainer';
  text: string;
}
export interface TrialPass {
  id: string;
  /** Kod z linku. W chmurze tylko przy utworzeniu (baza trzyma skrót) — potem pusty. */
  code?: string;
  leadId?: string;
  name: string;
  email?: string;
  createdAt: string;
  expiresAt: string;
  workout: TrialWorkout;
  messages: TrialMessage[];
  openedAt?: string;
  joinedAt?: string;
  closedAt?: string;
}

// alfabet Crockforda (bez I, L, O, U): łatwo przepisać z ekranu, 16 znaków = 80 bitów losowości
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Nowy kod (16 znaków w grupach po 4). `rand` — bajty losowe (crypto.getRandomValues). */
export function newTrialCode(rand: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  const bytes = rand(16);
  let s = '';
  for (let i = 0; i < 16; i++) s += ALPHABET[bytes[i] & 31];
  return s.replace(/(.{4})(?=.)/g, '$1-');
}

/** Kod wpisany ręcznie albo z linku: wielkie litery, bez spacji i myślników, pomyłki O→0, I/L→1. */
export function normalizeTrialCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
}
export const isTrialCode = (raw: string) => {
  const c = normalizeTrialCode(raw);
  return c.length === 16 && [...c].every((ch) => ALPHABET.includes(ch));
};
/** Kod w grupach po 4 (do pokazania). */
export const formatTrialCode = (raw: string) => normalizeTrialCode(raw).replace(/(.{4})(?=.)/g, '$1-');

/** Link dla gościa. */
export const trialLink = (origin: string, code: string) => `${origin}/app/?proba=${formatTrialCode(code)}`;
/** Kod z adresu (?proba=...), null gdy brak albo niepoprawny. */
export function readTrialCode(search: string): string | null {
  const v = new URLSearchParams(search).get('proba');
  return v && isTrialCode(v) ? normalizeTrialCode(v) : null;
}

/** Adres ma parametr ?proba=, choć kod może być niepełny (ucięty link). Wtedy pokazujemy „Nieprawidłowy link”, a nie logowanie. */
export const hasTrialParam = (search: string) => new URLSearchParams(search).has('proba');

const DAY = 86_400_000;
export const trialExpiry = (createdAt: Date, days = TRIAL_DAYS) => new Date(createdAt.getTime() + days * DAY).toISOString();

export type TrialState = 'active' | 'expired' | 'closed';
export function trialState(p: Pick<TrialPass, 'expiresAt' | 'closedAt'>, now: Date): TrialState {
  if (p.closedAt) return 'closed';
  return new Date(p.expiresAt).getTime() > now.getTime() ? 'active' : 'expired';
}

/** Pełne dni do końca (zaokrąglone w górę): 7 dni po utworzeniu = 7, ostatnie godziny = 1, po terminie 0. */
export function trialDaysLeft(expiresAt: string, now: Date): number {
  const ms = new Date(expiresAt).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / DAY);
}

/** „Zostało 5 dni”, „Zostały 2 dni”, „Ostatni dzień”, „Tydzień próbny minął”. */
export function daysLeftLabel(n: number): string {
  if (n <= 0) return 'Tydzień próbny minął';
  if (n === 1) return 'Ostatni dzień';
  const tens = n % 100;
  const few = n % 10 >= 2 && n % 10 <= 4 && (tens < 12 || tens > 14);
  return few ? `Zostały ${n} dni` : `Zostało ${n} dni`;
}

/** Tylko filmy https (bez odnośników do plików na urządzeniu, javascript: itp.). */
export const safeVideo = (url?: string) => (url && /^https:\/\/[^\s"'<>]+$/i.test(url.trim()) && url.length <= 500 ? url.trim() : undefined);

/** Domyślny trening próbny: całe ciało, ćwiczenia z biblioteki trenera (najpierw te z filmem). */
export function defaultTrialWorkout(library: readonly LibraryExercise[]): TrialWorkout {
  const wanted: [RegExp, string][] = [
    [/przysiad.*(goblet|kielich)|goblet/i, '3 × 10'],
    [/wiosłowanie|wiosło/i, '3 × 10'],
    [/pomp/i, '3 × 8'],
    [/martwy ciąg rumuński|rdl|hip thrust|most biodr/i, '3 × 10'],
    [/deska|plank/i, '3 × 30 s'],
  ];
  const used = new Set<string>();
  const byVideo = [...library].sort((a, b) => Number(!!b.video) - Number(!!a.video));
  const exercises: TrialExercise[] = [];
  for (const [re, dose] of wanted) {
    const e = byVideo.find((x) => re.test(x.name) && !used.has(x.id));
    if (!e) continue;
    used.add(e.id);
    exercises.push({ name: e.name, dose, video: safeVideo(e.video), cues: e.cues?.slice(0, TRIAL_LIMITS.cues) });
  }
  if (exercises.length < 3)
    for (const e of byVideo) {
      if (exercises.length >= 5) break;
      if (used.has(e.id)) continue;
      used.add(e.id);
      exercises.push({ name: e.name, dose: '3 × 10', video: safeVideo(e.video), cues: e.cues?.slice(0, TRIAL_LIMITS.cues) });
    }
  return { name: 'Trening próbny: całe ciało', note: 'Rozgrzej się 5 minut. Ciężar dobierz tak, żeby 2 powtórzenia zostały w zapasie.', exercises };
}

/** Trening przed zapisem: przycięte teksty, najwyżej 12 ćwiczeń, filmy tylko https (to samo sprawdza baza). */
export function cleanTrialWorkout(w: TrialWorkout): TrialWorkout {
  const t = (s: string | undefined, n: number) => (s ?? '').trim().slice(0, n);
  return {
    name: t(w.name, 120) || 'Trening próbny',
    note: t(w.note, 500) || undefined,
    exercises: w.exercises
      .filter((e) => t(e.name, 120))
      .slice(0, TRIAL_LIMITS.exercises)
      .map((e) => ({ name: t(e.name, 120), dose: t(e.dose, 40), video: safeVideo(e.video), cues: t(e.cues, TRIAL_LIMITS.cues) || undefined })),
  };
}

/** Co gość zobaczy po dołączeniu (zablokowane kafelki). */
export const TRIAL_LOCKED: readonly { title: string; hint: string; icon: string }[] = [
  { title: 'Plan na każdy tydzień', hint: 'Treningi ułożone pod Twój cel, z podpowiedzią ciężaru.', icon: 'cal' },
  { title: 'Postępy i rekordy', hint: 'Wykresy siły, pomiary i zdjęcia sylwetki.', icon: 'trophy' },
  { title: 'Wizyty i przypomnienia', hint: 'Terminy z trenerem i powiadomienia na telefon.', icon: 'clipboard' },
  { title: 'Żywienie i nawyki', hint: 'Cele dzienne, dziennik i raport tygodniowy.', icon: 'check' },
];

/** Gotowa wiadomość „Dołącz” (gość może ją zmienić). */
export const JOIN_TEXT = 'Chcę dołączyć na stałe. Proszę o kontakt w sprawie współpracy.';

/** Wiadomość dopisana do rozmowy (najwyżej 100 ostatnich). */
export function withTrialMessage(list: readonly TrialMessage[], m: TrialMessage): TrialMessage[] {
  return [...list.filter((x) => x.id !== m.id), m].slice(-TRIAL_LIMITS.messages);
}
