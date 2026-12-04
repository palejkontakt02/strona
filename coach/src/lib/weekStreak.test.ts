import { describe, expect, it } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { weekStreak, weekSummary } from './weekStreak';

const ex = (n: string) => ({ id: `e-${n}`, name: n, groups: [{ type: 'Robocze', sets: '3', reps: '5', load: '', rpe: '' }] });
// plan od 2026-11-02 (pon): każdy tydzień dwa treningi (wt, czw)
const plan = (active = true): Plan =>
  ({
    id: 'p',
    clientId: 'c',
    name: 'P',
    active,
    startDate: '2026-11-02',
    weeks: [1, 2, 3, 4, 5].map((n) => ({ id: `w${n}`, name: `T${n}`, workouts: [2, 4].map((d) => ({ id: `k${n}${d}`, name: `D${d}`, day: d, exercises: [ex('Przysiad')] })) })),
  }) as Plan;
const ses = (date: string, wid?: string, duration = 60): TrainingSession => ({ id: `s${date}`, clientId: 'c', date, duration, charge: 'pakiet', planId: wid ? 'p' : undefined, workoutId: wid, exercises: [{ name: 'Przysiad', setsLog: [{ load: 60, reps: 5, done: true }, { load: 60, reps: 5, done: true }] }] }) as unknown as TrainingSession;

describe('seria tygodni z wykonanym planem', () => {
  it('zaliczone tygodnie z rzędu; brak jednego treningu przerywa serię', () => {
    const s = [ses('2026-11-03', 'k12'), ses('2026-11-05', 'k14'), ses('2026-11-10', 'k22'), ses('2026-11-12', 'k24'), ses('2026-11-17', 'k32')]; // T3: tylko 1 z 2
    const r = weekStreak([plan()], s, '2026-11-30');
    expect(r.cells.map((c) => c.state)).toEqual(['ok', 'ok', 'miss', 'miss', 'live']);
    expect(r.current).toBe(0);
    expect(r.best).toBe(2);
  });
  it('bieżący tydzień w toku nie przerywa serii', () => {
    const s = [ses('2026-11-03', 'k12'), ses('2026-11-05', 'k14'), ses('2026-11-10', 'k22'), ses('2026-11-12', 'k24')];
    const r = weekStreak([plan()], s, '2026-11-17'); // wtorek T3, nic jeszcze
    expect(r.thisWeek.state).toBe('live');
    expect(r.current).toBe(2);
  });
  it('bieżący tydzień zaliczony liczy się do serii', () => {
    const s = [ses('2026-11-03', 'k12'), ses('2026-11-05', 'k14')];
    const r = weekStreak([plan()], s, '2026-11-06');
    expect(r.thisWeek.state).toBe('ok');
    expect(r.current).toBe(1);
  });
  it('tydzień nieobecności jest neutralny', () => {
    const s = [ses('2026-11-03', 'k12'), ses('2026-11-05', 'k14'), ses('2026-11-17', 'k32'), ses('2026-11-19', 'k34')];
    const r = weekStreak([plan()], s, '2026-11-20', (m) => m === '2026-11-09');
    expect(r.cells.map((c) => c.state)).toEqual(['ok', 'skip', 'ok']);
    expect(r.current).toBe(2);
  });
  it('nieaktywny plan liczy tylko treningi, które były zrobione', () => {
    const s = [ses('2026-11-03', 'k12'), ses('2026-11-05', 'k14')];
    const r = weekStreak([plan(false)], s, '2026-11-20');
    expect(r.cells.find((c) => c.monday === '2026-11-09')?.state).toBe('skip');
    expect(r.current).toBe(1);
  });
});

describe('podsumowanie tygodnia', () => {
  it('bieżący i poprzedni tydzień, dni i serie', () => {
    const s = [ses('2026-11-10', undefined, 50), ses('2026-11-17', undefined, 70), ses('2026-11-18', undefined, 30)];
    const r = weekSummary(s, '2026-11-19'); // czwartek
    expect(r.now).toMatchObject({ monday: '2026-11-16', sessions: 2, minutes: 100, sets: 4 });
    expect(r.prev).toMatchObject({ monday: '2026-11-09', sessions: 1, minutes: 50 });
    expect(r.days.map((d) => d.minutes)).toEqual([0, 70, 30, 0, 0, 0, 0]);
    expect(r.setsByDay.now).toEqual([0, 2, 2, 0, 0, 0, 0]);
  });
});
