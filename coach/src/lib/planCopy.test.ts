import { describe, expect, it } from 'vitest';
import type { Plan, PlanExercise, PlanWorkout } from '../domain';
import { convertLoad, copyPlanTo, copyPreview, copyWorkout } from './planCopy';

const ex = (name: string, loads: string[], extra: Partial<PlanExercise> = {}): PlanExercise => ({
  id: name,
  name,
  groups: loads.map((load, i) => ({ type: i === 0 && loads.length > 2 ? 'Rozgrzewka' : 'Robocze', sets: '1', reps: '5', load, rpe: '8' })),
  ...extra,
});
const wo: PlanWorkout = {
  id: 'k1',
  name: 'Trening A',
  day: 1,
  moved: { at: 'x', by: 'client' },
  exercises: [ex('Przysiad ze sztangą', ['60', '100', '100']), ex('Wyciskanie leżąc', ['75%']), ex('Martwy ciąg', ['120']), ex('Bieg', ['5'], { cardio: true }), ex('Pompki', [''])],
};
const src = (n: string) => ({ 'Przysiad ze sztangą': 140, 'Wyciskanie leżąc': 100, 'Martwy ciąg': 160 } as Record<string, number>)[n] ?? null;
const dst = (n: string) => ({ 'Przysiad ze sztangą': 100, 'Wyciskanie leżąc': 60 } as Record<string, number>)[n] ?? null;

describe('przeliczanie ciężaru', () => {
  it('kg × (maks. docelowej / maks. źródłowej), zaokrąglone do 2,5 kg', () => {
    expect(convertLoad('100', 100 / 140, true)).toEqual({ load: '72,5', manual: false, changed: true });
    expect(convertLoad('100 kg', 100 / 140, false).load).toBe('71,5');
    expect(convertLoad('60–70', 0.5, true).load).toBe('30–35');
  });
  it('% i zapis względny bez zmian, kg bez maksa — puste do wpisania', () => {
    expect(convertLoad('75%', 0.5, true)).toEqual({ load: '75%', manual: false, changed: false });
    expect(convertLoad('-10%', 0.5, true).load).toBe('-10%');
    expect(convertLoad('guma czerwona', 0.5, true).load).toBe('guma czerwona');
    expect(convertLoad('', null, true)).toEqual({ load: '', manual: false, changed: false });
    expect(convertLoad('120', null, true)).toEqual({ load: '', manual: true, changed: true });
  });
});

describe('podgląd kopii', () => {
  it('ćwiczenie raz, z maksami obu osób i oznaczeniem „wpisz ręcznie”', () => {
    const rows = copyPreview([wo, wo], src, dst);
    expect(rows.map((r) => r.name)).toEqual(['Przysiad ze sztangą', 'Wyciskanie leżąc', 'Martwy ciąg', 'Bieg', 'Pompki']);
    const sq = rows[0];
    expect(sq).toMatchObject({ srcMax: 140, dstMax: 100, manual: false, same: false, from: ['100', '100'], to: ['72,5', '72,5'] });
    expect(rows[1].same).toBe(true);
    expect(rows[2]).toMatchObject({ manual: true, to: [''] });
    expect(rows[3].same).toBe(true);
  });
  it('maks. wpisany ręcznie liczy ciężar', () => {
    const rows = copyPreview([wo], src, dst, undefined, { 'martwy ciag': 120 });
    expect(rows[2]).toMatchObject({ manual: false, to: ['90'] });
  });
});

describe('kopia jednostki i planu', () => {
  it('jednostka: nowe id, bez stanu źródła, rozgrzewka też przeliczona, bieg bez zmian', () => {
    const k = copyWorkout(wo, src, dst);
    expect(k.id).not.toBe(wo.id);
    expect(k.moved).toBeUndefined();
    expect(k.day).toBe(1);
    expect(k.exercises[0].groups.map((g) => g.load)).toEqual(['42,5', '72,5', '72,5']);
    expect(k.exercises[2].groups[0].load).toBe('');
    expect(k.exercises[3].groups[0].load).toBe('5');
    expect(wo.exercises[0].groups[1].load).toBe('100');
  });
  it('jednostka: rozgrzewka z biblioteki przechodzi na kopię (osobna kopia, nie ten sam obiekt)', () => {
    const src1: PlanWorkout = { ...wo, warmup: { name: 'Dół ciała', min: 8, items: [{ name: 'Mostek', dose: '12 powt.' }], from: 'wu-lower' } };
    const k = copyWorkout(src1, src, dst);
    expect(k.warmup).toEqual(src1.warmup);
    expect(k.warmup).not.toBe(src1.warmup);
    expect(copyWorkout(wo, src, dst)).not.toHaveProperty('warmup');
  });
  it('bez „zostaw powtórzenia” — powtórzenia puste', () => {
    const k = copyWorkout(wo, src, dst, { round: true, keepReps: false });
    expect(k.exercises[0].groups[1].reps).toBe('');
  });
  it('plan: dla nowej osoby, start w poniedziałek, przeliczone kg, bez znacznika lżejszego tygodnia', () => {
    const plan: Plan = { id: 'p', clientId: 'a', name: 'Blok siła', startDate: '2026-11-02', active: true, weeks: [{ id: 'w', name: 'Tydzień 1', lighter: { mode: 'sets', at: 'x' }, workouts: [wo] }] };
    const out = copyPlanTo(plan, 'b', src, dst, { round: true, keepReps: true }, '2026-12-23', false);
    expect(out.clientId).toBe('b');
    expect(out.id).not.toBe('p');
    expect(out.startDate).toBe('2026-12-28');
    expect(out.active).toBe(false);
    expect(out.weeks[0].lighter).toBeUndefined();
    expect(out.weeks[0].workouts[0].exercises[0].groups[1].load).toBe('72,5');
    expect(out.weeks[0].workouts[0].exercises[1].groups[0].load).toBe('75%');
  });
});
