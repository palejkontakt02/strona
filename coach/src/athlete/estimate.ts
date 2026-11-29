import type { PlanWorkout, RunProfile } from '../domain';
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
  k: Pick<PlanWorkout, 'id' | 'exercises'>,
  sessions: { workoutId?: string; duration?: number; date: string; stoppedForPain?: unknown }[],
  run?: RunProfile,
): number | null {
  // mediana z 3 ostatnich pełnych treningów tej jednostki (bez przerwanych i bardzo krótkich wpisów)
  const recent = sessions
    .filter((s) => s.workoutId === k.id && (s.duration ?? 0) >= MIN_REAL_MIN && !s.stoppedForPain)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 3)
    .map((s) => s.duration!)
    .sort((a, b) => a - b);
  if (recent.length) return round5(recent[Math.floor((recent.length - 1) / 2)]);
  const ex = k.exercises.filter((e) => e.name.trim());
  if (!ex.length) return null;
  let sec = 0;
  for (const e of ex) {
    if (e.cardio ?? cardioByName(e.name)) {
      sec += planRunTotals(e.groups, run).min * 60;
      continue;
    }
    for (const g of e.groups) {
      const n = Math.max(1, Math.round(repsN(g.sets) ?? 1));
      const t = secOf(g.reps);
      const work = t != null && /[:'s]|min/i.test(g.reps) ? t : SET_WORK_SEC;
      const rest = parseRest(g.rest ?? e.rest) || DEFAULT_REST_SEC;
      sec += n * work + Math.max(0, n - 1) * rest;
    }
    sec += SWITCH_SEC;
  }
  return sec > 0 ? round5(sec / 60) : null;
}

const round5 = (m: number) => Math.max(5, Math.round(m / 5) * 5);
