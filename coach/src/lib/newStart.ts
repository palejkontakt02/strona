/**
 * 193. Rekord od powrotu. Po długiej przerwie podopieczny ustawia dzień nowego startu i od niego liczą się rekordy
 * i gratulacje (lib/recordStart.ts); rekord życia zostaje obok. Powodu nikt nie pyta.
 * Czyste funkcje, testy w newStart.test.ts.
 */
import type { ISODate, TrainingSession } from '../domain';
import { daysBetween } from './dates';
import { liftDays, liftList, type LiftDay } from './progressBase';

/** Od tylu dni bez treningu przerwa jest na tyle długa, że proponujemy nowy start. */
export const LONG_BREAK = 90;
/** Pierwszy trening po najdłuższej przerwie (co najmniej LONG_BREAK dni) i jej długość. */
export function suggestStart(sessions: Pick<TrainingSession, 'date'>[]): { date: ISODate; gap: number } | null {
  const days = [...new Set(sessions.map((s) => s.date).filter(Boolean))].sort();
  let best: { date: ISODate; gap: number } | null = null;
  for (let i = 1; i < days.length; i++) {
    const gap = daysBetween(days[i - 1], days[i]);
    if (gap >= LONG_BREAK && (!best || gap >= best.gap)) best = { date: days[i], gap };
  }
  return best;
}
/** „14 miesiącach”, „3 miesiącach”, „95 dniach” (po … przerwy). */
export function gapText(gap: number): string {
  const m = Math.round(gap / 30.44);
  return m < 3 ? `${gap} dniach` : `${m} miesiącach`;
}

const top = (days: LiftDay[]) => days.reduce((a, d) => (d.load > a.load || (d.load === a.load && d.reps > a.reps) ? d : a), days[0]);

export interface ReturnRecord {
  name: string;
  /** Najcięższa seria od nowego startu. */
  best: LiftDay;
  first: LiftDay;
  /** Ile więcej niż na pierwszym treningu po powrocie. */
  gain: number;
  /** Rekord życia, gdy jest cięższy niż rekord od powrotu. */
  life: LiftDay | null;
  /** Wszystkie dni (do wykresu: sprzed i po starcie). */
  days: LiftDay[];
}
/** Rekord ćwiczenia od powrotu i rekord życia; null, gdy po starcie nie było tego ćwiczenia z ciężarem. */
export function returnRecord(sessions: TrainingSession[], name: string, from: ISODate): ReturnRecord | null {
  const days = liftDays(sessions, name);
  const after = days.filter((d) => d.date >= from);
  if (!after.length) return null;
  const best = top(after);
  const all = top(days);
  return { name, best, first: after[0], gain: Math.round((best.load - after[0].load) * 100) / 100, life: all.load > best.load ? all : null, days };
}
/** Ćwiczenia robione po nowym starcie (od najczęstszego), z rekordem od powrotu. */
export function returnBoard(sessions: TrainingSession[], from: ISODate, n = 8): ReturnRecord[] {
  return liftList(sessions.filter((s) => s.date >= from))
    .slice(0, n)
    .map((l) => returnRecord(sessions, l.name, from))
    .filter((r): r is ReturnRecord => !!r);
}
