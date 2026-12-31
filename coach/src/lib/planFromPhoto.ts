/**
 * Plan ze zdjęcia kartki (funkcja Edge „read-plan”, supabase/AI.md): walidacja odpowiedzi AI,
 * dopasowanie nazw do biblioteki ćwiczeń i zamiana na plan w aplikacji.
 *
 * Format odpowiedzi funkcji (i modelu):
 * { dni: [{ nazwa, ćwiczenia: [{ nazwa, serie, powtórzenia, ciężar, uwagi, niepewne?: string[] }] }], uwagi?: string }
 * Te same zasady walidacji są w supabase/functions/read-plan/index.ts — trzymaj w zgodzie.
 */
import type { Plan, PlanExercise, PlanWorkout } from '../domain';
import { normalize, uid } from '../format';
import { exerciseKey } from './library';

export type PhotoField = 'nazwa' | 'serie' | 'powtórzenia' | 'ciężar' | 'uwagi';

export interface PhotoExercise {
  /** Nazwa odczytana z kartki. */
  read: string;
  /** Nazwa do zapisu (z biblioteki albo odczytana). */
  name: string;
  /** Dopasowanie do biblioteki: pewne, propozycja do sprawdzenia, brak. */
  match: 'sure' | 'guess' | 'none';
  sets: string;
  reps: string;
  load: string;
  rpe: string;
  notes: string;
  /** Pola do sprawdzenia (niepewny odczyt albo dziwna wartość). */
  unsure: PhotoField[];
}

export interface PhotoDay {
  name: string;
  /** Dzień tygodnia (1 = pon … 7 = niedz.), gdy wynika z nazwy. */
  day?: number;
  exercises: PhotoExercise[];
}

export interface PhotoPlan {
  days: PhotoDay[];
  note?: string;
}

/* ---------- JSON z odpowiedzi ---------- */

export function extractJson(text: string): unknown {
  const s = text.indexOf('{');
  const e = text.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try {
    return JSON.parse(text.slice(s, e + 1));
  } catch {
    return null;
  }
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown, max = 120): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const pick = (o: Record<string, unknown>, ...keys: string[]) => {
  for (const k of keys) if (k in o) return o[k];
  return undefined;
};

/* ---------- pola serii ---------- */

/** „4”, „3-4” — liczba serii 1–20. */
const SETS_OK = /^\d{1,2}(\s*[-–]\s*\d{1,2})?$/;
/** „8”, „8-10”, „8/8”, „5+5”, „30 s”, „1 min”, „max”, „AMRAP”. */
const REPS_OK = /^(\d{1,3}(\s*[-–/+]\s*\d{1,3})*(\s*(s|sek|min|m|km))?|max|amrap)$/i;
/** „60”, „60 kg”, „62,5”, „70%”, „RPE 8”, „masa ciała”, „guma”. */
const LOAD_OK = /^(\d{1,3}([.,]\d{1,2})?\s*(kg|%)?|-?\d{1,2}\s*%|bw|mc|masa ciała|guma.*|)$/i;

function cleanLoad(v: string): { load: string; rpe: string } {
  let load = v;
  let rpe = '';
  const m = load.match(/(?:@|rpe\s*)(\d{1,2}(?:[.,]5)?)/i);
  if (m) {
    rpe = m[1].replace(',', '.');
    load = load.replace(m[0], '').trim();
  }
  load = load.replace(/\s*kg$/i, '').replace(/^(bw|mc)$/i, 'masa ciała').trim();
  return { load, rpe };
}

/**
 * Jedno ćwiczenie z odpowiedzi. Gdy model wpisał „4x8” w powtórzeniach (a serie puste) — rozdzielamy.
 * Pola z dziwną wartością trafiają do `unsure`, podobnie jak te, które model sam oznaczył jako niepewne.
 */
