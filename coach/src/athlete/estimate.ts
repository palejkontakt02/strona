import type { Plan, PlanExercise, PlanWorkout, RunProfile } from '../domain';
import { cardioByName } from '../lib/run';
import { planRunTotals } from '../lib/running';
import { parseRest, repsN, secOf } from '../lib/parse';

/** Czas pracy jednej serii siłowej (s), gdy plan nie podaje czasu. */
const SET_WORK_SEC = 40;
/** Przerwa, gdy plan jej nie podaje (s). */
const DEFAULT_REST_SEC = 90;
/** Zmiana ćwiczenia: ustawienie sprzętu, przejście (s). */
const SWITCH_SEC = 60;
/** Krótszy zapis (np. przerwany albo wpisany „na szybko”) nie mówi, ile trwa ta jednostka. */
const MIN_REAL_MIN = 15;

/**
 * Szacowany czas jednostki w minutach (zaokrąglony do 5) na ekran Dziś:
 * mediana z 3 ostatnich pełnych zapisów tej jednostki, a bez nich z serii i przerw z planu (bieg: z odcinków).
 * Null, gdy jednostka nie ma ćwiczeń.
 */
export function workoutMinutes(
  k: Pick<PlanWorkout, 'id' | 'exercises'> & { name?: string },
  sessions: { workoutId?: string; planId?: string; duration?: number; date: string; stoppedForPain?: unknown; stopped?: unknown; cut?: unknown; short?: unknown }[],
  run?: RunProfile,
  plan?: Pick<Plan, 'id' | 'weeks'> | null,
): number | null {
  // ta sama jednostka w innych tygodniach planu ma inne id — liczy się nazwa jednostki w tym planie
  const nameOf = new Map((plan?.weeks ?? []).flatMap((w) => w.workouts.map((x) => [x.id, x.name] as const)));
  const sameUnit = (s: { workoutId?: string; planId?: string }) =>
    s.workoutId === k.id || (!!plan && !!k.name && s.planId === plan.id && !!s.workoutId && nameOf.get(s.workoutId) === k.name);
  // mediana z 3 ostatnich pełnych treningów tej jednostki (bez przerwanych, skróconych i bardzo krótkich wpisów)
  const recent = sessions
    .filter((s) => sameUnit(s) && (s.duration ?? 0) >= MIN_REAL_MIN && !s.stoppedForPain && !s.stopped && !s.cut && !s.short)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
    .map((s) => s.duration!)
    .sort((a, b) => a - b);
  if (recent.length) return round5(recent[Math.floor((recent.length - 1) / 2)]);
  const ex = k.exercises.filter((e) => e.name.trim());
  if (!ex.length) return null;
  const sec = ex.reduce((a, e) => a + exerciseSec(e, run).total, 0);
  return sec > 0 ? round5(sec / 60) : null;
}

/** Czas jednego ćwiczenia z planu (s): serie, przerwy między seriami i przejście do następnego. */
export function exerciseSec(e: PlanExercise, run?: RunProfile): { total: number; rest: number; sets: number } {
  if (e.cardio ?? cardioByName(e.name)) return { total: planRunTotals(e.groups, run).min * 60, rest: 0, sets: 0 };
  // przerwa po każdej serii poza ostatnią w ćwiczeniu (także między wierszami: rozgrzewka → robocze → back-off)
  const total = e.groups.reduce((a, g) => a + Math.max(1, Math.round(repsN(g.sets) ?? 1)), 0);
  let left = total;
  let sec = 0;
  let pause = 0;
  for (const g of e.groups) {
    const n = Math.max(1, Math.round(repsN(g.sets) ?? 1));
    const t = secOf(g.reps);
    const work = t != null && /[:'s]|min/i.test(g.reps) ? t : SET_WORK_SEC;
    const rest = parseRest(g.rest ?? e.rest) || DEFAULT_REST_SEC;
    left -= n;
    const r = (left > 0 ? n : n - 1) * rest;
    pause += r;
    sec += n * work + r;
  }
  return { total: sec + SWITCH_SEC, rest: pause, sets: total };
}

const round5 = (m: number) => Math.max(5, Math.round(m / 5) * 5);
