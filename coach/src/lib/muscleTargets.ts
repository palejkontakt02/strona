/**
 * Cel serii na partię w tygodniu (zakres od do), ustawiany przez trenera dla osoby. To decyzja trenera, a nie norma
 * medyczna, więc aplikacja niczego sama nie podpowiada. Serie liczy planCheck.ts: gdy partia tylko pomaga, po połowie.
 */
import { MUSCLES, type Muscle } from './progressMuscles';

export interface MuscleTarget {
  min: number;
  max: number;
}
export type MuscleTargets = Partial<Record<Muscle, MuscleTarget>>;

const nf = (v: number) => String(Math.round(v * 10) / 10).replace('.', ',');

export function targetState(sets: number, t: MuscleTarget): { kind: 'lo' | 'ok' | 'hi'; text: string } {
  if (sets < t.min) return { kind: 'lo', text: `brakuje ${nf(t.min - sets)}` };
  if (sets > t.max) return { kind: 'hi', text: `o ${nf(sets - t.max)} za dużo` };
  return { kind: 'ok', text: 'w celu' };
}

/** Zakres po wpisaniu: liczby 0 do 60, od nie większe niż do; oba puste = brak celu. */
export function parseTarget(min: string, max: string): MuscleTarget | null {
  const n = (s: string) => (/^\d{1,2}$/.test(s.trim()) ? Math.min(60, Number(s.trim())) : null);
  const a = n(min);
  const b = n(max);
  if (a == null && b == null) return null;
  const lo = a ?? 0;
  const hi = b ?? lo;
  return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
}

export const hasTargets = (t?: MuscleTargets): t is MuscleTargets => !!t && MUSCLES.some((m) => t[m]);

/** Wspólna skala pasków (serie), żeby długości dało się porównać między partiami. */
export function targetScale(sets: Record<Muscle, number>, t: MuscleTargets): number {
  return Math.max(16, ...MUSCLES.flatMap((m) => (t[m] ? [t[m]!.max * 1.2, sets[m] * 1.05] : [])));
}
