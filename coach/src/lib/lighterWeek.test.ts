import { describe, expect, it } from 'vitest';
import type { Plan, PlanExercise } from '../domain';
import { fewerSets, lighterBlocked, lighterExercise, lighterLoad, lighterPreview, lighterWeekPlan, pickWeek, weekIndexAt } from './lighterWeek';

const ex = (name: string, groups: [string, string, string][], extra: Partial<PlanExercise> = {}): PlanExercise => ({ id: name, name, groups: groups.map(([sets, reps, load]) => ({ type: 'Robocze', sets, reps, load, rpe: '8' })), ...extra });
const sq = () => ex('Przysiad ze sztangą', [['4', '6', '100']]);
const plan = (): Plan => ({
  id: 'p',
  clientId: 'c',
  name: 'Plan',
  startDate: '2026-11-04',
  active: true,
  weeks: [1, 2, 3].map((n) => ({ id: `w${n}`, name: `Tydzień ${n}`, workouts: [{ id: `k${n}`, name: 'Trening A', day: 1, exercises: [sq(), ex('Wiosłowanie hantlem', [['3', '10', '24']])] }] })),
});

describe('mniej serii (−40%)', () => {
  it('4 → 2, 5 → 3, 1 zostaje 1', () => {
    expect(fewerSets(sq().groups)[0].sets).toBe('2');
    expect(fewerSets(ex('x', [['5', '5', '80']]).groups)[0].sets).toBe('3');
    expect(fewerSets(ex('x', [['1', '5', '80']]).groups)[0].sets).toBe('1');
  });
  it('serie rozpisane pojedynczo: odpadają od końca, rozgrzewka zostaje', () => {
    const e = ex('x', [['1', '5', '80'], ['1', '5', '90'], ['1', '5', '100'], ['1', '5', '100'], ['1', '5', '100']]);
    e.groups.unshift({ type: 'Rozgrzewka', sets: '1', reps: '8', load: '40', rpe: '' });
    const out = fewerSets(e.groups);
    expect(out.map((g) => g.load)).toEqual(['40', '80', '90', '100']);
  });
});

describe('lżejszy ciężar (−15%)', () => {
  it('sztanga co 2,5 kg, hantle co 2 kg, % i zakres', () => {
    expect(lighterLoad('100', sq())).toBe('85');
    expect(lighterLoad('24', ex('Wiosłowanie hantlem', []))).toBe('20');
    expect(lighterLoad('80%', sq())).toBe('68%');
    expect(lighterLoad('60–70', sq())).toBe('50–60');
    expect(lighterLoad('', sq())).toBe('');
    expect(lighterLoad('guma', sq())).toBe('guma');
  });
  it('ciężar z RPE (puste) albo względny: RPE o 1 niżej', () => {
    const e = ex('Przysiad ze sztangą', [['1', '5', ''], ['3', '5', '-10%']]);
    const out = lighterExercise(e, 'load');
    expect(out.groups.map((g) => [g.load, g.rpe])).toEqual([['', '7'], ['-10%', '7']]);
  });
  it('bieg: tylko mniej odcinków; ciężar nie dotyczy', () => {
    const run = ex('Interwały', [['5', '3', '']], { cardio: true });
    expect(lighterExercise(run, 'both').groups[0].sets).toBe('3');
    expect(lighterExercise(run, 'load').groups[0].sets).toBe('5');
  });
});

describe('tydzień w planie', () => {
  it('zmienia tylko wybrany tydzień i oznacza go', () => {
    const p = plan();
    const out = lighterWeekPlan(p, 1, 'both', '2026-12-24T10:00:00Z');
    expect(out.weeks[1].lighter).toEqual({ mode: 'both', at: '2026-12-24T10:00:00Z' });
    expect(out.weeks[1].workouts[0].exercises[0].groups[0]).toMatchObject({ sets: '2', load: '85' });
    expect(out.weeks[0]).toBe(p.weeks[0]);
    expect(out.weeks[2]).toBe(p.weeks[2]);
    expect(p.weeks[1].workouts[0].exercises[0].groups[0].sets).toBe('4');
  });
  it('podgląd przed → po', () => {
    const rows = lighterPreview(plan(), 0, 'sets');
    expect(rows[0]).toEqual({ workout: 'Trening A', name: 'Przysiad ze sztangą', before: '4×6 100 kg @8', after: '2×6 100 kg @8', changed: true });
  });
  it('wybór tygodnia: bieżący (następny trening), następny, z daty', () => {
    const p = plan();
    expect(weekIndexAt(p, '2026-11-09')).toBe(1);
    expect(weekIndexAt(p, '2026-11-02')).toBe(0);
    expect(weekIndexAt(p, '2026-12-30')).toBeNull();
    expect(pickWeek(p, 'current', '2026-11-12', 0)).toBe(0);
    expect(pickWeek(p, 'current', '2026-11-12', null)).toBe(1);
    expect(pickWeek(p, 'next', '2026-11-12', 1)).toBe(2);
    expect(pickWeek(p, 'next', '2026-11-12', 2)).toBeNull();
    expect(pickWeek(p, 'date', '2026-11-12', 0, '2026-11-18')).toBe(2);
  });
  it('nie drugi raz i nie poza planem', () => {
    const p = lighterWeekPlan(plan(), 0, 'sets');
    expect(lighterBlocked(p, 0)).toBe('Tydzień 1 jest już lżejszy');
    expect(lighterBlocked(p, 1)).toBeNull();
    expect(lighterBlocked(p, null)).toBe('ten tydzień jest poza planem');
    expect(lighterBlocked(null, 0)).toBe('brak aktywnego planu');
  });
});
