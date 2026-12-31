import { describe, expect, it } from 'vitest';
import type { Plan, TrainingSession } from '../domain';
import { recapYear, seasonalYear, yearRecap } from './yearRecap';

type Ex = TrainingSession['exercises'][number];
const lift = (name: string, load: number, reps = 5, sets = 3): Ex => ({ name, setsLog: Array.from({ length: sets }, () => ({ load, reps, done: true })) });
let n = 0;
const ses = (date: string, exercises: Ex[], extra: Partial<TrainingSession> = {}): TrainingSession => ({ id: `s${++n}`, clientId: 'c', date, charge: 'pakiet', duration: 60, exercises, ...extra }) as TrainingSession;

describe('seasonalYear / recapYear', () => {
  it('grudzień: bieżący rok; do 14 stycznia: poprzedni; potem nic', () => {
    expect(seasonalYear('2026-12-01')).toBe(2026);
    expect(seasonalYear('2027-01-14')).toBe(2026);
    expect(seasonalYear('2027-01-15')).toBeNull();
    expect(seasonalYear('2026-06-10')).toBeNull();
  });
  it('link poza sezonem: bieżący rok z treningami, inaczej poprzedni', () => {
    const s = [ses('2025-05-01', []), ses('2026-03-01', [])];
    expect(recapYear(s, '2026-06-10')).toBe(2026);
    expect(recapYear([ses('2025-05-01', [])], '2026-06-10')).toBe(2025);
    expect(recapYear([], '2026-06-10')).toBeNull();
    expect(recapYear([ses('2026-05-01', [])], '2027-01-05')).toBe(2026);
  });
});

describe('yearRecap', () => {
  const sessions = [
    ses('2025-12-20', [lift('Przysiad', 100)]), // poprzedni rok: punkt odniesienia rekordów
    ses('2026-01-05', [lift('Przysiad', 90), lift('Martwy ciąg', 100)]),
    ses('2026-01-12', [lift('Przysiad', 95)]),
    ses('2026-01-19', [lift('Przysiad', 100)]),
    ses('2026-06-01', [lift('Przysiad', 105)]), // rekord
    ses('2026-11-30', [lift('Przysiad', 110), lift('Martwy ciąg', 120, 5, 1)]), // rekordy: przysiad i martwy
    ses('2026-12-02', [{ name: 'Bieg', cardio: true, setsLog: [{ reps: 30, dist: 5 }] }], { duration: 30 }),
  ];
  const r = yearRecap(sessions, 2026, '2026-12-24');
  it('treningi, tonaż, minuty, km', () => {
    expect(r.sessions).toBe(6);
    expect(r.tonnage).toBe(15 * (90 + 95 + 100 + 105 + 110) + 15 * 100 + 5 * 120);
    expect(r.minutes).toBe(330);
    expect(r.runKm).toBe(5);
  });
  it('rekordy roku względem całej historii', () => {
    expect(r.records).toBe(3);
  });
  it('najczęstsze ćwiczenie po liczbie serii', () => {
    expect(r.topExercise).toEqual({ name: 'Przysiad', sets: 15 });
  });
  it('największy skok: początek → koniec roku', () => {
    expect(r.jump?.name).toBe('Martwy ciąg');
    expect(r.jump!.to).toBeGreaterThan(r.jump!.from);
  });
  it('seria tygodni bez planu: tygodnie z treningiem z rzędu', () => {
    expect(r.streakKind).toBe('weeks');
    expect(r.bestStreak).toBe(3); // 5, 12, 19 stycznia
  });
  it('treningi po „dziś” i z innych lat się nie liczą', () => {
    expect(yearRecap(sessions, 2026, '2026-01-12').sessions).toBe(2);
    expect(yearRecap(sessions, 2024, '2026-12-24').sessions).toBe(0);
  });
  it('pusty rok', () => {
    const e = yearRecap([], 2026, '2026-12-24');
    expect(e).toMatchObject({ sessions: 0, tonnage: 0, records: 0, bestStreak: 0, topExercise: null, jump: null });
  });
  it('seria z planem: tydzień zaliczony, gdy plan wykonany', () => {
    const ex = { id: 'e', name: 'Przysiad', groups: [{ type: 'Robocze', sets: '3', reps: '5', load: '', rpe: '' }] };
    const plan = { id: 'p', clientId: 'c', name: 'P', active: true, startDate: '2026-11-02', weeks: [1, 2, 3].map((w) => ({ id: `w${w}`, name: `T${w}`, workouts: [2, 4].map((d) => ({ id: `k${w}${d}`, name: `D${d}`, day: d, exercises: [ex] })) })) } as unknown as Plan;
    const s = [ses('2026-11-03', [lift('Przysiad', 60)], { planId: 'p', workoutId: 'k12' }), ses('2026-11-05', [lift('Przysiad', 60)], { planId: 'p', workoutId: 'k14' }), ses('2026-11-10', [lift('Przysiad', 60)], { planId: 'p', workoutId: 'k22' }), ses('2026-11-12', [lift('Przysiad', 60)], { planId: 'p', workoutId: 'k24' })];
    const y = yearRecap(s, 2026, '2026-12-24', [plan]);
    expect(y.streakKind).toBe('plan');
    expect(y.bestStreak).toBe(2);
    // plan nigdy nie wykonany w całości: seria zwykłych tygodni z treningiem
    const half = yearRecap([s[0], s[2]], 2026, '2026-12-24', [plan]);
    expect(half.streakKind).toBe('weeks');
    expect(half.bestStreak).toBe(2);
  });
});
