/**
 * Tablica rekordów (Postępy → Moje rekordy), rekordy wg liczby powtórzeń, rekord w zasięgu
 * i dane do czytelnego wykresu jednego ćwiczenia. Liczą się serie zapisane w aplikacji.
 * Czyste funkcje, testy w recordBoard.test.ts.
 */
import type { ISODate, TrainingSession } from '../domain';
import { addDays, daysBetween } from './dates';
import { liftDays, mainLifts, plainE1, type LiftDay, type LiftSetRow } from './progressBase';
import { countedSessions } from './recordStart';
import { roundLoad } from './strength';

export interface BoardRow {
  name: string;
  /** Najcięższa seria w historii. */
  load: number;
  reps: number;
  date: ISODate;
  /** Rekord z ostatnich 14 dni. */
  fresh: boolean;
  /** Przyrost od pierwszego treningu z tym ćwiczeniem (kg). */
  gain: number;
  firstLoad: number;
  firstDate: ISODate;
  /** Najlepsze szacowane maksimum i jego przyrost od pierwszego treningu. */
  e1: number;
  e1Date: ISODate;
  e1Gain: number;
}

const heavier = (a: { load: number; reps: number }, b: { load: number; reps: number }) => a.load > b.load || (a.load === b.load && a.reps > b.reps);

export function boardRow(days: LiftDay[], name: string, today: ISODate): BoardRow | null {
  if (!days.length) return null;
  const first = days[0];
  let top = days[0];
  let est = days[0];
  for (const d of days) {
    if (heavier(d, top)) top = d;
    if (d.e1 > est.e1) est = d;
  }
  return {
    name,
    load: top.load,
    reps: top.reps,
    date: top.date,
    fresh: days.length > 1 && top.date >= addDays(today, -14),
    gain: Math.round((top.load - first.load) * 100) / 100,
    firstLoad: first.load,
    firstDate: first.date,
    e1: est.e1,
    e1Date: est.date,
    e1Gain: Math.round((est.e1 - first.e1) * 10) / 10,
  };
}

/** Tablica: główne ćwiczenia (najwyżej `n`), kolejność jak w `mainLifts`. */
export function recordBoard(sessions: TrainingSession[], today: ISODate, n = 6): BoardRow[] {
  const upTo = countedSessions(sessions).filter((s) => s.date <= today);
  return mainLifts(upTo, today, n)
    .map((name) => boardRow(liftDays(upTo, name), name, today))
    .filter((r): r is BoardRow => !!r);
}

export interface NearRecord {
  name: string;
  /** Propozycja: rekordowy ciężar plus jeden krok, te same powtórzenia. */
  load: number;
  reps: number;
  lastLoad: number;
  lastReps: number;
  lastDate: ISODate;
  /** Zapas powtórzeń przy ostatniej serii (z oceny wysiłku), gdy znany. */
  spare: number | null;
}

/** Krok ciężaru dla sprzętu z nazwy: sztanga 2,5 kg, hantle 1 kg (do 10 kg) albo 2 kg. */
export function nextLoad(load: number, name: string): number {
  for (const step of [1, 2, 2.5, 5]) {
    const v = roundLoad(load + step, name);
    if (v > load) return v;
  }
  return load + 2.5;
}

/**
 * Rekord najbliżej: ćwiczenie, w którym ostatni trening (do 21 dni wstecz) był na poziomie rekordu,
 * najlepiej z zapasem. `prefer` — ćwiczenia z najbliższego treningu z planu (mają pierwszeństwo).
 */
