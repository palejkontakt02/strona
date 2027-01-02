/**
 * 233. Wykres kończy się odpowiedzią: ile przybyło od pierwszego do ostatniego treningu w okresie.
 * Ta sama odpowiedź przy wykresie podopiecznego i w jednej liście u trenera. Czyste funkcje, testy obok.
 */
import type { ISODate, TrainingSession } from '../domain';
import { kgPl, liftDays, mainLifts, signedPl, type LiftDay } from './progressBase';
import { monthName } from './pause';

export interface LiftAnswer {
  first: LiftDay;
  last: LiftDay;
  /** Ostatnia najcięższa seria minus pierwsza (kg). */
  diff: number;
  /** „+10 kg”, „bez zmian”, „−2,5 kg”. */
  text: string;
  /** Ostatni trening to najwięcej w historii (i więcej niż na początku okresu). */
  record: boolean;
}

/** `pts`: dni ćwiczenia w okresie, od najstarszego; `bestBefore`: najwięcej sprzed okresu. Null przy jednym treningu. */
export function liftAnswer(pts: LiftDay[], bestBefore = 0): LiftAnswer | null {
  if (pts.length < 2) return null;
  const first = pts[0];
  const last = pts[pts.length - 1];
  const diff = Math.round((last.load - first.load) * 100) / 100;
  return { first, last, diff, text: diff ? `${signedPl(diff, 2)} kg` : 'bez zmian', record: diff > 0 && last.load >= Math.max(bestBefore, ...pts.map((p) => p.load)) };
}

export const bestBefore = (sessions: TrainingSession[], name: string, from: ISODate) => Math.max(0, ...liftDays(sessions, name).filter((d) => d.date < from).map((d) => d.load));

/** „od listopada”. */
export const sinceMonth = (from: ISODate) => `od ${monthName(from)}`;

export interface LiftRow extends LiftAnswer {
  name: string;
  pts: LiftDay[];
  load: string;
}

/** Główne ćwiczenie osoby w okresie: pierwsze z najczęstszych, które ma w nim co najmniej dwa treningi. */
export function mainLiftRow(sessions: TrainingSession[], from: ISODate, today: ISODate): LiftRow | null {
  for (const name of mainLifts(sessions, today)) {
    const pts = liftDays(sessions, name).filter((d) => d.date >= from && d.date <= today);
    const a = liftAnswer(pts, bestBefore(sessions, name, from));
    if (a) return { ...a, name, pts, load: `${kgPl(a.last.load)} kg` };
  }
  return null;
}