function exerciseFrom(raw: unknown): Omit<PhotoExercise, 'name' | 'match'> | null {
  const o = rec(raw);
  const read = str(pick(o, 'nazwa', 'name'), 80);
  if (!read) return null;
  let sets = str(pick(o, 'serie', 'sets'), 10);
  let reps = str(pick(o, 'powtórzenia', 'powtorzenia', 'reps'), 20);
  const sx = reps.match(/^(\d{1,2})\s*[x×]\s*(.+)$/i);
  if (sx && !sets) [sets, reps] = [sx[1], sx[2].trim()];
  const { load, rpe } = cleanLoad(str(pick(o, 'ciężar', 'ciezar', 'load'), 30));
  const notes = str(pick(o, 'uwagi', 'notes'), 200);
  const flagged = Array.isArray(o.niepewne) ? (o.niepewne as unknown[]).map((x) => normalize(String(x))) : [];
  const unsure = new Set<PhotoField>();
  for (const f of ['nazwa', 'serie', 'powtórzenia', 'ciężar', 'uwagi'] as PhotoField[]) if (flagged.includes(normalize(f))) unsure.add(f);
  if (sets && !SETS_OK.test(sets)) unsure.add('serie');
  if (sets && SETS_OK.test(sets) && Number(sets.split(/[-–]/).pop()) > 12) unsure.add('serie');
  if (reps && !REPS_OK.test(reps)) unsure.add('powtórzenia');
  if (load && !LOAD_OK.test(load)) unsure.add('ciężar');
  for (const [f, v] of [['nazwa', read], ['serie', sets], ['powtórzenia', reps], ['ciężar', load]] as [PhotoField, string][]) if (v.includes('?')) unsure.add(f);
  return { read: read.replace(/\?/g, '').trim(), sets: sets.replace(/\?/g, ''), reps: reps.replace(/\?/g, ''), load: load.replace(/\?/g, ''), rpe, notes, unsure: [...unsure] };
}

const WEEKDAYS: [RegExp, number][] = [
  [/\bpon/, 1],
  [/\bwt|wtorek/, 2],
  [/\bsr|sroda/, 3],
  [/\bczw/, 4],
  [/\bpt\b|piatek/, 5],
  [/\bsob/, 6],
  [/\bniedz|\bnd\b/, 7],
];
export function weekdayOf(name: string): number | undefined {
  const n = normalize(name);
  return WEEKDAYS.find(([r]) => r.test(n))?.[1];
}

/* ---------- dopasowanie do biblioteki ---------- */

const bigrams = (s: string) => {
  const t = ` ${s} `;
  const out: string[] = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
};

/** Podobieństwo nazw 0–1 (współczynnik Dice na parach liter, bez ogonków i wielkości liter). */
function dice(x: string, y: string): number {
  if (!x || !y) return 0;
  if (x === y) return 1;
  const ba = bigrams(x);
  const bb = bigrams(y);
  const pool = new Map<string, number>();
  for (const g of bb) pool.set(g, (pool.get(g) ?? 0) + 1);
  let hit = 0;
  for (const g of ba) {
    const n = pool.get(g) ?? 0;
    if (n > 0) (hit++, pool.set(g, n - 1));
  }
  return (2 * hit) / (ba.length + bb.length);
}

const plain = (s: string) => normalize(s).replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Podobieństwo nazw 0–1 (współczynnik Dice na parach liter, bez ogonków i wielkości liter).
 * Ten sam klucz słownika PL–EN (Przysiad ze sztangą = Back Squat) to pełne dopasowanie; podobieństwo kluczy
 * angielskich nie liczy się (push up i pull up są do siebie podobne, ćwiczenia nie).
 */
export function nameSimilarity(a: string, b: string): number {
  if (exerciseKey(a) === exerciseKey(b)) return 1;
  return dice(plain(a), plain(b));
}

export const MATCH_SURE = 0.78;
export const MATCH_GUESS = 0.55;

/** Najbliższa nazwa z biblioteki. */
export function matchLibrary(read: string, library: string[]): { name: string; match: PhotoExercise['match']; score: number } {
  let best = '';
  let score = 0;
  for (const n of library) {
    const s = nameSimilarity(read, n);
    if (s > score) [best, score] = [n, s];
  }
  if (score >= MATCH_SURE) return { name: best, match: 'sure', score };
  if (score >= MATCH_GUESS) return { name: best, match: 'guess', score };
  return { name: read, match: 'none', score };
}

/* ---------- walidacja całej odpowiedzi ---------- */

/**
 * Odpowiedź funkcji → plan do podglądu. null, gdy nie ma ani jednego ćwiczenia.
 * Najwyżej 14 dni po 30 ćwiczeń (zabezpieczenie przed śmieciami).
 */
export function validatePhotoPlan(raw: unknown, library: string[] = []): PhotoPlan | null {
  const o = rec(raw);
  const daysRaw = pick(o, 'dni', 'days');
  if (!Array.isArray(daysRaw)) return null;
  const days: PhotoDay[] = [];
  for (const [i, d] of daysRaw.slice(0, 14).entries()) {
    const dr = rec(d);
    const exRaw = pick(dr, 'ćwiczenia', 'cwiczenia', 'exercises');
    if (!Array.isArray(exRaw)) continue;
    const exercises: PhotoExercise[] = [];
    for (const e of exRaw.slice(0, 30)) {
      const x = exerciseFrom(e);
      if (!x) continue;
      const m = matchLibrary(x.read, library);
      const unsure = new Set(x.unsure);
      if (m.match !== 'sure') unsure.add('nazwa');
      exercises.push({ ...x, name: m.name, match: m.match, unsure: [...unsure] });
    }
    if (!exercises.length) continue;
    const name = str(pick(dr, 'nazwa', 'name'), 60) || `Trening ${String.fromCharCode(65 + (i % 26))}`;
    days.push({ name, day: weekdayOf(name), exercises });
  }
  if (!days.length) return null;
  const note = str(pick(o, 'uwagi', 'note'), 300);
  return note ? { days, note } : { days };
}

