import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { nextWorkout, passState, skipWorkoutInPlan } from './plan';
import { weekStreak } from './weekStreak';
import { weekCount } from './adherence';
import { nextBlock } from './planShift';

const ex = [{ id: 'e', name: 'Przysiad', groups: [] }] as never;
const plan = (over: Partial<Plan> = {}): Plan =>
  ({
    id: 'p', clientId: 'c', name: 'Plan', active: true, startDate: '2026-11-23',
    weeks: [
      { id: 'w1', name: 'Tydzień 1', workouts: [{ id: 'a1', name: 'A', day: 1, exercises: ex }, { id: 'b1', name: 'B', day: 3, exercises: ex }] },
      { id: 'w2', name: 'Tydzień 2', workouts: [{ id: 'a2', name: 'A', day: 1, exercises: ex }, { id: 'b2', name: 'B', day: 3, exercises: ex }] },
    ],
    ...over,
  }) as unknown as Plan;
const ses = (id: string, date: string, workoutId: string, createdAt?: string): TrainingSession => ({ id, clientId: 'c', date, planId: 'p', workoutId, exercises: [], createdAt }) as unknown as TrainingSession;
afterEach(() => vi.useRealTimers());

describe('weekStreak / weekCount a trening odpuszczony', () => {
  it('weekStreak: tydzień z odpuszczonym treningiem (reszta zrobiona) nie powinien przerywać serii', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T10:00:00'));
    const p = skipWorkoutInPlan(plan(), 'b1', 'Praca', 'client');
    const ss = [ses('s1', '2026-11-23', 'a1'), ses('s2', '2026-11-30', 'a2'), ses('s3', '2026-12-02', 'b2')];
    const r = weekStreak([p], ss, '2026-12-04');
    expect(r.cells[0].state).not.toBe('miss');
    expect(r.current).toBe(2);
  });
  it('weekCount: odpuszczony nie jest „zaplanowanym niezrobionym”', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T10:00:00'));
    const p = skipWorkoutInPlan(plan(), 'b1', 'Praca', 'client');
    const ss = [ses('s1', '2026-11-23', 'a1')];
    const c = weekCount([p], ss, '2026-11-23');
    expect(c.planned).toBe(1);
  });
  it('weekStreak/weekCount: jednostka z dniem sprzed startu planu (start w środę) nie jest zaplanowana', () => {
    const p = plan({ startDate: '2026-11-25' }); // środa; A = pon 23.11 (przed startem)
    const ss = [ses('s1', '2026-11-25', 'b1'), ses('s2', '2026-11-30', 'a2'), ses('s3', '2026-12-02', 'b2')];
    const r = weekStreak([p], ss, '2026-12-04');
    expect(r.cells[0].state).toBe('ok');
  });
});

describe('granica przejścia planu (ten sam dzień)', () => {
  it('odpuszczenie z poprzedniego przejścia, zrobione w dniu startu nowego, nie przechodzi na nowe przejście', () => {
    // plan 2 jednostki (A, B). Dzień 1: A. Dzień 2 rano: B odpuszczony (przejście zamknięte). Dzień 2 wieczorem: A (nowe przejście).
    const two = plan({ weeks: [{ id: 'w1', name: 'T1', workouts: [{ id: 'a1', name: 'A', day: 1, exercises: ex }, { id: 'b1', name: 'B', day: 3, exercises: ex }] }] } as never);
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-25T08:00:00'));
    const p = skipWorkoutInPlan(two, 'b1', 'Praca', 'client');
    const ss = [ses('s1', '2026-11-23', 'a1', '2026-11-23T17:00:00.000Z'), ses('s2', '2026-11-25', 'a1', '2026-11-25T18:00:00.000Z')];
    expect(nextWorkout(p, ss)?.workout.id).toBe('b1');
  });
  it('passFrom: trening zapisany PRZED „Ustaw daty od nowa” tego samego dnia nie odhacza nowego przejścia', () => {
    const p = plan({ passFrom: '2026-12-07', passFromAt: '2026-12-07T15:00:00.000Z' });
    // b2 zrobiony 7.12 rano (ostatni trening starego przejścia), reset 7.12 po południu
    const ss = [ses('s9', '2026-12-07', 'b2', '2026-12-07T08:00:00.000Z')];
    const st = passState(p, ss);
    expect(st.done.size).toBe(0);
  });
});

describe('plan równoległy i autoStart', () => {
  it('kolejny blok planu równoległego nie obiecuje, że włączy się sam', () => {
    expect(nextBlock(plan({ id: 'r', name: 'Bieganie', parallel: true }), '2026-12-01').autoStart).toBe(false);
    expect(nextBlock(plan({ id: 'm', name: 'Siła' }), '2026-12-01').autoStart).toBe(true);
  });
});
