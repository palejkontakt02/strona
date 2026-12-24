import type { ISODate, Plan, TrainingSession } from '../domain';
import { addDays, weekStart } from './dates';
import { tonnage } from './load';
import { workingSets } from './progressMuscles';
import { runTotals } from './running';
import { exerciseE1, records } from './strength';
import { weekStreak } from './weekStreak';

/**
 * Podsumowanie roku podopiecznego („Twój 2026”, zakładka Postępy): liczby do karty i obrazu do udostępnienia.
 * Czysta logika (testy: yearRecap.test.ts), rysowanie obrazu w athlete/progress/yearCard.ts.
 */

export interface YearJump {
  name: string;
  /** Szacowany maks. (e1RM, kg) na początku i na końcu roku. */
  from: number;
  to: number;
}

export interface YearRecap {
  year: number;
  sessions: number;
  /** Podniesione łącznie (kg). */
  tonnage: number;
  records: number;
  /** Najdłuższa seria tygodni z rzędu w tym roku. */
  bestStreak: number;
  /** Seria liczona z planem (tydzień zaliczony = plan wykonany) albo po prostu tygodnie z treningiem. */
  streakKind: 'plan' | 'weeks';
  topExercise: { name: string; sets: number } | null;
  jump: YearJump | null;
  minutes: number;
  runKm: number;
}

/** Ile dni od początku i od końca obecności ćwiczenia w roku liczy się jako „początek” i „koniec”. */
const EDGE_DAYS = 28;
const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Który rok pokazać na karcie sezonowej: w grudniu bieżący, w pierwszych 2 tygodniach stycznia poprzedni.
 * Poza tym null (karta schowana, zostaje link „Podsumowanie roku”).
 */
export function seasonalYear(today: ISODate): number | null {
  const y = Number(today.slice(0, 4));
  const m = today.slice(5, 7);
  const d = Number(today.slice(8, 10));
  if (m === '12') return y;
  if (m === '01' && d <= 14) return y - 1;
  return null;
}

/** Rok do linku „Podsumowanie roku”: sezonowy, a poza sezonem bieżący (gdy są w nim treningi) albo poprzedni. */
export function recapYear(sessions: TrainingSession[], today: ISODate): number | null {
  const s = seasonalYear(today);
  const has = (y: number) => sessions.some((x) => x.date.startsWith(`${y}-`) && x.date <= today);
  if (s != null) return has(s) ? s : null;
  const y = Number(today.slice(0, 4));
  if (has(y)) return y;
  return has(y - 1) ? y - 1 : null;
}

/** Najdłuższa seria tygodni roku: z planem (gdy jest choć jeden tydzień z wykonanym planem), inaczej tygodnie z co najmniej jednym treningiem. */
function streakOf(year: number, sessions: TrainingSession[], plans: Plan[], today: ISODate, absent?: (monday: ISODate) => boolean): { best: number; kind: 'plan' | 'weeks' } {
  const from = `${year}-01-01`;
  const to = `${year}-12-31` < today ? `${year}-12-31` : today;
  const inYear = (mon: ISODate) => addDays(mon, 6) >= from && mon <= to;
  if (plans.length) {
    const ws = weekStreak(plans, sessions, to, absent, 100000);
    const cells = ws.cells.filter((c) => inYear(c.monday));
    if (cells.some((c) => c.state === 'ok' || c.state === 'miss')) {
      let run = 0;
      let best = 0;
      for (const c of cells) {
        if (c.state === 'ok') best = Math.max(best, ++run);
        else if (c.state === 'miss') run = 0;
      }
      // żaden tydzień z planem nie zaliczony w całości: zostaje zwykła seria tygodni z treningiem
      if (best > 0) return { best, kind: 'plan' };
    }
  }
  const weeks = new Set(sessions.filter((s) => s.date >= from && s.date <= to).map((s) => weekStart(s.date)));
  let best = 0;
  let run = 0;
  let prev: ISODate | null = null;
  for (const m of [...weeks].sort()) {
    run = prev && addDays(prev, 7) === m ? run + 1 : 1;
    best = Math.max(best, run);
    prev = m;
  }
  return { best, kind: 'weeks' };
}

/** Największy skok szac. maks. w roku: najlepszy wynik z pierwszych i z ostatnich 4 tygodni ćwiczenia w roku. */
function biggestJump(ss: TrainingSession[]): YearJump | null {
  const by = new Map<string, { date: ISODate; e1: number }[]>();
  for (const s of ss)
    for (const e of s.exercises) {
      if (e.cardio || e.timed) continue;
      const v = exerciseE1(e);
      if (v == null) continue;
      if (!by.has(e.name)) by.set(e.name, []);
      by.get(e.name)!.push({ date: s.date, e1: v });
    }
  let best: YearJump | null = null;
  for (const [name, list] of by) {
    const dates = [...new Set(list.map((x) => x.date))].sort();
    if (dates.length < 2) continue;
    const first = dates[0];
    const last = dates[dates.length - 1];
    if (addDays(first, EDGE_DAYS) >= last) continue; // za krótko, żeby mówić o początku i końcu
    const from = Math.max(...list.filter((x) => x.date <= addDays(first, EDGE_DAYS)).map((x) => x.e1));
    const to = Math.max(...list.filter((x) => x.date >= addDays(last, -EDGE_DAYS)).map((x) => x.e1));
    const gain = to - from;
    if (gain < 0.5) continue;
    if (!best || gain > best.to - best.from) best = { name, from: r1(from), to: r1(to) };
  }
  return best;
}

export function yearRecap(sessions: TrainingSession[], year: number, today: ISODate, plans: Plan[] = [], absent?: (monday: ISODate) => boolean): YearRecap {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const ss = sessions.filter((s) => s.date >= from && s.date <= to && s.date <= today);
  const setsBy = new Map<string, number>();
  for (const s of ss)
    for (const e of s.exercises) {
      const n = workingSets(e);
      if (n && !e.timed && e.name.trim()) setsBy.set(e.name, (setsBy.get(e.name) ?? 0) + n);
    }
  let topExercise: YearRecap['topExercise'] = null;
  for (const [name, sets] of setsBy) if (!topExercise || sets > topExercise.sets) topExercise = { name, sets };
  // rekordy z całej historii (punkt odniesienia z poprzednich lat), liczone w tym roku
  const recs = records(sessions.filter((s) => s.date <= today)).filter((r) => r.date >= from && r.date <= to).length;
  const streak = streakOf(year, sessions, plans, today, absent);
  return {
    year,
    sessions: ss.length,
    tonnage: ss.reduce((a, s) => a + tonnage(s), 0),
    records: recs,
    bestStreak: streak.best,
    streakKind: streak.kind,
    topExercise,
    jump: biggestJump(ss),
    minutes: ss.reduce((a, s) => a + (s.duration ?? 0), 0),
    runKm: r1(ss.reduce((a, s) => a + (runTotals(s, true)?.km ?? 0), 0)),
  };
}
