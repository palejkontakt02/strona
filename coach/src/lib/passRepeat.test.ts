import { describe, expect, it } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { madeInPass, nextWorkout } from './plan';
import { addDays } from './dates';

const ex = [{ id: 'e', name: 'Przysiad', groups: [] }] as never;
// 4 tygodnie × 3 jednostki = 12 (jak plan z danych przykładowych)
const plan: Plan = {
  id: 'p', clientId: 'c', name: 'Plan', active: true, startDate: '2026-11-23',
  weeks: [1, 2, 3, 4].map((w) => ({ id: `w${w}`, name: `Tydzień ${w}`, workouts: ['A', 'B', 'C'].map((n, i) => ({ id: `${n}${w}`, name: n, day: 1 + i * 2, exercises: ex })) })),
} as unknown as Plan;
const ids = plan.weeks.flatMap((w) => w.workouts.map((k) => k.id));
const ses = (n: number, workoutId: string): TrainingSession => ({ id: `s${n}`, clientId: 'c', date: addDays('2026-11-23', n * 2), planId: 'p', workoutId, exercises: [], createdAt: `${addDays('2026-11-23', n * 2)}T18:00:00.000Z` }) as unknown as TrainingSession;

describe('powtórka wczesnej jednostki pod koniec planu', () => {
  it('„Zrobić go jeszcze raz? Plan się nie przesunie” — a plan wraca na początek', () => {
    const first9 = ids.slice(0, 9).map((id, n) => ses(n, id)); // zrobione 9 z 12, następny A4
    expect(nextWorkout(plan, first9)?.workout.id).toBe('A4');
    const all = [...first9, ses(9, 'B1')]; // powtórka B z tygodnia 1 (już zrobiona w tym przejściu)
    expect(nextWorkout(plan, all)?.workout.id).toBe('A4');
    expect(madeInPass(plan, all).size).toBe(9);
  });
});
