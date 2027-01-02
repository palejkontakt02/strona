import type { TrainingSession } from '../domain';
import { countedSessions } from './recordStart';
import { addToRecords, liftSets, type ExerciseRecords, type LiftSet, type RecordHit } from './strength';

/** 227: historia rekordów jednego ćwiczenia pod nową liczbą (najnowszy poprzedni wynik pierwszy). */
export interface RecordStory {
  /** `load`: ciężar na co najmniej N powtórzeń; `e1`: pobite tylko szacowane maksimum. */
  kind: 'load' | 'e1';
  value: number;
  load: number;
  reps: number;
  /** O ile więcej niż poprzedni wynik. */
  gain: number | null;
  /** Poprzednie najlepsze wyniki; bez daty = wcześniej w tym treningu. */
  past: { value: number; date?: string }[];
}

const r1 = (v: number) => Math.round(v * 100) / 100;

/**
 * Jak dochodziło się do tego rekordu. Liczy te same serie co `checkRecord` (w tym nowy start rekordów po przerwie),
 * dlatego pierwszy wiersz to zawsze wynik, który właśnie spadł.
 */
export function recordStory(history: TrainingSession[], name: string, earlierToday: LiftSet[], hit: RecordHit, rows = 3): RecordStory {
  const key = hit.kind;
  const of = (r: ExerciseRecords) => (key === 'e1' ? r.e1?.e1 : r.rm[key]?.load);
  const value = key === 'e1' ? hit.e1 : hit.load;
  const steps: { value: number; date?: string }[] = [];
  let rec: ExerciseRecords = { rm: { 1: null, 3: null, 5: null }, e1: null };
  const add = (x: LiftSet, date?: string) => {
    const was = of(rec);
    rec = addToRecords(rec, x, date ?? '~');
    const now = of(rec);
    if (now == null || (was != null && now <= was)) return;
    const last = steps[steps.length - 1];
    // kilka lepszych serii jednego dnia = jeden wynik
    if (last && last.date === date) last.value = now;
    else steps.push({ value: now, ...(date ? { date } : {}) });
  };
  for (const x of liftSets(countedSessions(history), name)) add(x, x.date);
  for (const x of earlierToday) add(x);
  const past = steps.filter((s) => s.value < value).reverse().slice(0, rows).map((s) => ({ ...s, value: r1(s.value) }));
  return { kind: key === 'e1' ? 'e1' : 'load', value: r1(value), load: hit.load, reps: hit.reps, gain: past.length ? r1(value - past[0].value) : null, past };
}