export const unsureCount = (p: PhotoPlan) => p.days.reduce((n, d) => n + d.exercises.filter((e) => e.unsure.length).length, 0);

/** Pola zaznaczone w podglądzie „do sprawdzenia” (nazwa, serie, powtórzenia, ciężar) — tyle, ile widać na ekranie. */
const SHOWN: PhotoField[] = ['nazwa', 'serie', 'powtórzenia', 'ciężar'];
export const unsureFields = (p: PhotoPlan) => p.days.reduce((n, d) => n + d.exercises.reduce((k, e) => k + e.unsure.filter((u) => SHOWN.includes(u)).length, 0), 0);

/** Plan z podglądu (po poprawkach trenera): jeden tydzień, dzień z kartki = jednostka treningowa. */
export function photoToPlan(p: PhotoPlan, o: { clientId: string; name: string; startDate: string; active: boolean }): Plan {
  const workouts: PlanWorkout[] = p.days.map((d) => ({
    id: uid(),
    name: d.name,
    ...(d.day ? { day: d.day } : {}),
    exercises: d.exercises
      .filter((e) => e.name.trim())
      .map(
        (e): PlanExercise => ({
          id: uid(),
          name: e.name.trim(),
          ...(e.notes ? { notes: e.notes } : {}),
          groups: [{ type: 'Robocze', sets: e.sets.trim() || '1', reps: e.reps.trim(), load: e.load.trim(), rpe: e.rpe.trim() }],
        }),
      ),
  }));
  return { id: uid(), clientId: o.clientId, name: o.name.trim() || 'Plan ze zdjęcia', startDate: o.startDate, active: o.active, weeks: [{ id: uid(), name: 'Tydzień 1', workouts }] };
}

/* ---------- przykład (tryb demo / bez wdrożonej funkcji) ---------- */

/** Przykładowa odpowiedź funkcji: tak wygląda odczyt odręcznej kartki z dwoma dniami. */
export const PHOTO_SAMPLE = {
  dni: [
    {
      nazwa: 'Poniedziałek: dół',
      ćwiczenia: [
        { nazwa: 'Przysiad ze sztangą', serie: '4', powtórzenia: '6', ciężar: '80 kg', uwagi: 'tempo 3-1-1-0' },
        { nazwa: 'Martwy ciąg rumuński', serie: '3', powtórzenia: '8-10', ciężar: '60', uwagi: '' },
        { nazwa: 'Wykroki z hantlami', serie: '3', powtórzenia: '10/10', ciężar: '2x14?', uwagi: '', niepewne: ['ciężar'] },
        { nazwa: 'Deska', serie: '3', powtórzenia: '40 s', ciężar: '', uwagi: '' },
      ],
    },
    {
      nazwa: 'Czwartek: góra',
      ćwiczenia: [
        { nazwa: 'Wyciskanie sztangi na ławce', serie: '4', powtórzenia: '5', ciężar: '70 kg RPE 8', uwagi: '' },
        { nazwa: 'Wiosłowanie hantlem', serie: '3', powtórzenia: '10', ciężar: '24', uwagi: 'pauza na górze' },
        { nazwa: 'Podciąganie', serie: '3', powtórzenia: 'max', ciężar: '', uwagi: '' },
        { nazwa: 'Face pull', serie: '3', powtórzenia: '15', ciężar: 'guma', uwagi: '' },
      ],
    },
  ],
  uwagi: 'Przykładowy odczyt. Po wdrożeniu funkcji tu pojawi się plan z Twojego zdjęcia.',
};

/** Komunikat z błędu funkcji (status HTTP + treść { error }). */
export function planPhotoError(status: number | undefined, body: unknown): string {
  const msg = typeof rec(body).error === 'string' ? (rec(body).error as string) : '';
  if (msg) return msg;
  if (status == null) return 'Brak połączenia z odczytem AI. Sprawdź internet.';
  if (status === 404) return 'Odczyt planu ze zdjęcia nie jest jeszcze włączony (funkcja „read-plan” w Supabase).';
  if (status === 401) return 'Sesja wygasła. Zaloguj się ponownie.';
  if (status === 429) return 'Dzienny limit odczytów wykorzystany. Spróbuj jutro.';
  return 'Nie udało się odczytać planu ze zdjęcia.';
}
