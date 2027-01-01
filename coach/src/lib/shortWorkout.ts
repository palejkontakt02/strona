import type { PlanWorkout, RunProfile, TrainingSession } from '../domain';
import { workoutMinutes } from '../athlete/estimate';
import { addDays, weekStart } from './dates';
import { exerciseBlocks } from './plan';

/*
 * „Trening w wersji minimum” (167): trener gwiazdką zaznacza najważniejsze ćwiczenia, a podopieczny w dzień bez czasu robi
 * tylko je. Krótka wersja liczy się do tygodnia i do planu jak pełna. Czyste funkcje (testy: shortWorkout.test.ts).
 */

const named = (k: Pick<PlanWorkout, 'exercises'>) => k.exercises.filter((e) => e.name.trim());

/** Ćwiczenia z gwiazdką. */
export const starred = (k: Pick<PlanWorkout, 'exercises'>) => named(k).filter((e) => e.star);

/** Czy jest krótsza wersja: coś zaznaczone, ale nie wszystko. */
export const hasShort = (k: Pick<PlanWorkout, 'exercises'>) => {
  const n = starred(k).length;
  return n > 0 && n < named(k).length;
};

/** Ta sama jednostka z samymi ćwiczeniami z gwiazdką. Połączenie w blok zostaje tylko między ćwiczeniami z tego samego bloku. */
export function shortVersion(k: PlanWorkout): PlanWorkout {
  const ex = named(k);
  const exercises = exerciseBlocks(ex).flatMap((b) =>
    b
      .map((i) => ex[i])
      .filter((e) => e.star)
      .map((e, i) => ({ ...e, linked: i > 0 ? true : undefined })),
  );
  return { ...k, exercises };
}

/** Szacowany czas krótkiej wersji: zawsze z serii i przerw w planie, bo historia dotyczy całego treningu. */
export const shortMinutes = (k: PlanWorkout, run?: RunProfile) => workoutMinutes({ ...shortVersion(k), id: '' }, [], run);

const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} i ${xs[xs.length - 1]}`);
/** „wyciskanie i wiosłowanie” (pierwsze słowa nazw, bez sprzętu). */
export const shortNames = (k: PlanWorkout) =>
  list(
    starred(k).map((e) => {
      const w = e.name.trim().split(/\s+/);
      const cut = w.findIndex((x, i) => i > 0 && /^(ze?|na|w|przy|do|o)$/i.test(x));
      return (cut > 0 ? w.slice(0, cut) : w).slice(0, 3).join(' ').toLowerCase();
    }),
  );

export interface ShortTrend {
  /** Ostatnie treningi z planu, od najstarszego: pełny czy krótki, i jaka część ćwiczeń. */
  bars: { id: string; date: string; short: boolean; part: number }[];
  short: number;
  /** Dwie krótkie wersje pod rząd w ostatnich dwóch tygodniach. */
  row?: 'this' | 'last';
}

/** Ile razy w ostatnich 10 treningach z planu podopieczny wziął krótką wersję. */
export function shortTrend(sessions: TrainingSession[], today: string, n = 10): ShortTrend {
  const asc = sessions.filter((s) => s.planId && s.workoutId && !s.stoppedForPain && !s.stopped).sort((a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const last = asc.slice(-n);
  const bars = last.map((s) => ({ id: s.id, date: s.date, short: !!s.short, part: s.short ? Math.min(1, Math.max(0.2, s.short.done / Math.max(1, s.short.of))) : 1 }));
  const mon = weekStart(today);
  let row: ShortTrend['row'];
  for (let i = 1; i < last.length; i++) {
    if (!last[i].short || !last[i - 1].short) continue;
    if (last[i].date >= mon) row = 'this';
    else if (last[i].date >= addDays(mon, -7)) row = 'last';
  }
  return { bars, short: bars.filter((b) => b.short).length, ...(row ? { row } : {}) };
}
