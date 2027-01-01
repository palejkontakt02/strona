import { describe, expect, it } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { nextWorkout } from './plan';
import { forRecords, isStopped, sessionMarks } from './sessionMarks';
import { bestE1, exerciseRecords, records } from './strength';

const s = (id: string, date: string, load: number, p: Partial<TrainingSession> = {}): TrainingSession => ({ id, clientId: 'c', date, charge: 'brak', exercises: [{ name: 'Przysiad', setsLog: [{ load, reps: 5, done: true }] }], ...p });
const stop = { at: '18:24', done: 1, of: 5 };

describe('przerwany trening', () => {
  it('rozpoznaje przerwanie z bólu i „Źle się czuję”', () => {
    expect(isStopped(s('a', '2026-12-01', 50))).toBe(false);
    expect(isStopped(s('a', '2026-12-01', 50, { stopped: stop }))).toBe(true);
    expect(isStopped(s('a', '2026-12-01', 50, { stoppedForPain: { level: 5 } }))).toBe(true);
  });
  it('nie liczy się do rekordów ani do maksimum', () => {
    const all = [s('a', '2026-12-01', 50), s('b', '2026-12-08', 80, { stopped: stop })];
    expect(forRecords(all).map((x) => x.id)).toEqual(['a']);
    expect(records(all)).toEqual([]);
    expect(bestE1(all, 'Przysiad')).toBe(bestE1([all[0]], 'Przysiad'));
    expect(exerciseRecords(all, 'Przysiad').rm[5]?.load).toBe(50);
  });
  it('nie zalicza jednostki planu', () => {
    const w = (id: string) => ({ id, name: id, exercises: [] });
    const plan = { id: 'p', clientId: 'c', name: 'P', active: true, weeks: [{ id: 'w', name: 'T1', workouts: [w('A'), w('B')] }] } as unknown as Plan;
    expect(nextWorkout(plan, [s('a', '2026-12-01', 50, { planId: 'p', workoutId: 'A', stopped: stop })])?.workout.id).toBe('A');
    expect(nextWorkout(plan, [s('a', '2026-12-01', 50, { planId: 'p', workoutId: 'A', short: { done: 2, of: 6 } })])?.workout.id).toBe('B');
  });
});

describe('dopiski', () => {
  it('pokazuje zapis zbiorczy, skrót, minimum i próbę', () => {
    expect(sessionMarks({})).toEqual([]);
    expect(sessionMarks({ bulk: 18, cut: { min: 20, dropped: ['Deska'] }, short: { done: 2, of: 6 }, maxTry: { id: 'x', exercise: 'Przysiad' } }).map((m) => m.text)).toEqual(['próba maksa', 'wersja minimum', 'skrócony do 20 min', 'zapisane zbiorczo']);
  });
});
