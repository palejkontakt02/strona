import { barbellByName, platesFor, round25 } from './strength';
import { numIn } from './parse';

/**
 * Kalkulator rozgrzewki (odtwarzacz treningu podopiecznego): serie rozgrzewkowe do ciężaru pierwszej serii roboczej.
 * Tylko podpowiedź w widoku: serie rozgrzewki nie trafiają do zapisu treningu.
 */

/** Gryf olimpijski (kg). */
export const BAR_KG = 20;
/** Od jakiego ciężaru serii roboczej podpowiadamy rozgrzewkę (sztanga). */
export const WARMUP_MIN_KG = 40;

export interface WarmupStep {
  kg: number;
  reps: number;
  /** Ułamek ciężaru roboczego (0 = pusty gryf). */
  pct: number;
  /** Talerze na stronę (pusty: sam gryf). */
  perSide: number[];
}

/** Drabinka (ułamek, powtórzenia) zależnie od ciężaru: lżejszy ciężar = mniej kroków. */
function ladder(target: number): [number, number][] {
  if (target < 60) return [[0.5, 5], [0.75, 3]];
  if (target < 100) return [[0.4, 5], [0.6, 3], [0.8, 2]];
  return [[0.4, 5], [0.6, 3], [0.75, 2], [0.9, 1]];
}

/**
 * Serie rozgrzewkowe do ciężaru `target`: pusty gryf × 10, potem kroki procentowe zaokrąglone do 2,5 kg.
 * Pomija kroki ≤ gryfu, kroki ≥ ciężaru roboczego i powtórzone ciężary. Poniżej gryfu: brak rozgrzewki.
 */
export function warmupSteps(target: number, bar = BAR_KG): WarmupStep[] {
  if (!Number.isFinite(target) || target <= bar) return [];
  const out: WarmupStep[] = [{ kg: bar, reps: 10, pct: 0, perSide: [] }];
  for (const [pct, reps] of ladder(target)) {
    const kg = round25(target * pct);
    if (kg <= bar || kg >= target || out.some((s) => s.kg === kg)) continue;
    out.push({ kg, reps, pct, perSide: platesFor(kg, bar).perSide });
  }
  return out;
}

export interface WarmupExercise {
  name: string;
  cardio?: boolean;
  timed?: boolean;
  sets: { load: string; warmup?: boolean; done?: boolean; unit?: string }[];
}

/**
 * Ćwiczenie, przy którym pokazać „Rozgrzewka”: pierwsze ćwiczenie siłowe ze sztangą w treningu, którego pierwsza
 * seria robocza ma ≥ 40 kg. Znika, gdy w tym ćwiczeniu zaliczono już serię roboczą. Null: nie pokazywać.
 */
export function warmupTarget(exercises: WarmupExercise[]): { index: number; kg: number } | null {
  for (let i = 0; i < exercises.length; i++) {
    const e = exercises[i];
    if (e.cardio || e.timed || !barbellByName(e.name)) continue;
    const work = e.sets.filter((s) => !s.warmup && !s.unit);
    const first = work[0];
    const kg = first ? numIn(first.load, 0.01, 2000) : null;
    if (kg == null || kg < WARMUP_MIN_KG) continue;
    if (work.some((s) => s.done)) return null;
    return { index: i, kg };
  }
  return null;
}
