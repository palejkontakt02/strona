/**
 * Kopiowanie treningu / planu na inną osobę z przeliczeniem ciężarów na jej maksy.
 * Kilogramy ze źródła = procent maksa źródłowej osoby → ten sam procent maksa docelowej osoby
 * (maks.: test 1RM albo szacowany 1RM z historii, `currentMax` w strength.ts). Zapis w % i względny („-10%”)
 * zostaje bez zmian (liczy się sam od maksów nowej osoby). Brak danych którejś osoby → „wpisz ręcznie”, ciężar pusty.
 * Czyste funkcje, testy w planCopy.test.ts.
 */
import type { Plan, PlanExercise, PlanWorkout } from '../domain';
import { uid } from '../format';
import { planFromTemplate } from './analytics';
import { cardioByName, isTimed } from './run';
import { normName } from './progressMuscles';
import { round25 } from './strength';

export interface CopyOptions {
  /** Zaokrąglaj do 2,5 kg (wyłączone: co 0,5 kg). */
  round: boolean;
  /** Zostaw powtórzenia ze źródła (wyłączone: puste, do wpisania). */
  keepReps: boolean;
}

export const COPY_DEFAULTS: CopyOptions = { round: true, keepReps: true };

/** Maks. osoby dla ćwiczenia (kg) albo null, gdy brak danych. */
export type MaxFn = (exerciseName: string) => number | null;

const fmt = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');
const KG = /^\s*(\d+(?:[.,]\d+)?)\s*(kg)?\s*$/i;
const RANGE = /^\s*(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)\s*(kg)?\s*$/i;
const toN = (s: string) => parseFloat(s.replace(',', '.'));

/** Ćwiczenie bez kilogramów do przeliczania: bieg / cardio, na czas. */
export const noLoadCopy = (e: Pick<PlanExercise, 'name' | 'cardio' | 'timed' | 'groups'>) => !!(e.cardio ?? cardioByName(e.name)) || isTimed(e);

/**
 * Ciężar serii po przeliczeniu (`ratio` = maks. docelowej / maks. źródłowej).
 * Puste, % i inny zapis (guma, BW) — bez zmian; kg bez `ratio` — puste i `manual`.
 */
export function convertLoad(load: string, ratio: number | null, round: boolean): { load: string; manual: boolean; changed: boolean } {
  const r = (v: number) => (round ? round25(v) : Math.round(v * 2) / 2);
  const kg = String(load ?? '').match(KG);
  const rg = String(load ?? '').match(RANGE);
  if (!kg && !rg) return { load, manual: false, changed: false };
  if (ratio == null || !(ratio > 0)) return { load: '', manual: true, changed: true };
  if (kg) return { load: fmt(r(toN(kg[1]) * ratio)), manual: false, changed: true };
  return { load: `${fmt(r(toN(rg![1]) * ratio))}–${fmt(r(toN(rg![2]) * ratio))}`, manual: false, changed: true };
}

export interface ExerciseCopy {
  name: string;
  srcMax: number | null;
  dstMax: number | null;
  /** maks. docelowej / maks. źródłowej (null — brak danych którejś osoby). */
  ratio: number | null;
  /** Są kilogramy do przeliczenia, a brakuje maksa: ciężar pusty, trener wpisze ręcznie. */
  manual: boolean;
  /** Bez kg do przeliczenia (%, RPE, masa ciała, bieg, na czas): zostaje jak w źródle. */
  same: boolean;
  /** Ciężar zapisany w % maksa — liczy się sam od maksa nowej osoby. */
  pct: boolean;
  /** Kilogramy serii roboczych (bez rozgrzewki) przed i po, np. ['80', '100'] → ['62,5', '77,5']. */
  from: string[];
  to: string[];
}

/** Ćwiczenia źródła z przeliczeniem (każde ćwiczenie raz, po nazwie) — podgląd przed zapisem. */
export function copyPreview(workouts: PlanWorkout[], src: MaxFn, dst: MaxFn, opts: CopyOptions = COPY_DEFAULTS, override: Record<string, number> = {}): ExerciseCopy[] {
  const out = new Map<string, ExerciseCopy>();
  for (const k of workouts)
    for (const e of k.exercises) {
      const key = normName(e.name);
      if (!key || out.has(key)) continue;
      const srcMax = src(e.name);
      const dstMax = override[key] ?? dst(e.name);
      const ratio = srcMax && dstMax ? dstMax / srcMax : null;
      const work = e.groups.filter((g) => g.type !== 'Rozgrzewka');
      const kgs = noLoadCopy(e) ? [] : work.filter((g) => KG.test(g.load) || RANGE.test(g.load));
      const from = kgs.map((g) => g.load.replace(/\s*kg\s*$/i, '').replace('.', ','));
      const to = kgs.map((g) => convertLoad(g.load, ratio, opts.round).load);
      const pct = !noLoadCopy(e) && e.groups.some((g) => /^\s*\d+(?:[.,]\d+)?\s*%\s*$/.test(g.load));
      out.set(key, { name: e.name.trim(), srcMax, dstMax, ratio, manual: kgs.length > 0 && ratio == null, same: kgs.length === 0, pct, from, to });
    }
  return [...out.values()];
}

/** Ćwiczenia po przeliczeniu: nowe id, kg na maksy docelowej osoby; `override` — maks. wpisany ręcznie (klucz: normName). */
export function convertExercises(ex: PlanExercise[], src: MaxFn, dst: MaxFn, opts: CopyOptions = COPY_DEFAULTS, override: Record<string, number> = {}): PlanExercise[] {
  return structuredClone(ex).map((e) => {
    const skip = noLoadCopy(e);
    const s = skip ? null : src(e.name);
    const d = skip ? null : override[normName(e.name)] ?? dst(e.name);
    const ratio = s && d ? d / s : null;
    return {
      ...e,
      id: uid(),
      groups: e.groups.map((g) => ({
        ...g,
        load: skip ? g.load : convertLoad(g.load, ratio, opts.round).load,
        reps: opts.keepReps || skip ? g.reps : '',
      })),
    };
  });
}

/** Jednostka treningowa dla innej osoby: nowe id, bez terminu i stanu (przeniesienia, odpuszczenia) ze źródła. Rozgrzewka z biblioteki zostaje. */
export function copyWorkout(k: PlanWorkout, src: MaxFn, dst: MaxFn, opts: CopyOptions = COPY_DEFAULTS, override: Record<string, number> = {}): PlanWorkout {
  return { id: uid(), name: k.name, day: k.day, ...(k.warmup ? { warmup: structuredClone(k.warmup) } : {}), exercises: convertExercises(k.exercises, src, dst, opts, override) };
}

/**
 * Plan dla innej osoby: przeliczone ciężary, a dalej jak „plan od innego podopiecznego” (`planFromTemplate`):
 * nowe id, start w poniedziałek, dni tygodnia jednostek zostają, stan wykonania nie przechodzi.
 */
export function copyPlanTo(plan: Plan, clientId: string, src: MaxFn, dst: MaxFn, opts: CopyOptions, today: string, active: boolean, startAt?: string, override: Record<string, number> = {}): Plan {
  const converted: Plan = {
    ...plan,
    // ta sama osoba dla planFromTemplate = kilogramy zostają (już przeliczone)
    clientId,
    weeks: plan.weeks.map((w) => ({ ...w, lighter: undefined, workouts: w.workouts.map((k) => ({ ...k, exercises: convertExercises(k.exercises, src, dst, opts, override) })) })),
  };
  return planFromTemplate(converted, clientId, today, active, startAt);
}