export function nearestRecord(sessions: TrainingSession[], today: ISODate, prefer: string[] = []): NearRecord | null {
  const upTo = countedSessions(sessions).filter((s) => s.date <= today);
  const pref = new Set(prefer.map((p) => p.trim().toLocaleLowerCase('pl')));
  let best: (NearRecord & { score: number }) | null = null;
  for (const name of mainLifts(upTo, today, 8)) {
    const days = liftDays(upTo, name);
    if (days.length < 2) continue;
    const last = days[days.length - 1];
    if (last.date < addDays(today, -21)) continue;
    const top = days.reduce((a, d) => (heavier(d, a) ? d : a), days[0]);
    if (last.load < top.load) continue;
    const row = last.sets.filter((x) => x.load === last.load).reduce((a: LiftSetRow | null, x) => (!a || x.reps > a.reps ? x : a), null);
    const spare = row?.rpe != null ? Math.max(0, Math.round(10 - row.rpe)) : null;
    const score = (pref.has(name.toLocaleLowerCase('pl')) ? 10 : 0) + (spare ?? 1) - daysBetween(last.date, today) / 30;
    if (!best || score > best.score) best = { name, load: nextLoad(last.load, name), reps: last.reps, lastLoad: last.load, lastReps: last.reps, lastDate: last.date, spare, score };
  }
  if (!best) return null;
  const { score: _s, ...out } = best;
  return out;
}

/* ---------- rekordy wg liczby powtórzeń ---------- */

export const REP_STEPS = [1, 3, 5, 8, 10] as const;

export interface RepRecord {
  reps: number;
  /** Najcięższa seria na co najmniej tyle powtórzeń; null = jeszcze nie próbował. */
  load: number | null;
  date: ISODate | null;
  fresh: boolean;
  /** Szacunek z najlepszej serii, gdy nie próbował. */
  est: number | null;
}

export function repRecords(days: LiftDay[], name: string, today: ISODate): RepRecord[] {
  const best = days.reduce((a, d) => Math.max(a, d.e1), 0);
  return REP_STEPS.map((n) => {
    let load: number | null = null;
    let date: ISODate | null = null;
    for (const d of days)
      for (const s of d.sets)
        if (s.reps >= n && (load == null || s.load > load)) {
          load = s.load;
          date = d.date;
        }
    const est = load == null && best > 0 ? roundLoad(n === 1 ? best : best / (1 + n / 30), name) : null;
    return { reps: n, load, date, fresh: !!date && days.length > 1 && date >= addDays(today, -14), est };
  });
}

/** „Rekord na 8 i 10 powtórzeń ma ponad miesiąc.” albo null. */
export function staleRepsText(recs: RepRecord[], today: ISODate): string | null {
  const old = recs.filter((r) => r.date && r.date < addDays(today, -30) && r.reps >= 5).map((r) => r.reps);
  if (!old.length) return null;
  const list = old.length === 1 ? String(old[0]) : `${old.slice(0, -1).join(', ')} i ${old[old.length - 1]}`;
  return `Rekord na ${list} powtórzeń ma ponad miesiąc. W lżejszym tygodniu łatwo ${old.length === 1 ? 'go' : 'je'} poprawić.`;
}

/* ---------- wykres jednego ćwiczenia ---------- */

export interface ExerciseChart {
  /** Najcięższa seria z każdego treningu w zakresie (od najstarszego). */
  pts: LiftDay[];
  first: LiftDay | null;
  best: LiftDay | null;
  last: LiftDay | null;
  /** Najlepszy minus pierwszy (kg). */
  gain: number;
}

export function exerciseChart(sessions: TrainingSession[], name: string, from: ISODate, to: ISODate): ExerciseChart {
  const pts = liftDays(sessions, name).filter((d) => d.date >= from && d.date <= to);
  if (!pts.length) return { pts, first: null, best: null, last: null, gain: 0 };
  const best = pts.reduce((a, d) => (heavier(d, a) ? d : a), pts[0]);
  return { pts, first: pts[0], best, last: pts[pts.length - 1], gain: Math.round((best.load - pts[0].load) * 100) / 100 };
}

/** „×2 w 16 miesięcy”: ile razy więcej niż na starcie; null, gdy przyrost poniżej 10%. */
export function timesMore(first: number, now: number): string | null {
  if (first <= 0 || now / first < 1.1) return null;
  const r = now / first;
  return `×${(Math.round(r * 10) / 10).toLocaleString('pl-PL')}`;
}

export { plainE1 };
