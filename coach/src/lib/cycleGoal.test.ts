import { describe, expect, it } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { weekCount } from './adherence';
import { addDays } from './dates';
import { cycleGoal } from './plan';
import { weekStreak } from './weekStreak';

const unit = (id: string, day: number) => ({ id, name: id, day, exercises: [{ id: 'e', name: 'Przysiad', rest: '', notes: '', groups: [] }] });
const plan: Plan = { id: 'p', clientId: 'c', name: 'P', active: true, startDate: '2026-10-12', weeks: [0, 1, 2, 3].map((i) => ({ id: `w${i}`, name: `T${i + 1}`, workouts: [unit(`a${i}`, 1), unit(`b${i}`, 3), unit(`c${i}`, 5)] })) } as Plan;
const s = (date: string): TrainingSession => ({ id: date, clientId: 'c', date, charge: 'brak', planId: 'p', workoutId: 'x', exercises: [] }) as TrainingSession;
const week = (mon: string) => [s(mon), s(addDays(mon, 2)), s(addDays(mon, 4))];

describe('plan w kolejnym przejściu', () => {
  it('cel tygodnia po pierwszym przejściu = treningi powtarzanego tygodnia', () => {
    expect(cycleGoal(plan, '2026-11-02')).toBe(0); // tydzień 4 — pierwsze przejście
    expect(cycleGoal(plan, '2026-11-09')).toBe(3);
  });
  it('pusty tydzień przerywa serię, pełne ją wydłużają', () => {
    const mons = ['2026-10-12', '2026-10-19', '2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-12-07', '2026-12-14'];
    const st = weekStreak([plan], mons.flatMap(week), '2026-12-20');
    expect(st.current).toBe(2);
    expect(st.best).toBe(7);
  });
  it('raport tygodnia: zrobione z zaplanowanych', () => {
    expect(weekCount([plan], week('2026-12-14').slice(0, 2), '2026-12-14')).toEqual({ planned: 3, done: 2, extra: 0, total: 2 });
  });
});
