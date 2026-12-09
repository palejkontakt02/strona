import { describe, expect, it } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { doneInPass, nextWorkout, passState, repeatWeek, skipAlerts, skipWorkoutInPlan, skippedInPass, unskipWorkoutInPlan } from './plan';

const ex = [{ id: 'e', name: 'Przysiad', groups: [] }] as never;
const plan = (): Plan =>
  ({
    id: 'p', clientId: 'c', name: 'Plan', active: true, startDate: '2026-11-23',
    weeks: [
      { id: 'w1', name: 'Tydzień 1', workouts: [{ id: 'a1', name: 'A', day: 1, exercises: ex }, { id: 'b1', name: 'B', day: 3, exercises: ex }] },
      { id: 'w2', name: 'Tydzień 2', workouts: [{ id: 'a2', name: 'A', day: 1, exercises: ex }, { id: 'b2', name: 'B', day: 3, exercises: ex }] },
    ],
  }) as unknown as Plan;
const ses = (id: string, date: string, workoutId: string): TrainingSession => ({ id, clientId: 'c', date, planId: 'p', workoutId, exercises: [] }) as unknown as TrainingSession;

describe('odpuszczony trening („Nie dam rady”)', () => {
  it('nie jest zaległy: kolejka idzie dalej, ale nie liczy się jako wykonany', () => {
    const p = skipWorkoutInPlan(plan(), 'b1', 'Praca', 'client');
    const ss = [ses('s1', '2026-11-23', 'a1')];
    expect(nextWorkout(p, ss)?.workout.id).toBe('a2');
    expect(passState(p, ss).done.has('b1')).toBe(false);
    expect(skippedInPass(p, ss).has('b1')).toBe(true);
    expect(doneInPass(p, ss).has('b1')).toBe(true);
  });
  it('odpuszczony pierwszy trening, bez żadnej historii', () => {
    const p = skipWorkoutInPlan(plan(), 'a1', 'Zdrowie', 'client');
    expect(nextWorkout(p, [])?.workout.id).toBe('b1');
  });
  it('przywrócony wraca do kolejki', () => {
    const p = unskipWorkoutInPlan(skipWorkoutInPlan(plan(), 'b1', 'Praca', 'client'), 'b1');
    expect(nextWorkout(p, [ses('s1', '2026-11-23', 'a1')])?.workout.id).toBe('b1');
    expect(p.weeks[0].workouts[1].unskipped).toBeTruthy();
  });
  it('zrobiony mimo odpuszczenia liczy się jako wykonany', () => {
    const p = skipWorkoutInPlan(plan(), 'b1', 'Praca', 'client');
    const st = passState(p, [ses('s1', '2026-11-23', 'a1'), ses('s2', '2026-11-25', 'b1')]);
    expect(st.done.has('b1')).toBe(true);
    expect(st.skipped.has('b1')).toBe(false);
  });
  it('sygnał dla trenera: świeże odpuszczenie i licznik od dwóch', () => {
    const today = new Date().toISOString().slice(0, 10);
    const p1 = skipWorkoutInPlan(plan(), 'b1', 'Praca', 'client');
    expect(skipAlerts([p1], today).map((a) => a.text)).toEqual([expect.stringContaining('Odpuszczony trening: B (praca)')]);
    const p2 = skipWorkoutInPlan(p1, 'a2', 'Wyjazd', 'client');
    expect(skipAlerts([p2], today).at(-1)?.text).toBe('Odpuszczone treningi: 2 w 4 tygodniach');
  });
});

describe('powtórz tydzień', () => {
  it('zrobione treningi tygodnia przechodzą poza plan, tydzień jest od nowa do zrobienia', () => {
    const p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    const ss = [ses('s1', '2026-11-23', 'a1'), ses('s2', '2026-11-25', 'b1'), ses('s3', '2026-11-30', 'a2')];
    const r = repeatWeek(p, 1, ss);
    expect(r.sessions.map((s) => [s.id, s.planId, s.workoutId])).toEqual([['s3', '', '']]);
    const after = ss.map((s) => r.sessions.find((x) => x.id === s.id) ?? s);
    expect(nextWorkout(r.plan, after)?.workout.id).toBe('a2');
    expect(skippedInPass(r.plan, after).size).toBe(0);
    expect(r.plan.startDate).toBe('2026-11-23');
  });
});

describe('odpuszczenie — przypadki z przeglądu', () => {
  const all = [ses('s1', '2026-11-23', 'a1'), ses('s2', '2026-11-25', 'b1'), ses('s3', '2026-11-30', 'a2'), ses('s4', '2026-12-02', 'b2')];
  it('odpuszczenie z wyprzedzeniem nie przeskakuje wcześniejszych treningów', () => {
    const p = skipWorkoutInPlan(plan(), 'b2', 'Wyjazd', 'client');
    expect(nextWorkout(p, [])?.workout.id).toBe('a1');
    expect(nextWorkout(p, [ses('s1', '2026-11-23', 'a1')])?.workout.id).toBe('b1');
  });
  it('po komplecie odpuszczenie pierwszego treningu nowego przejścia działa', () => {
    const p = skipWorkoutInPlan(plan(), 'a1', 'Praca', 'client'); // odpuszczone dziś, po ostatnim treningu
    expect(nextWorkout(p, all)?.workout.id).toBe('b1');
    expect(nextWorkout(p, [...all, ses('s5', '2099-01-01', 'b1')])?.workout.id).toBe('a2');
  });
  it('plan z odpuszczoną ostatnią jednostką nie jest „ukończony”, ale kolejka wraca na początek', () => {
    const p = skipWorkoutInPlan(plan(), 'b2', 'Praca', 'client');
    const st = passState(p, all.slice(0, 3));
    expect(st.completed).toBe(false);
    expect(nextWorkout(p, all.slice(0, 3))?.workout.id).toBe('a1');
  });
  it('powtórzony tydzień oznacza jednostki jako „od nowa”', () => {
    const r = repeatWeek(plan(), 0, all.slice(0, 2));
    expect(r.plan.weeks[0].workouts.every((k) => !!k.redoFrom)).toBe(true);
  });
});
